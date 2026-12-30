import { describe, expect, it } from "bun:test";
import type { Payload } from "payload";
import {
  isSameOpportunity,
  runDiscovery,
  titleSimilarity,
} from "../src/opportunities/discovery/pipeline";
import {
  discoveryProvidersConfigured,
  extractionSchema,
  extractOpportunity,
  groundExtraction,
  missingKeys,
  type ProviderConfig,
  ProviderError,
  providerSecretStatus,
  searchWeb,
} from "../src/opportunities/discovery/providers";

const page = {
  markdown: "Apply by **31 March 2030**. Open to Nigerian students.",
  links: ["https://uni.example.org/apply"],
};

function config(responses: [number, unknown][]): ProviderConfig {
  return {
    geminiKey: "a",
    tavilyKey: "t",
    firecrawlKey: "f",
    model: "test-model",
    sleep: async () => undefined,
    fetch: (async () => {
      const [status, body] = responses.shift() ?? [500, {}];
      return new Response(JSON.stringify(body), { status });
    }) as unknown as typeof fetch,
  };
}

describe("extraction grounding", () => {
  const raw = (extra: Record<string, unknown>) =>
    extractionSchema.parse({ isOpportunity: true, ...extra });

  it("keeps a deadline only when the page states it", () => {
    const kept = groundExtraction(
      raw({
        deadline: "2030-03-31",
        deadlineQuote: "Apply by 31 March 2030.",
      }),
      page
    );
    expect(kept.deadline).toBe("2030-03-31");
    const invented = groundExtraction(
      raw({ deadline: "2030-05-01", deadlineQuote: "Closes 1 May 2030." }),
      page
    );
    expect(invented.deadline).toBeNull();
    expect(invented.missingFields).toContain("deadline");
  });

  it("drops application links that are not on the page", () => {
    expect(
      groundExtraction(
        raw({ applicationUrl: "https://evil.example.com/pay" }),
        page
      ).applicationUrl
    ).toBeNull();
    expect(
      groundExtraction(
        raw({ applicationUrl: "https://uni.example.org/apply" }),
        page
      ).applicationUrl
    ).toBe("https://uni.example.org/apply");
  });
});

describe("providers", () => {
  it("retries rate limits", async () => {
    const urls = await searchWeb(
      config([
        [429, {}],
        [200, { results: [{ url: "https://example.org/a" }] }],
      ]),
      "q"
    );
    expect(urls).toEqual(["https://example.org/a"]);
  });

  it("does not retry a rejected key", async () => {
    const error = await searchWeb(config([[401, {}]]), "q").catch((e) => e);
    expect(error).toBeInstanceOf(ProviderError);
    expect(error.fatal).toBe(true);
  });

  it("stops the run when the rate limit persists", async () => {
    const limited: [number, unknown][] = [
      [429, {}],
      [429, {}],
      [429, {}],
    ];
    const error = await extractOpportunity(
      config(limited),
      "https://example.org",
      page,
      []
    ).catch((e) => e);
    expect(error.fatal).toBe(true);
  });

  it("carries on when Firecrawl refuses one site", () => {
    expect(new ProviderError("Firecrawl", 403, "HTTP 403").fatal).toBe(false);
    expect(new ProviderError("Tavily", 403, "HTTP 403").fatal).toBe(true);
  });

  it("rejects a reply that is not JSON", async () => {
    await expect(
      extractOpportunity(
        config([
          [200, { candidates: [{ content: { parts: [{ text: "sorry" }] } }] }],
          [200, { candidates: [{ content: { parts: [{ text: "sorry" }] } }] }],
        ]),
        "https://example.org",
        page,
        []
      )
    ).rejects.toThrow("could not be read");
  });

  it("asks again after a garbled reply and tolerates odd fields", async () => {
    const reply = (text: string): [number, unknown] => [
      200,
      { candidates: [{ content: { parts: [{ text }] } }] },
    ];
    const found = await extractOpportunity(
      config([
        reply("sorry"),
        reply(
          '{"isOpportunity":true,"title":"Grant","subcategories":null,"kind":"announcement","funding":500}'
        ),
      ]),
      "https://example.org",
      page,
      []
    );
    expect(found.title).toBe("Grant");
    expect(found.subcategories).toEqual([]);
    expect(found.kind).toBe("opportunity");
    expect(found.funding).toBeNull();
  });

  it("names missing secrets", () => {
    expect(missingKeys({ TAVILY_API_KEY: "x" })).toEqual([
      "GEMINI_API_KEY",
      "FIRECRAWL_API_KEY",
    ]);
  });

  it("exposes provider readiness without returning secret values", () => {
    const env = {
      GEMINI_API_KEY: "gemini-test-value",
      TAVILY_API_KEY: "",
      FIRECRAWL_API_KEY: "firecrawl-test-value",
    };
    const statuses = providerSecretStatus(env);
    expect(statuses).toEqual([
      { name: "Gemini", configured: true },
      { name: "Tavily", configured: false },
      { name: "Firecrawl", configured: true },
    ]);
    expect(discoveryProvidersConfigured(env)).toBe(false);
    expect(JSON.stringify(statuses)).not.toContain("test-value");
  });
});

describe("discovery schedule", () => {
  it("does not run when the CMS setting is paused", async () => {
    const payload = {
      findGlobal: async () => ({ aiDiscoveryEnabled: false }),
    } as unknown as Payload;
    expect(await runDiscovery(payload)).toBeNull();
  });

  it("uses the six-hour default before starting another scheduled run", async () => {
    let updates = 0;
    const payload = {
      findGlobal: async () => ({
        aiDiscoveryEnabled: true,
        lastDiscoveryAt: new Date(
          Date.now() - 5 * 60 * 60 * 1000
        ).toISOString(),
      }),
      updateGlobal: () => {
        updates++;
      },
    } as unknown as Payload;
    expect(await runDiscovery(payload)).toBeNull();
    expect(updates).toBe(0);
  });
});

describe("duplicates", () => {
  const item = {
    title: "Mastercard Foundation Scholars Program 2030",
    provider: "Mastercard Foundation",
  };

  it("matches reworded titles from the same organisation", () => {
    expect(
      isSameOpportunity(item, {
        ...item,
        title: "Mastercard Foundation Scholars Program - 2030",
      })
    ).toBe(true);
  });

  it("keeps different years and organisations apart", () => {
    expect(
      isSameOpportunity(item, {
        ...item,
        title: "Mastercard Foundation Scholars Program 2031",
      })
    ).toBe(false);
    expect(isSameOpportunity(item, { ...item, provider: "Other" })).toBe(false);
    expect(titleSimilarity("", "")).toBe(0);
  });
});

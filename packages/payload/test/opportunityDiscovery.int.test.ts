/** Runs the whole pipeline on a real Payload and Postgres; only providers are faked. */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import type { BasePayload } from "payload";
import { runDiscovery } from "../src/opportunities/discovery/pipeline";
import type { ProviderConfig } from "../src/opportunities/discovery/providers";
import { destroyTestPayload, getTestPayload } from "./helpers/testPayload";

const PAGE = "https://grants.example.org/fellowship";
const COPY = "https://blog.example.net/fellowship-copy";
let deadline = "2030-03-31";

const config: ProviderConfig = {
  geminiKey: "test",
  tavilyKey: "test",
  firecrawlKey: "test",
  model: "test",
  sleep: async () => undefined,
  fetch: (async (input: string) => {
    const reply = (body: unknown) => Response.json(body);
    if (input.includes("tavily")) {
      return reply({ results: [{ url: PAGE }, { url: COPY }] });
    }
    const quote = `Apply by ${deadline}.`;
    if (input.includes("firecrawl")) {
      return reply({ success: true, data: { markdown: quote, links: [] } });
    }
    return reply({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  isOpportunity: true,
                  title: "Example Climate Fellowship 2030",
                  category: "internships",
                  organization: "Example Trust",
                  description: "A fellowship.",
                  deadline,
                  deadlineQuote: quote,
                }),
              },
            ],
          },
        },
      ],
    });
  }) as unknown as typeof fetch,
};

let payload: BasePayload;
const all = async () =>
  (
    await payload.find({
      collection: "opportunities",
      where: { canonicalUrl: { equals: PAGE } },
      depth: 1,
    })
  ).docs;

beforeAll(async () => {
  payload = await getTestPayload();
  for (const collection of ["opportunities", "opportunity-sources"] as const) {
    await payload.delete({ collection, where: { id: { exists: true } } });
  }
  await payload.updateGlobal({
    slug: "opportunity-settings",
    data: {
      aiDiscoveryEnabled: false,
      autoPublishOfficial: false,
      discoveryIntervalHours: 6,
    },
  });
}, 120_000);

afterAll(async () => {
  await destroyTestPayload();
});

describe("discovery pipeline", () => {
  it("stays off until enabled", async () => {
    expect(await runDiscovery(payload, { config })).toBeNull();
  });

  it("holds new finds for review and merges the copy", async () => {
    await payload.updateGlobal({
      slug: "opportunity-settings",
      data: { aiDiscoveryEnabled: true, autoPublishOfficial: false },
    });
    const report = await runDiscovery(payload, { config, force: true });
    expect(report?.errors).toEqual([]);
    expect(report?.created).toBe(1);
    expect(report?.duplicates).toBe(1);
    expect((await all())[0]?.alternateUrls).toEqual([COPY]);
    const [item] = await all();
    expect(item?.status).toBe("draft");
    expect(item?.reviewStatus).toBe("pending");
  });

  it("publishes only after the source and then the item are approved", async () => {
    const [item] = await all();
    if (!item || typeof item.source !== "object") {
      throw new Error("missing item");
    }
    const approve = () =>
      payload.update({
        collection: "opportunities",
        id: item.id,
        data: { reviewStatus: "approved" },
      });
    await expect(approve()).rejects.toThrow();
    await payload.update({
      collection: "opportunity-sources",
      id: item.source.id,
      data: { status: "approved" },
    });
    await approve();
    expect((await all())[0]?.status).toBe("published");
  });

  it("auto-publishes every discovery while keeping source trust unverified", async () => {
    for (const collection of [
      "opportunities",
      "opportunity-sources",
    ] as const) {
      await payload.delete({ collection, where: { id: { exists: true } } });
    }
    await payload.updateGlobal({
      slug: "opportunity-settings",
      data: { aiDiscoveryEnabled: true, autoPublishOfficial: true },
    });

    const report = await runDiscovery(payload, { config, force: true });
    const [item] = await all();
    if (!item || typeof item.source !== "object") {
      throw new Error("missing auto-published item or source");
    }

    expect(report?.created).toBe(1);
    expect(item.status).toBe("published");
    expect(item.reviewStatus).toBe("not-required");
    expect(item.source.status).toBe("approved");
    expect(item.source.trust).toBe("unverified");
    expect(item.source.ownershipReview).toBe("unreviewed");
    expect(item.source.reviewNotes).toContain(
      "Ownership and trust remain unverified"
    );
  });

  it("does not queue closed finds", async () => {
    await payload.delete({
      collection: "opportunities",
      where: { id: { exists: true } },
    });
    await payload.delete({
      collection: "opportunity-sources",
      where: { id: { exists: true } },
    });
    await payload.updateGlobal({
      slug: "opportunity-settings",
      data: { aiDiscoveryEnabled: true, autoPublishOfficial: false },
    });
    const open = deadline;
    deadline = "2020-01-31";
    const report = await runDiscovery(payload, { config, force: true });
    expect(report?.created).toBe(0);
    deadline = open;
    await runDiscovery(payload, { config, force: true });
    const [item] = await all();
    if (!item) {
      throw new Error("missing open opportunity");
    }
    const sourceId =
      typeof item.source === "object" ? item.source.id : item.source;
    await payload.update({
      collection: "opportunity-sources",
      id: sourceId,
      data: { status: "approved" },
    });
    await payload.update({
      collection: "opportunities",
      id: item.id,
      data: { reviewStatus: "approved" },
    });
  });

  it("sends a changed deadline back to review", async () => {
    const [item] = await all();
    await payload.update({
      collection: "opportunities",
      id: item?.id as string,
      data: { lastCheckedAt: "2020-01-01T00:00:00.000Z" },
    });
    deadline = "2030-04-30";
    const report = await runDiscovery(payload, { config, force: true });
    expect(report?.changed).toBe(1);
    const [updated] = await all();
    expect(updated?.reviewStatus).toBe("pending");
    expect(updated?.deadline).toStartWith("2030-03-31");
  });
});

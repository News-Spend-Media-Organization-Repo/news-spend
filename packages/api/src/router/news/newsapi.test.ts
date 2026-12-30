import { describe, expect, it } from "bun:test";

import { fetchNewsApi } from "./newsapi";

describe("NewsAPI.org Home source", () => {
  it("requests fresh Nigeria headlines with the key in a header", async () => {
    let requestUrl = "";
    let requestHeaders: Headers | undefined;
    const result = await fetchNewsApi((input, init) => {
      requestUrl = String(input);
      requestHeaders = new Headers(init?.headers);
      return Promise.resolve(
        Response.json({
          status: "ok",
          totalResults: 1,
          articles: [
            {
              source: { name: "Example News" },
              title: "Nigeria publishes a new technology policy",
              description: "The government announced the policy today.",
              url: "https://news.example.com/story?utm_source=feed",
              urlToImage: "https://images.example.com/policy.jpg",
              publishedAt: "2026-12-29T10:30:00Z",
            },
          ],
        })
      );
    }, "test-key-not-a-credential");

    const url = new URL(requestUrl);
    expect(url.origin).toBe("https://newsapi.org");
    expect(url.pathname).toBe("/v2/everything");
    expect(url.searchParams.get("q")).toBe("Nigeria OR Lagos OR Abuja");
    expect(url.searchParams.get("language")).toBe("en");
    expect(url.searchParams.get("sortBy")).toBe("publishedAt");
    expect(url.searchParams.get("pageSize")).toBe("20");
    expect(url.searchParams.has("apiKey")).toBe(false);
    expect(requestHeaders?.get("X-Api-Key")).toBe("test-key-not-a-credential");
    expect(result).toMatchObject({
      failures: [],
      items: [
        {
          source: "Example News",
          title: "Nigeria publishes a new technology policy",
          summary: "The government announced the policy today.",
          url: "https://news.example.com/story?utm_source=feed",
          publishedAt: "2026-12-29T10:30:00.000Z",
          imageUrl: "https://images.example.com/policy.jpg",
        },
      ],
    });
  });

  it("skips articles with unsafe links and rejects non-HTTPS images", async () => {
    const result = await fetchNewsApi(
      () =>
        Promise.resolve(
          Response.json({
            status: "ok",
            articles: [
              {
                title: "Unsafe article",
                url: "javascript:alert(1)",
                urlToImage: "http://images.example.com/unsafe.jpg",
              },
              {
                title: "Safe article",
                url: "https://news.example.com/safe",
                urlToImage: "http://images.example.com/unsafe.jpg",
              },
            ],
          })
        ),
      "test-key-not-a-credential"
    );

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.imageUrl).toBeNull();
  });

  it("does not make a request without a server secret", async () => {
    let called = false;
    const result = await fetchNewsApi(() => {
      called = true;
      return Promise.resolve(Response.json({}));
    }, "");

    expect(called).toBe(false);
    expect(result).toEqual({
      items: [],
      failures: [
        {
          source: "NewsAPI.org",
          message: "NEWSAPI_API_KEY is not configured",
        },
      ],
    });
  });
});

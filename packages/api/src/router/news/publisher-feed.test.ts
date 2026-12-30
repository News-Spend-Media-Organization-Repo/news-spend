import { describe, expect, it } from "bun:test";
import {
  fetchPublisherNews,
  PUBLISHER_FEED_SOURCES,
  parsePublisherFeed,
} from "./publisher-feed";

function rss(sourceUrl: string, storyUrl: string): string {
  return `<?xml version="1.0"?>
    <rss version="2.0">
      <channel>
        <title>Publisher feed</title>
        <item>
          <title>Live publisher headline</title>
          <link>${storyUrl}</link>
          <description><![CDATA[<p>Publisher summary</p>]]></description>
          <pubDate>Mon, 28 Dec 2026 10:00:00 GMT</pubDate>
        </item>
        <item>
          <title>Other publisher headline</title>
          <link>${sourceUrl}story/2</link>
          <description>Second summary</description>
          <media:content xmlns:media="http://search.yahoo.com/mrss/" url="https://images.example.com/photo.jpg" medium="image"/>
          <pubDate>Mon, 28 Dec 2026 09:00:00 GMT</pubDate>
        </item>
      </channel>
    </rss>`;
}

describe("publisher feeds", () => {
  it("keeps live entries from the publisher host and returns source links", () => {
    const source = PUBLISHER_FEED_SOURCES[0];
    const items = parsePublisherFeed(
      source,
      rss(source.publisherUrl, "https://attacker.example/story/1")
    );

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      source: source.name,
      title: "Other publisher headline",
      summary: "Second summary",
      url: `${source.publisherUrl}story/2`,
      publishedAt: "2026-12-28T09:00:00.000Z",
      imageUrl: "https://images.example.com/photo.jpg",
    });
    expect(items[0]?.id.startsWith("publisher-")).toBe(true);
  });

  it("returns available feeds when one publisher is temporarily unavailable", async () => {
    const fetcher = async (input: string | Request | URL) => {
      const source = PUBLISHER_FEED_SOURCES.find(
        ({ feedUrl }) => feedUrl === String(input)
      );
      if (!source) {
        throw new Error("Unexpected feed URL");
      }
      if (source.id === "new-york-post") {
        return new Response("unavailable", { status: 503 });
      }
      const host = new URL(source.publisherUrl).origin;
      return new Response(rss(source.publisherUrl, `${host}/story/1`), {
        headers: { "content-type": "application/rss+xml" },
      });
    };

    const result = await fetchPublisherNews(fetcher);

    expect(result.items).toHaveLength((PUBLISHER_FEED_SOURCES.length - 1) * 2);
    expect(result.failures).toEqual([
      { source: "New York Post", message: "HTTP 503" },
    ]);
  });
});

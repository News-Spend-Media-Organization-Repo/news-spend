import { createHash } from "node:crypto";
import {
  type FeedItem,
  parseSource,
} from "@news-spend-media/payload/opportunities/formats";

export const PUBLISHER_FEED_SOURCES = [
  {
    id: "sahara-reporters",
    name: "Sahara Reporters",
    feedUrl: "https://saharareporters.com/rss.xml",
    publisherUrl: "https://saharareporters.com/",
  },
  {
    id: "new-york-post",
    name: "New York Post",
    feedUrl: "https://nypost.com/feed/",
    publisherUrl: "https://nypost.com/",
  },
  {
    id: "new-york-times",
    name: "The New York Times",
    feedUrl: "https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml",
    publisherUrl: "https://www.nytimes.com/",
  },
  {
    id: "un-news",
    name: "UN News",
    feedUrl: "https://news.un.org/feed/subscribe/en/news/all/rss.xml",
    publisherUrl: "https://news.un.org/",
  },
  {
    id: "afrinvest",
    name: "Afrinvest",
    feedUrl: "https://afrinvest.com/feed/",
    publisherUrl: "https://afrinvest.com/",
  },
] as const;

export type PublisherFeedSource = (typeof PUBLISHER_FEED_SOURCES)[number];

export type PublisherNewsItem = {
  id: string;
  source: string;
  title: string;
  summary: string;
  url: string;
  publishedAt: string | null;
  imageUrl: string | null;
};

export type PublisherFeedFailure = {
  source: string;
  message: string;
};

export type PublisherNewsResult = {
  items: PublisherNewsItem[];
  failures: PublisherFeedFailure[];
};

const TRAILING_SLASH_RE = /\/$/;

function canonicalArticleUrl(value: string): string {
  try {
    const url = new URL(value);
    url.hash = "";
    for (const key of url.searchParams.keys()) {
      if (
        key.toLowerCase().startsWith("utm_") ||
        ["fbclid", "gclid"].includes(key.toLowerCase())
      ) {
        url.searchParams.delete(key);
      }
    }
    return url.href.replace(TRAILING_SLASH_RE, "");
  } catch {
    return value.trim();
  }
}

/** Combines live publisher feeds and the API without showing duplicate links. */
export function mergePublisherNewsResults(
  ...results: PublisherNewsResult[]
): PublisherNewsResult {
  const seen = new Set<string>();
  const items = results
    .flatMap(({ items }) => items)
    .filter((item) => {
      const url = canonicalArticleUrl(item.url);
      if (!url || seen.has(url)) {
        return false;
      }
      seen.add(url);
      return true;
    })
    .sort((a, b) => {
      if (!a.publishedAt) {
        return 1;
      }
      if (!b.publishedAt) {
        return -1;
      }
      return Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
    })
    .slice(0, MAX_PUBLISHER_ITEMS);

  return { items, failures: results.flatMap(({ failures }) => failures) };
}

type FeedFetcher = (
  input: string | Request | URL,
  init?: RequestInit
) => Promise<Response>;

const MAX_PUBLISHER_ITEMS = 120;
const SUMMARY_MAX_LENGTH = 280;
const REQUEST_TIMEOUT_MS = 8000;

function publishedAt(value: string | undefined): string | null {
  if (!value) {
    return null;
  }
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function itemFromFeed(
  source: PublisherFeedSource,
  item: FeedItem
): PublisherNewsItem | null {
  const title = item.title.trim();
  const url = item.url.trim();
  if (!(title && url)) {
    return null;
  }

  const summary = item.summary.trim();
  let imageUrl: string | null = null;
  const image = item.image ?? item.banner_image ?? item.image_url;
  if (image) {
    try {
      const parsed = new URL(image, source.publisherUrl);
      if (
        parsed.protocol === "https:" &&
        !parsed.username &&
        !parsed.password
      ) {
        imageUrl = parsed.href;
      }
    } catch {
      // An unusable image must not hide the live headline.
    }
  }
  return {
    id: `publisher-${createHash("sha256")
      .update(`${source.id}:${url}`)
      .digest("hex")
      .slice(0, 24)}`,
    source: source.name,
    title,
    summary: summary.slice(0, SUMMARY_MAX_LENGTH),
    url,
    publishedAt: publishedAt(item.date_published),
    imageUrl,
  };
}

export function parsePublisherFeed(
  source: PublisherFeedSource,
  body: string
): PublisherNewsItem[] {
  const parsed = parseSource(body, source.publisherUrl);
  return parsed.items
    .map((item) => itemFromFeed(source, item))
    .filter((item): item is PublisherNewsItem => item !== null);
}

export async function fetchPublisherNews(
  fetcher: FeedFetcher = fetch
): Promise<PublisherNewsResult> {
  const results = await Promise.all(
    PUBLISHER_FEED_SOURCES.map(async (source) => {
      try {
        const response = await fetcher(source.feedUrl, {
          headers: {
            Accept:
              "application/rss+xml, application/atom+xml, application/xml, text/xml",
          },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        return {
          items: parsePublisherFeed(source, await response.text()),
          failure: null,
        };
      } catch (error) {
        return {
          items: [],
          failure: {
            source: source.name,
            message:
              error instanceof Error ? error.message : "Feed request failed",
          },
        };
      }
    })
  );

  const items = results
    .flatMap((result) => result.items)
    .sort((a, b) => {
      if (!a.publishedAt) {
        return 1;
      }
      if (!b.publishedAt) {
        return -1;
      }
      return Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
    })
    .slice(0, MAX_PUBLISHER_ITEMS);

  return {
    items,
    failures: results.flatMap((result) =>
      result.failure ? [result.failure] : []
    ),
  };
}

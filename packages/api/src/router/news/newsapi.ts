import { createHash } from "node:crypto";

import { withCache } from "../../lib/cache";
import type { PublisherNewsItem, PublisherNewsResult } from "./publisher-feed";

const ENDPOINT = "https://newsapi.org/v2/everything";
const REQUEST_TIMEOUT_MS = 8000;
const RESULT_LIMIT = 20;
const SUMMARY_MAX_LENGTH = 280;
const CACHE_TTL_S = 6 * 60 * 60;
const CACHE_TTL_MS = CACHE_TTL_S * 1000;
const QUERY = "Nigeria OR Lagos OR Abuja";
const TAG_RE = /<[^>]*>/g;
const NONBREAKING_SPACE_RE = /&nbsp;/gi;
const WHITESPACE_RE = /\s+/g;
const TRAILING_CONTENT_RE = /\s*\[\+\d+\s+chars\]\s*$/i;
const WWW_PREFIX_RE = /^www\./;
const EMPTY_FAILURE = {
  source: "NewsAPI.org",
  message: "NEWSAPI_API_KEY is not configured",
};

type FeedFetcher = (
  input: string | Request | URL,
  init?: RequestInit
) => Promise<Response>;

type NewsApiArticle = {
  title?: unknown;
  description?: unknown;
  content?: unknown;
  url?: unknown;
  urlToImage?: unknown;
  publishedAt?: unknown;
  source?: { name?: unknown } | null;
};

type NewsApiResponse = {
  status?: unknown;
  articles?: unknown;
};

function safeHttpsUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

function cleanText(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }
  return value
    .replace(TAG_RE, " ")
    .replace(NONBREAKING_SPACE_RE, " ")
    .replace(WHITESPACE_RE, " ")
    .trim();
}

function itemFromArticle(article: NewsApiArticle): PublisherNewsItem | null {
  const title = cleanText(article.title);
  const url = safeHttpsUrl(article.url);
  if (!(title && url)) {
    return null;
  }

  const imageUrl = safeHttpsUrl(article.urlToImage);
  const publishedAt =
    typeof article.publishedAt === "string" &&
    Number.isFinite(Date.parse(article.publishedAt))
      ? new Date(article.publishedAt).toISOString()
      : null;
  const source =
    typeof article.source?.name === "string" && article.source.name.trim()
      ? article.source.name.trim()
      : new URL(url).hostname.replace(WWW_PREFIX_RE, "");
  const summary = cleanText(article.description || article.content)
    .replace(TRAILING_CONTENT_RE, "")
    .slice(0, SUMMARY_MAX_LENGTH);

  return {
    id: `newsapi-${createHash("sha256").update(url).digest("hex").slice(0, 24)}`,
    source,
    title,
    summary,
    url,
    publishedAt,
    imageUrl,
  };
}

function failure(message: string): PublisherNewsResult {
  return { items: [], failures: [{ source: "NewsAPI.org", message }] };
}

export async function fetchNewsApi(
  fetcher: FeedFetcher = fetch,
  apiKey = process.env.NEWSAPI_API_KEY
): Promise<PublisherNewsResult> {
  const key = apiKey?.trim();
  if (!key) {
    return failure(EMPTY_FAILURE.message);
  }

  const now = new Date();
  const from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const url = new URL(ENDPOINT);
  url.searchParams.set("q", QUERY);
  url.searchParams.set("from", from.toISOString().slice(0, 10));
  url.searchParams.set("to", now.toISOString().slice(0, 10));
  url.searchParams.set("language", "en");
  url.searchParams.set("sortBy", "publishedAt");
  url.searchParams.set("pageSize", String(RESULT_LIMIT));

  try {
    const response = await fetcher(url, {
      headers: {
        Accept: "application/json",
        "X-Api-Key": key,
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      return failure(`NewsAPI.org returned HTTP ${response.status}`);
    }

    const body = (await response.json()) as NewsApiResponse;
    if (body.status !== "ok" || !Array.isArray(body.articles)) {
      return failure("NewsAPI.org returned an invalid response");
    }

    return {
      items: body.articles
        .slice(0, RESULT_LIMIT)
        .map((article) => itemFromArticle(article as NewsApiArticle))
        .filter((item): item is PublisherNewsItem => item !== null),
      failures: [],
    };
  } catch (error) {
    return failure(
      error instanceof Error ? error.message : "NewsAPI.org request failed"
    );
  }
}

let memoryCache: { expiresAt: number; result: PublisherNewsResult } | undefined;
let inFlight: Promise<PublisherNewsResult> | undefined;

/**
 * Keeps the free/development API within its request limit even when Redis is
 * unavailable. User pull-to-refresh does not bypass this six-hour cache.
 */
export async function fetchNewsApiCached(): Promise<PublisherNewsResult> {
  if (!process.env.NEWSAPI_API_KEY?.trim()) {
    return failure(EMPTY_FAILURE.message);
  }

  if (memoryCache && memoryCache.expiresAt > Date.now()) {
    return memoryCache.result;
  }
  if (inFlight) {
    return inFlight;
  }

  inFlight = (async () => {
    try {
      const result = await withCache(
        "news:newsapi:home:v1",
        { ttl: CACHE_TTL_S },
        async () => {
          const fresh = await fetchNewsApi();
          if (fresh.failures.length > 0) {
            throw new Error(fresh.failures[0]?.message ?? "NewsAPI.org failed");
          }
          return fresh;
        }
      );
      memoryCache = { expiresAt: Date.now() + CACHE_TTL_MS, result };
      return result;
    } catch (error) {
      return failure(
        error instanceof Error ? error.message : "NewsAPI.org request failed"
      );
    }
  })();

  try {
    return await inFlight;
  } finally {
    inFlight = undefined;
  }
}

export function resetNewsApiCacheForTests(): void {
  memoryCache = undefined;
  inFlight = undefined;
}

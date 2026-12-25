import type { News } from "@news-spend-media/payload/types";

import { withCache } from "../../lib/cache";

/**
 * Editor-curated picks lead the carousel. Ranked lowest rank first;
 * unranked picks sit below ranked ones, newest first. Anything the app
 * shows here was chosen by a person, which is the whole point: at low
 * traffic the algorithmic ranking below is decided by single opens.
 */
async function curatedPicks(
  payload: any,
  limit: number
): Promise<{ picks: any[] }> {
  const res = await payload.find({
    collection: "news",
    where: {
      _status: { equals: "published" },
      featured: { equals: true },
      // An end time that has passed drops the pick on its own, so a story an
      // admin forgot to unfeature does not stay on the carousel. No end time
      // means featured before expiry existed, or by hand: it stays.
      or: [
        { featuredUntil: { exists: false } },
        { featuredUntil: { greater_than: new Date().toISOString() } },
      ],
    },
    depth: 1,
    limit: 20,
    pagination: false,
    select: { content: false, keyPoints: false },
  });
  const picks = [...res.docs].sort((a: any, b: any) => {
    const ra =
      typeof a.featuredRank === "number"
        ? a.featuredRank
        : Number.POSITIVE_INFINITY;
    const rb =
      typeof b.featuredRank === "number"
        ? b.featuredRank
        : Number.POSITIVE_INFINITY;
    if (ra !== rb) {
      return ra - rb;
    }
    return (
      new Date(b.publishedAt ?? b.createdAt).getTime() -
      new Date(a.publishedAt ?? a.createdAt).getTime()
    );
  });
  return { picks: picks.slice(0, limit) };
}

async function trendingFallback(
  payload: any,
  limit: number,
  excludeIds: string[]
): Promise<any[]> {
  let cachedResult: any[] | null = null;

  // try redis first
  try {
    const { getRedis } = await import("../../lib/redis");
    const r = getRedis();
    const cached = await r.get("trending:news");
    if (cached) {
      const parsed = JSON.parse(cached) as { id: string; score: number }[];
      // Grab a larger pool to account for unpublished/drafted items
      const candidateIds = parsed
        .slice(0, limit * 3 + excludeIds.length)
        .map((p) => p.id)
        .filter((id) => !excludeIds.includes(id));
      if (candidateIds.length) {
        const res = await payload.find({
          collection: "news",
          where: {
            id: { in: candidateIds },
            _status: { equals: "published" },
          },
          depth: 1,
          limit: candidateIds.length,
          pagination: false,
          select: { content: false, keyPoints: false },
        });
        // preserve score order from cache
        const docsById = new Map(res.docs.map((d) => [d.id, d]));
        const ordered = candidateIds
          .map((id) => docsById.get(id))
          .filter(Boolean);
        cachedResult = ordered.slice(0, limit);
      }
    }
  } catch {
    // ignore redis errors
  }

  if (cachedResult && cachedResult.length >= limit) {
    return cachedResult;
  }

  if (cachedResult && cachedResult.length > 0) {
    const remaining = limit - cachedResult.length;
    const news = await payload.find({
      collection: "news",
      limit: remaining,
      depth: 1,
      sort: "-createdAt",
      select: { content: false, keyPoints: false },
      where: {
        _status: { equals: "published" },
        id: { not_in: [...cachedResult.map((d: any) => d.id), ...excludeIds] },
      },
    });
    return [...cachedResult, ...news.docs];
  }

  const news = await payload.find({
    collection: "news",
    limit,
    depth: 1,
    sort: "-createdAt",
    select: { content: false, keyPoints: false },
    where: {
      _status: { equals: "published" },
      ...(excludeIds.length ? { id: { not_in: excludeIds } } : {}),
    },
  });
  return news.docs;
}

/** The stories in Home's Trending carousel, in order. */
export async function trendingStories(
  payload: any,
  limit: number
): Promise<News[]> {
  const { picks } = await curatedPicks(payload, limit);
  if (picks.length >= limit) {
    return picks;
  }
  const rest = await trendingFallback(
    payload,
    limit - picks.length,
    picks.map((story: News) => story.id)
  );
  return [...picks, ...rest];
}

/** How many stories the app asks for in the carousel. */
export const CAROUSEL_SIZE = 7;
const RELATED_PER_ROW = 6;
const RELATED_POOL_SIZE = 40;
/**
 * The ranking behind the row is held this long. It is recomputed every few
 * minutes, and following it that closely would reshuffle the row under a
 * reader who had only gone to read a story and come back.
 */
const RELATED_POOL_TTL_S = 3 * 60 * 60;

type RankedStory = Pick<News, "id" | "publishedAt">;

/** The most-read stories of the past week, best first. */
async function mostRead(
  payload: any,
  forceRefresh: boolean
): Promise<RankedStory[]> {
  // Not the stories themselves, so one unpublished meanwhile is not shown.
  return await withCache<RankedStory[]>(
    "news:related-ranking",
    { ttl: RELATED_POOL_TTL_S, forceRefresh },
    async () =>
      (await trendingFallback(payload, RELATED_POOL_SIZE, [])).map(
        ({ id, publishedAt }) => ({ id, publishedAt })
      )
  );
}

/** The stories with these ids that are still published, in the same order. */
async function publishedStories(payload: any, ids: string[]): Promise<News[]> {
  if (ids.length === 0) {
    return [];
  }
  const found = await payload.find({
    collection: "news",
    where: { id: { in: ids }, _status: { equals: "published" } },
    depth: 1,
    limit: ids.length,
    pagination: false,
    select: { content: false, keyPoints: false },
  });
  const byId = new Map<string, News>(
    found.docs.map((story: News) => [story.id, story])
  );
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/**
 * "People are also reading" for `news.home`, which knows only its own page:
 * each page takes the next few of the most read, leaving out the stories in
 * the carousel and on that page, and starting over when they run out.
 */
export async function relatedStories({
  payload,
  turn,
  met,
  forceRefresh,
}: {
  payload: any;
  /** 0 for the first row in the feed, 1 for the next. */
  turn: number;
  met: string[];
  forceRefresh: boolean;
}): Promise<News[]> {
  const pool = (await mostRead(payload, forceRefresh))
    .map(({ id }) => id)
    .filter((id) => !met.includes(id));
  if (pool.length === 0) {
    return [];
  }
  const start = (turn * RELATED_PER_ROW) % pool.length;
  return await publishedStories(
    payload,
    [...pool.slice(start), ...pool.slice(0, start)].slice(0, RELATED_PER_ROW)
  );
}

/**
 * "People are also reading" for a feed that knows how far the reader has come.
 * The most read of those still new to them come first. Only when there are too
 * few does it go back to stories from further up, and last of all to ones an
 * earlier row offered.
 */
export async function unmetStories({
  payload,
  onScreen,
  reachedBack,
  offered,
  forceRefresh,
}: {
  payload: any;
  /** In the carousel or on this page: never offered. */
  onScreen: string[];
  /** Publish date of the last story shown. The feed held all newer ones. */
  reachedBack: string;
  /** Stories that earlier rows offered. */
  offered: string[];
  forceRefresh: boolean;
}): Promise<News[]> {
  const rankOf = ({ id, publishedAt }: RankedStory) => {
    if (offered.includes(id)) {
      return 2;
    }
    return new Date(publishedAt) >= new Date(reachedBack) ? 1 : 0;
  };
  const ids = (await mostRead(payload, forceRefresh))
    .filter(({ id }) => !onScreen.includes(id))
    .map((story) => ({ id: story.id, seen: rankOf(story) }))
    .sort((a, b) => a.seen - b.seen)
    .slice(0, RELATED_PER_ROW)
    .map(({ id }) => id);
  return await publishedStories(payload, ids);
}

import { createHash, randomUUID } from "node:crypto";
import type { HomeFeedSettings } from "@news-spend-media/payload/lib/appSettings";
import type { News, PartnerContent } from "@news-spend-media/payload/types";
import type { Where } from "payload";
import z from "zod";

import type { Context } from "../../context";
import { withCache } from "../../lib/cache";
import { shapeForPlacements } from "../../lib/shapeForPlacements";
import { readHomeFeedSettings } from "../appSettings";
import { type ListedEvent, listedEvents } from "../events";
import { fetchPartnerContent, fetchPromoMedia } from "./content-fetchers";
import {
  type FeedProgress,
  type HomeFeedRow,
  inTurn,
  orderHomeFeed,
  startOfFeed,
} from "./home-feed-order";
import { fetchNewsApiCached } from "./newsapi";
import {
  fetchPublisherNews,
  mergePublisherNewsResults,
  type PublisherNewsResult,
} from "./publisher-feed";
import { CAROUSEL_SIZE, trendingStories, unmetStories } from "./trending";

const STORIES_PER_PAGE = 10;
/** Everyone on the same page within this long gets the same one. */
const PAGE_TTL_S = 90;
const PARTNER_TTL_S = 5 * 60;
// Home checks every minute; keep publisher feeds fresh without polling sources
// on every client request. Pull-to-refresh can still bypass this cache.
const PUBLISHER_NEWS_TTL_S = 5 * 60;
const HOME_CMS_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/**
 * How long the same ads and promos stay in the same places. Coming back from a
 * story must not change what is around it, or make Google load new ads.
 */
const SEED_MS = 10 * 60 * 1000;

const BOOKS_PLACEMENT = "homepage-trending-books";
const ADS_PLACEMENT = "homepage-ads-banner";
/** More than are ever live at once, so everything gets its turn. */
const PARTNER_POOL = 50;
const MAX_BOOKS = 12;
const MAX_EVENTS = 8;
/** Events come from another company's service, which must not hold up Home. */
const EVENTS_WAIT_MS = 2000;

/** Stories published at the very same moment that a cursor can tell apart. */
const MAX_GIVEN = 50;
/** As many stories as "People are also reading" has to choose from. */
const MAX_OFFERED = 40;

const count = z.number().int().min(0).max(100_000);

const cursorSchema = z.object({
  /** The last story's publish date, and the stories already given at it. */
  before: z.iso.datetime(),
  given: z.array(z.string().max(64)).max(MAX_GIVEN),
  /** The carousel's stories, which the feed leaves out. */
  carousel: z.array(z.string().max(64)).max(CAROUSEL_SIZE),
  /** What "People are also reading" has offered so far. */
  offered: z.array(z.string().max(64)).max(MAX_OFFERED),
  progress: z.object({
    seed: z.string().min(1).max(64),
    stories: count,
    sinceAd: count,
    sinceBig: count,
    sinceSection: count,
    ads: count,
    partnerAds: count,
    promos: count,
    related: count,
    eventsDone: z.boolean(),
    booksDone: z.boolean(),
  }),
});

type Cursor = z.output<typeof cursorSchema>;

const writeCursor = (cursor: Cursor) =>
  Buffer.from(JSON.stringify(cursor)).toString("base64url");

function readCursor(value: string): Cursor | null {
  try {
    const parsed = cursorSchema.safeParse(
      JSON.parse(Buffer.from(value, "base64url").toString("utf8"))
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export type HomeFeedPage = {
  docs: HomeFeedRow[];
  /** Stories shown with their photo across the screen. */
  bigIds: string[];
  /** The Trending carousel, on the first page only. */
  trending: News[] | null;
  nextCursor: string | null;
};

const publishDate = (story: News) => new Date(story.publishedAt).toISOString();

/** Only CMS articles published within the last day belong in Home. */
function isFreshHomeCmsStory(
  story: Pick<News, "publishedAt">,
  now: Date
): boolean {
  const publishedAt =
    typeof story.publishedAt === "string"
      ? Date.parse(story.publishedAt)
      : Number.NaN;
  return (
    Number.isFinite(publishedAt) &&
    publishedAt >= now.getTime() - HOME_CMS_MAX_AGE_MS &&
    publishedAt <= now.getTime()
  );
}

/**
 * The stories after the ones already given. Follows the last story's date, not
 * a page number, so one published meanwhile does not push a story the reader
 * has seen onto the next page.
 */
async function nextStories(
  payload: Context["payload"],
  after: Cursor | null,
  carousel: string[],
  now: Date
): Promise<{ stories: News[]; more: boolean }> {
  const and: Where[] = [
    { type: { equals: "article" } },
    { _status: { equals: "published" } },
    {
      publishedAt: {
        greater_than_equal: new Date(
          now.getTime() - HOME_CMS_MAX_AGE_MS
        ).toISOString(),
      },
    },
    { publishedAt: { less_than_equal: now.toISOString() } },
  ];
  if (carousel.length > 0) {
    and.push({ id: { not_in: carousel } });
  }
  if (after) {
    and.push({
      or: [
        { publishedAt: { less_than: after.before } },
        {
          and: [
            { publishedAt: { equals: after.before } },
            { id: { not_in: after.given } },
          ],
        },
      ],
    });
  }

  const { docs } = await payload.find({
    collection: "news",
    where: { and },
    sort: "-publishedAt",
    depth: 1,
    // One more than is shown, to know whether there is another page.
    limit: STORIES_PER_PAGE + 1,
    pagination: false,
    select: { content: false, keyPoints: false },
  });
  return {
    stories: (docs as News[]).slice(0, STORIES_PER_PAGE),
    more: docs.length > STORIES_PER_PAGE,
  };
}

/** Partner items, or none: a missing ad must never cost the reader the news. */
async function partnerPool(
  name: string,
  load: () => Promise<{ docs: PartnerContent[] }>
): Promise<PartnerContent[]> {
  try {
    return await withCache(
      `news:feed-pool:${name}`,
      { ttl: PARTNER_TTL_S },
      async () => (await load()).docs
    );
  } catch {
    return [];
  }
}

/** Events still to come, soonest first. */
async function upcomingEvents(shows: Context["shows"]): Promise<ListedEvent[]> {
  if (!shows) {
    return [];
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const { data } = await Promise.race([
      listedEvents(shows, { limit: 20, onSale: true }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Events took too long")),
          EVENTS_WAIT_MS
        );
      }),
    ]);
    const endOf = (event: ListedEvent) =>
      new Date(event.endsAt ?? event.startsAt).getTime();
    return data
      .filter((event) => endOf(event) > Date.now())
      .sort(
        (a, b) =>
          new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()
      )
      .slice(0, MAX_EVENTS);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function loadHomeNews({
  after,
  fresh,
  publisherNewsFetcher,
  newsApiFetcher,
}: {
  after: Cursor | null;
  fresh: boolean;
  publisherNewsFetcher: Context["publisherNewsFetcher"];
  newsApiFetcher: Context["newsApiFetcher"];
}): Promise<PublisherNewsResult> {
  if (after) {
    return { items: [], failures: [] };
  }

  const [publisherNews, newsApi] = await Promise.all([
    withCache(
      "news:publisher-feeds:v1",
      { ttl: PUBLISHER_NEWS_TTL_S, forceRefresh: fresh },
      () => (publisherNewsFetcher ?? fetchPublisherNews)()
    ),
    newsApiFetcher ? newsApiFetcher() : fetchNewsApiCached(),
  ]);

  return mergePublisherNewsResults(publisherNews, newsApi);
}

function showEventsWithoutStories(
  rows: HomeFeedRow[],
  stories: News[],
  events: ListedEvent[],
  eventsAfter: number | null
): HomeFeedRow[] {
  const alreadyHasEvents = rows.some(
    (row) => "_type" in row && row._type === "events"
  );
  if (stories.length > 0 || eventsAfter === null || alreadyHasEvents) {
    return rows;
  }
  return [
    {
      _type: "events",
      type: "events",
      id: "home-events",
      data: events,
    },
    ...rows,
  ];
}

type PageContent = {
  stories: News[];
  more: boolean;
  ads: PartnerContent[];
  promos: PartnerContent[];
  books: PartnerContent[];
  events: ListedEvent[];
  homeNews: PublisherNewsResult;
};

async function loadPageContent({
  payload,
  shows,
  settings,
  after,
  carousel,
  fresh,
  from,
  now,
  publisherNewsFetcher,
  newsApiFetcher,
}: {
  payload: Context["payload"];
  shows: Context["shows"];
  settings: HomeFeedSettings;
  after: Cursor | null;
  carousel: string[];
  fresh: boolean;
  from: FeedProgress;
  now: Date;
  publisherNewsFetcher: Context["publisherNewsFetcher"];
  newsApiFetcher: Context["newsApiFetcher"];
}): Promise<PageContent> {
  const [{ stories, more }, ads, promos, books, events, homeNews] =
    await Promise.all([
      nextStories(payload, after, carousel, now),
      partnerPool("ads", () =>
        fetchPartnerContent({
          payload,
          placements: [ADS_PLACEMENT],
          limit: PARTNER_POOL,
        })
      ),
      settings.promoVideos
        ? partnerPool("promos", () =>
            fetchPromoMedia({ payload, limit: PARTNER_POOL })
          )
        : [],
      settings.booksAfter === null || from.booksDone
        ? []
        : partnerPool("books", () =>
            fetchPartnerContent({
              payload,
              placements: [BOOKS_PLACEMENT],
              limit: PARTNER_POOL,
            })
          ),
      settings.eventsAfter === null || from.eventsDone
        ? []
        : upcomingEvents(shows),
      loadHomeNews({ after, fresh, publisherNewsFetcher, newsApiFetcher }),
    ]);

  return { stories, more, ads, promos, books, events, homeNews };
}

async function buildPage(
  {
    payload,
    shows,
    publisherNewsFetcher,
    newsApiFetcher,
  }: Pick<
    Context,
    "payload" | "shows" | "publisherNewsFetcher" | "newsApiFetcher"
  >,
  settings: HomeFeedSettings,
  after: Cursor | null,
  fresh: boolean
): Promise<HomeFeedPage> {
  const now = new Date();
  const trending = after
    ? null
    : (await trendingStories(payload, CAROUSEL_SIZE)).filter((story) =>
        isFreshHomeCmsStory(story, now)
      );
  const carousel = after?.carousel ?? (trending ?? []).map((story) => story.id);
  const from =
    after?.progress ??
    startOfFeed(
      fresh
        ? randomUUID().slice(0, 8)
        : Math.floor(Date.now() / SEED_MS).toString(36)
    );

  const { stories, more, ads, promos, books, events, homeNews } =
    await loadPageContent({
      payload,
      shows,
      settings,
      after,
      carousel,
      fresh,
      from,
      now,
      publisherNewsFetcher,
      newsApiFetcher,
    });
  for (const failure of homeNews.failures) {
    payload.logger.warn(
      { source: failure.source, error: failure.message },
      "Home news source unavailable"
    );
  }

  const { rows, bigIds, progress, relatedRows } = orderHomeFeed(
    {
      stories,
      events,
      // The placement also holds banners, which are not books.
      books: inTurn(
        books.filter(({ type }) => type === "book"),
        from.seed
      )
        .slice(0, MAX_BOOKS)
        .map((book) => shapeForPlacements(book, [BOOKS_PLACEMENT])),
      partnerAds: ads.map((ad) => shapeForPlacements(ad, [ADS_PLACEMENT])),
      promos,
    },
    settings,
    from
  );
  const homeRows = showEventsWithoutStories(
    rows,
    stories,
    events,
    settings.eventsAfter
  );

  const last = stories.at(-1);
  const before = last ? publishDate(last) : null;
  const publisherRows: HomeFeedRow[] = homeNews.items.length
    ? [
        {
          _type: "publisherNews",
          type: "publisherNews",
          id: "home-publisher-news",
          data: homeNews.items,
        },
      ]
    : [];
  let offered = after?.offered ?? [];
  if (before) {
    for (const row of relatedRows) {
      row.data = (
        await unmetStories({
          payload,
          onScreen: [...carousel, ...stories.map((story) => story.id)],
          reachedBack: before,
          offered,
          forceRefresh: fresh,
        })
      ).filter((story) => isFreshHomeCmsStory(story, now));
      offered = [...offered, ...row.data.map((story) => story.id)];
    }
  }

  return {
    docs: [...publisherRows, ...homeRows].filter(
      (row) =>
        !("_type" in row && row._type === "relatedNews") || row.data.length > 0
    ),
    bigIds,
    trending,
    nextCursor:
      more && before
        ? writeCursor({
            before,
            given: [
              // Still the same moment as the page before, so add to its list.
              ...(after?.before === before ? after.given : []),
              ...stories
                .filter((story) => publishDate(story) === before)
                .map((story) => story.id),
            ].slice(-MAX_GIVEN),
            carousel,
            offered: [...new Set(offered)].slice(-MAX_OFFERED),
            progress,
          })
        : null,
  };
}

/** One page of Home's feed, or null when the cursor is not one of ours. */
export async function homeFeedPage(
  context: Pick<
    Context,
    "payload" | "shows" | "publisherNewsFetcher" | "newsApiFetcher"
  >,
  { cursor, forceRefresh }: { cursor: string | null; forceRefresh: boolean }
): Promise<HomeFeedPage | null> {
  const after = cursor ? readCursor(cursor) : null;
  if (cursor && !after) {
    return null;
  }

  const settings = await readHomeFeedSettings(context.payload);
  // Later pages follow from the first, so only that one can be asked for anew.
  const fresh = forceRefresh && !after;
  // The settings are part of the name, so a change in the CMS shows at once.
  const name = createHash("sha256")
    .update(JSON.stringify([cursor, settings]))
    .digest("base64url");

  return await withCache(
    `news:feed:${name}`,
    { ttl: PAGE_TTL_S, forceRefresh: fresh },
    () => buildPage(context, settings, after, fresh)
  );
}

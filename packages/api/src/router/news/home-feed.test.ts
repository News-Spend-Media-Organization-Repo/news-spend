import { beforeEach, describe, expect, it } from "bun:test";
import { call } from "@orpc/server";

import { clearShowsCache } from "../../lib/shows/cache";
import { createFakePayload, expectError, mockContext } from "../../test-utils";
import { resetHomeFeedCache } from "../appSettings";
import { newsRouter } from ".";

type Doc = Record<string, unknown>;

/** Number 0 is the newest, thirty minutes apart. */
const publishedAt = (index: number) =>
  new Date(Date.now() - index * 1_800_000).toISOString();

const story = (index: number, overrides: Doc = {}): Doc => ({
  id: `n${index}`,
  slug: `a${index}`,
  title: `Story ${index}`,
  type: "article",
  _status: "published",
  createdAt: publishedAt(index),
  publishedAt: publishedAt(index),
  ...overrides,
});
const manyStories = (count: number) =>
  Array.from({ length: count }, (_, index) => story(index));

const partner = (id: string, placement: string, overrides: Doc = {}): Doc => ({
  id,
  type: "banner",
  status: "active",
  placements: [placement],
  condition: "Buy one",
  adCopy: "Nice things",
  points: 50,
  ...overrides,
});

function setup({
  news = manyStories(40),
  partners = [],
  settings,
  shows = null,
  newsApiItems = [],
}: {
  news?: Doc[];
  partners?: Doc[];
  settings?: Doc;
  shows?: unknown;
  newsApiItems?: Doc[];
} = {}) {
  const payload = createFakePayload({
    collections: {
      news: news as never,
      "partner-content": partners as never,
    },
    globals: settings ? { "app-settings": settings } : {},
  });
  const context = mockContext({
    payload,
    shows: shows as never,
    user: null as never,
    publisherNewsFetcher: async () => ({ items: [], failures: [] }),
    newsApiFetcher: async () => ({
      items: newsApiItems as never,
      failures: [],
    }),
  });
  const page = (cursor?: string | null, forceRefresh = true) =>
    call(newsRouter.feed, { cursor, forceRefresh }, { context });
  return { payload, page };
}

type Page = Awaited<ReturnType<ReturnType<typeof setup>["page"]>>;

const storyIds = ({ docs }: Page) =>
  docs.flatMap((row) => ("_type" in row ? [] : [row.id]));
const rowOf = ({ docs }: Page, type: string) =>
  docs.find((row) => "_type" in row && row._type === type) as
    | { data: Doc[] }
    | undefined;

function showsWith(reply: () => Promise<Response>) {
  return {
    credential: "test-credential",
    origin: "https://cms.newsspend.com",
    returnUrl: "https://cms.newsspend.com/events/return",
    baseUrl: "https://shows.test",
    fetchImpl: reply,
  };
}

const event = (reference: string, startsInHours: number): Doc => ({
  reference,
  name: reference,
  starts_at: new Date(Date.now() + startsInHours * 3_600_000).toISOString(),
  ends_at: new Date(Date.now() + (startsInHours + 2) * 3_600_000).toISOString(),
  currency: "NGN",
  availability: "on_sale",
});

beforeEach(() => {
  resetHomeFeedCache();
  clearShowsCache();
});

describe("newsRouter.feed", () => {
  it("gives the carousel on the first page and keeps its stories out of the feed", async () => {
    const { page } = setup();
    const first = await page();

    expect(first.trending?.map(({ id }) => id)).toEqual([
      "n0",
      "n1",
      "n2",
      "n3",
      "n4",
      "n5",
      "n6",
    ]);
    expect(storyIds(first)).toEqual(
      Array.from({ length: 10 }, (_, i) => `n${i + 7}`)
    );
    expect((await page(first.nextCursor)).trending).toBeNull();
  });

  it("shows every story once, to the end", async () => {
    const { page } = setup();
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const next: Page = await page(cursor);
      seen.push(...storyIds(next));
      cursor = next.nextCursor;
      pages += 1;
    } while (cursor && pages < 10);

    expect(seen).toEqual(Array.from({ length: 33 }, (_, i) => `n${i + 7}`));
    expect(pages).toBe(4);
  });

  it("does not repeat a story when a new one is published mid-scroll", async () => {
    const { payload, page } = setup();
    const first = await page();
    await payload.create({
      collection: "news",
      data: story(-1, {
        createdAt: new Date().toISOString(),
        publishedAt: new Date().toISOString(),
      }) as never,
    });
    const second = await page(first.nextCursor);

    expect(storyIds(second)[0]).toBe("n17");
  });

  it("does not lose or repeat stories published at the same moment", async () => {
    const same = publishedAt(20);
    const { page } = setup({
      news: [
        ...manyStories(7),
        ...Array.from({ length: 25 }, (_, i) =>
          story(100 + i, { publishedAt: same })
        ),
      ],
    });
    const first = await page();
    const second = await page(first.nextCursor);
    const third = await page(second.nextCursor);
    const seen = [first, second, third].flatMap(storyIds);

    expect(seen).toHaveLength(25);
    expect(new Set(seen).size).toBe(25);
    expect(third.nextCursor).toBeNull();
  });

  it("offers People are also reading stories that are nowhere else on the page", async () => {
    const { page } = setup();
    const first = await page();
    const offered = rowOf(first, "relatedNews")?.data.map(({ id }) => id);

    expect(offered).toEqual(["n17", "n18", "n19", "n20", "n21", "n22"]);
  });

  it("offers other stories each time, none of them from further up", async () => {
    // The ranking puts the newest first, so by the second row most of it has
    // already gone by in the feed.
    const { page } = setup();
    const seen: string[] = [];
    const rows: string[][] = [];
    let cursor: string | null = null;
    for (let n = 0; n < 2; n += 1) {
      const next: Page = await page(cursor);
      seen.push(...(next.trending ?? []).map(({ id }) => id));
      seen.push(...storyIds(next));
      rows.push(
        (rowOf(next, "relatedNews")?.data ?? []).map(({ id }) => id as string)
      );
      cursor = next.nextCursor;
    }

    expect(rows[1]).toEqual(["n27", "n28", "n29", "n30", "n31", "n32"]);
    expect(rows.flat().filter((id, i, all) => all.indexOf(id) !== i)).toEqual(
      []
    );
    expect(rows[1]?.filter((id) => seen.includes(id))).toEqual([]);
  });

  it("goes back to earlier stories once there is nothing new to offer", async () => {
    const { page } = setup({ news: manyStories(27) });
    const first = await page();
    const second = await page(first.nextCursor);
    const offered = rowOf(second, "relatedNews")?.data.map(({ id }) => id);

    // Everything is in the carousel or on this page but n7 to n16, which the
    // first page showed. None of those had been offered.
    expect(offered).toEqual(["n7", "n8", "n9", "n10", "n11", "n12"]);
  });

  it("shows books without their task details, and only books", async () => {
    const { page } = setup({
      partners: [
        partner("b1", "homepage-trending-books", { type: "book" }),
        partner("x1", "homepage-trending-books"),
      ],
    });
    const books = rowOf(await page(), "books")?.data;

    expect(books?.map(({ id }) => id)).toEqual(["b1"]);
    expect(books?.[0]).toMatchObject({ condition: "Nice things" });
    expect(books?.[0]).not.toHaveProperty("points");
  });

  it("follows the switches in the CMS straight away, without a refresh", async () => {
    const partners = [
      partner("b1", "homepage-trending-books", { type: "book" }),
    ];
    const on = await setup({ partners }).page(null, false);
    const off = await setup({
      partners,
      settings: { homeFeed: { showBooks: false, showRelated: false } },
    }).page(null, false);

    expect(rowOf(on, "books")).toBeDefined();
    expect(rowOf(on, "relatedNews")).toBeDefined();
    expect(rowOf(off, "books")).toBeUndefined();
    expect(rowOf(off, "relatedNews")).toBeUndefined();
    // Trending has no switch.
    expect(off.trending).toHaveLength(7);
  });

  it("shows upcoming events by default and honors the admin switch", async () => {
    const shows = showsWith(() =>
      Promise.resolve(
        Response.json({
          data: {
            items: [event("later", 50), event("over", -9), event("soon", 5)],
            next_cursor: null,
          },
        })
      )
    );
    const on = await setup({ shows }).page();
    const off = await setup({
      shows,
      settings: { features: { events: false } },
    }).page();

    expect(rowOf(on, "events")?.data.map(({ id }) => id)).toEqual([
      "soon",
      "later",
    ]);
    expect(rowOf(off, "events")).toBeUndefined();
  });

  it("keeps the Events feature visible when Home has no local news", async () => {
    const page = await setup({ news: [] }).page();

    expect(rowOf(page, "events")?.data).toEqual([]);
  });

  it("shows live NewsAPI articles in Home alongside publisher feeds", async () => {
    const result = await setup({
      newsApiItems: [
        {
          id: "newsapi-1",
          source: "Daily News",
          title: "A live Nigeria headline",
          summary: "A live summary.",
          url: "https://daily.example.com/story",
          publishedAt: "2026-12-30T10:00:00.000Z",
          imageUrl: "https://images.example.com/story.jpg",
        },
      ],
    }).page();

    expect(rowOf(result, "publisherNews")?.data).toContainEqual(
      expect.objectContaining({
        id: "newsapi-1",
        source: "Daily News",
        title: "A live Nigeria headline",
        imageUrl: "https://images.example.com/story.jpg",
      })
    );
  });

  it("hides CMS stories older than 24 hours but keeps publisher API items", async () => {
    const staleAt = new Date(Date.now() - 25 * 3_600_000).toISOString();
    const stale = story(0, {
      id: "stale-cms",
      createdAt: staleAt,
      publishedAt: staleAt,
    });
    const staleApiItem = {
      id: "newsapi-older-item",
      source: "Daily News",
      title: "An older API headline",
      summary: "This remains in the live API source row.",
      url: "https://daily.example.com/older-story",
      publishedAt: staleAt,
      imageUrl: null,
    };
    const result = await setup({
      news: [...manyStories(8), stale],
      newsApiItems: [staleApiItem],
    }).page();

    expect(result.trending?.map(({ id }) => id)).toEqual([
      "n0",
      "n1",
      "n2",
      "n3",
      "n4",
      "n5",
      "n6",
    ]);
    expect(storyIds(result)).toEqual(["n7"]);
    expect(storyIds(result)).not.toContain("stale-cms");
    expect(rowOf(result, "publisherNews")?.data).toContainEqual(
      expect.objectContaining({ id: "newsapi-older-item" })
    );
  });

  it("still loads when events cannot be reached or are too slow", async () => {
    const settings = { features: { events: true } };
    const failing = showsWith(() => Promise.reject(new Error("down")));
    const silent = showsWith(() => new Promise<Response>(() => undefined));

    for (const shows of [failing, silent]) {
      clearShowsCache();
      const first = await setup({ shows, settings }).page();
      expect(storyIds(first)).toHaveLength(10);
      expect(rowOf(first, "events")).toBeUndefined();
    }
  });

  it("still loads when the settings and partner content cannot be read", async () => {
    const { payload, page } = setup();
    const { find } = payload;
    payload.findGlobal = () => Promise.reject(new Error("db down"));
    payload.find = ((args: { collection: string }) =>
      args.collection === "partner-content"
        ? Promise.reject(new Error("db down"))
        : find(args as never)) as never;

    expect(storyIds(await page())).toHaveLength(10);
  });

  it("refuses a cursor it did not write", async () => {
    const { page } = setup();
    for (const cursor of ["nonsense", "e30"]) {
      const error = await expectError(page(cursor));
      expect(error.code).toBe("BAD_REQUEST");
    }
  });

  it("takes the null the app's saved copy gives for the first page", async () => {
    expect((await setup().page(null)).trending).toHaveLength(7);
  });

  it("says when there are no stories at all", async () => {
    const empty = await setup({ news: [] }).page();

    expect(storyIds(empty)).toEqual([]);
    expect(rowOf(empty, "events")?.data).toEqual([]);
    expect(empty.nextCursor).toBeNull();
  });
});

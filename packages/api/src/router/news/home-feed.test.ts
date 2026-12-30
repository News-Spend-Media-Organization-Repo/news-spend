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
  it("hides all CMS articles and recommendations from Home", async () => {
    const { page } = setup({ news: manyStories(40) });
    const first = await page();

    expect(first.trending).toEqual([]);
    expect(storyIds(first)).toEqual([]);
    expect(rowOf(first, "relatedNews")).toBeUndefined();
    expect(first.nextCursor).toBeNull();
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
    expect(rowOf(on, "relatedNews")).toBeUndefined();
    expect(rowOf(off, "books")).toBeUndefined();
    expect(rowOf(off, "relatedNews")).toBeUndefined();
    // CMS stories are no longer part of Home's Trending carousel.
    expect(off.trending).toEqual([]);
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

  it("keeps API headlines while excluding fresh CMS articles", async () => {
    const oldApiDate = new Date(Date.now() - 48 * 3_600_000).toISOString();
    const apiItem = {
      id: "newsapi-owned-1",
      source: "Daily News",
      title: "An API headline",
      summary: "This stays in the live API source row.",
      url: "https://daily.example.com/api-story",
      publishedAt: oldApiDate,
      imageUrl: null,
    };
    const result = await setup({
      news: manyStories(20),
      newsApiItems: [apiItem],
    }).page();

    expect(result.trending).toEqual([]);
    expect(storyIds(result)).toEqual([]);
    expect(rowOf(result, "publisherNews")?.data).toContainEqual(
      expect.objectContaining({ id: "newsapi-owned-1" })
    );
    expect(result.nextCursor).toBeNull();
  });

  it("still loads when events cannot be reached or are too slow", async () => {
    const settings = { features: { events: true } };
    const failing = showsWith(() => Promise.reject(new Error("down")));
    const silent = showsWith(() => new Promise<Response>(() => undefined));

    for (const shows of [failing, silent]) {
      clearShowsCache();
      const first = await setup({ shows, settings }).page();
      expect(storyIds(first)).toEqual([]);
      expect(rowOf(first, "events")?.data).toEqual([]);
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

    expect(storyIds(await page())).toEqual([]);
  });

  it("refuses a cursor it did not write", async () => {
    const { page } = setup();
    for (const cursor of ["nonsense", "e30"]) {
      const error = await expectError(page(cursor));
      expect(error.code).toBe("BAD_REQUEST");
    }
  });

  it("takes the null the app's saved copy gives for the first page", async () => {
    expect((await setup().page(null)).trending).toEqual([]);
  });

  it("says when there are no stories at all", async () => {
    const empty = await setup({ news: [] }).page();

    expect(storyIds(empty)).toEqual([]);
    expect(rowOf(empty, "events")?.data).toEqual([]);
    expect(empty.nextCursor).toBeNull();
  });
});

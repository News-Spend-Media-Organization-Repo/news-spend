import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  setSystemTime,
  spyOn,
} from "bun:test";
import { call } from "@orpc/server";
import * as Sentry from "@sentry/node";

import { clearShowsCache } from "../../lib/shows/cache";
import type { ShowsConfig } from "../../lib/shows/config";
import type {
  ShowsEvent,
  ShowsInventory,
  ShowsSession,
} from "../../lib/shows/types";
import {
  createFakePayload,
  createTestClient,
  expectError,
  mockContext,
} from "../../test-utils";
import { eventsRouter } from "./index";

type Reply = {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
};

/**
 * Bun's `fetch` carries a `preconnect` member, so a bare function is not
 * assignable to `typeof fetch`; this keeps the mocks honest without a cast.
 */
function asFetch(
  handler: (input: unknown, init?: RequestInit) => Promise<Response>
): typeof fetch {
  return Object.assign(handler, { preconnect: () => undefined });
}

function fakeShows(replies: Reply[]) {
  const calls: string[] = [];

  const fetchImpl = asFetch((input) => {
    calls.push(String(input));
    const reply = replies[Math.min(calls.length - 1, replies.length - 1)] ?? {};

    return Promise.resolve(
      Response.json(reply.body ?? {}, {
        status: reply.status ?? 200,
        headers: reply.headers,
      })
    );
  });

  return { calls, fetchImpl };
}

/** A context whose Shows client is a fake network, not the real one. */
function setup(replies: Reply[]) {
  const payload = createFakePayload();
  const { calls, fetchImpl } = fakeShows(replies);
  const shows: ShowsConfig = {
    credential: "test-credential",
    origin: "https://cms.newsspend.com",
    returnUrl: "https://cms.newsspend.com/events/return",
    baseUrl: "https://shows.test",
    fetchImpl,
  };

  return { calls, payload, ctx: mockContext({ payload, shows }) };
}

function event(overrides: Partial<ShowsEvent> = {}): ShowsEvent {
  return {
    reference: "evt-1",
    name: "Lagos Live",
    description: "A show",
    location: { venue: "Eko Centre", city: "Lagos" },
    category: "music",
    image_url: "https://img.test/1.jpg",
    image_urls: [],
    starts_at: "2026-12-01T19:00:00.000Z",
    ends_at: "2026-12-01T22:00:00.000Z",
    currency: "NGN",
    price_from: { currency: "NGN", scale: 2, minor: "500000" },
    availability: "on_sale",
    status: "Active",
    ...overrides,
  };
}

function session(overrides: Partial<ShowsSession> = {}): ShowsSession {
  return {
    reference: "sess-1",
    revision: 1,
    starts_at: "2026-12-01T19:00:00.000Z",
    ends_at: "2026-12-01T22:00:00.000Z",
    timezone: "Africa/Lagos",
    sales_open: true,
    ...overrides,
  };
}

function inventory(overrides: Partial<ShowsInventory> = {}): ShowsInventory {
  return {
    event: "evt-1",
    session: "sess-1",
    session_revision: 1,
    checked_at: "2026-11-17T10:00:00.000Z",
    items: [
      {
        reference: "tier-1",
        kind: "ticket",
        name: "Regular",
        price: { currency: "NGN", scale: 2, minor: "500000" },
        available_quantity: 12,
      },
    ],
    ...overrides,
  };
}

/** Captured verbatim from the sandbox; keeps the wire shape honest. */
const CAPTURED_LIST = `{"data":{"items":[{"reference":"sandbox-shared-free","name":"Community arts afternoon","category":"Other","status":"Active","starts_at":"2026-11-25T17:00:00Z","ends_at":"2026-11-25T19:00:00Z","sales_end_at":"2026-11-25T19:00:00Z","updated_at":"2026-11-22T14:00:05Z","duration":"120 Mins","event_type":"venue","description":"Community arts afternoon. Sample event for sandbox bookings.","description_truncated":false,"organiser_name":"Community Arts Studio","image_urls":[],"availability":"on_sale","price_from":{"currency":"NGN","scale":2,"minor":"0"},"display_price_from":null,"paid_price_from":null,"display_paid_price_from":null,"currency":"NGN","location":{"venue":"Lagos event centre","address":"","city":"Lagos","state":"Lagos","country":"Nigeria"},"page_url":"https://sandbox.shows.ng/event/sandbox-shared-free","image_url":"https://sandbox.shows.ng/images/brand/shows_512x512.png"},{"reference":"sandbox-shared-sold-out","name":"Sold-out comedy evening","category":"Other","status":"Active","starts_at":"2026-11-29T17:00:00Z","ends_at":"2026-11-29T19:00:00Z","sales_end_at":"2026-11-29T19:00:00Z","updated_at":"2026-11-22T19:00:00Z","duration":"120 Mins","event_type":"venue","description":"Sold-out comedy evening. Sample event for sandbox bookings.","description_truncated":false,"organiser_name":"Lagos Music Collective","image_urls":[],"availability":"sold_out","price_from":null,"display_price_from":null,"paid_price_from":null,"display_paid_price_from":null,"currency":"NGN","location":{"venue":"Lagos event centre","address":"","city":"Lagos","state":"Lagos","country":"Nigeria"},"page_url":"https://sandbox.shows.ng/event/sandbox-shared-sold-out","image_url":"https://sandbox.shows.ng/images/brand/shows_512x512.png"},{"reference":"sandbox-shared-multi-day","name":"Three-day food festival","category":"Other","status":"Active","starts_at":"2026-12-02T17:00:00Z","ends_at":"2026-12-04T19:00:00Z","sales_end_at":"2026-12-04T19:00:00Z","updated_at":"2026-11-22T14:00:05Z","duration":"3000 Mins","event_type":"venue","description":"Three-day food festival. Sample event for sandbox bookings.","description_truncated":false,"organiser_name":"Community Arts Studio","image_urls":[],"availability":"on_sale","price_from":{"currency":"NGN","scale":2,"minor":"500000"},"display_price_from":null,"paid_price_from":{"currency":"NGN","scale":2,"minor":"500000"},"display_paid_price_from":null,"currency":"NGN","location":{"venue":"Lagos event centre","address":"","city":"Lagos","state":"Lagos","country":"Nigeria"},"page_url":"https://sandbox.shows.ng/event/sandbox-shared-multi-day","image_url":"https://sandbox.shows.ng/images/brand/shows_512x512.png"}],"next_cursor":null,"checked_at":"2026-11-23T08:27:25Z"}}`;

const CAPTURED_INVENTORY = `{"data":{"event":"sandbox-shared-free","session":"occ_c6c9bc46a332a849b761efeb8d11941c","session_revision":1,"checked_at":"2026-11-23T08:31:11Z","next_cursor":null,"items":[{"reference":"ticket:4","kind":"ticket","name":"Free admission","description":"","price":{"currency":"NGN","scale":2,"minor":"0"},"available_quantity":100000,"purchase_limit":10,"seating":null,"fulfilment_method":null,"collection_instructions":null},{"reference":"addon:4","kind":"addon","name":"Collection uniform","description":"Collection add-on.","price":{"currency":"NGN","scale":2,"minor":"5000"},"available_quantity":100000,"purchase_limit":10,"seating":null,"fulfilment_method":"collection","collection_instructions":"Collect at the sandbox venue. Bring your booking reference."}]}}`;

beforeEach(() => {
  clearShowsCache();
});

afterEach(() => {
  setSystemTime();
  clearShowsCache();
});

describe("eventsRouter.list", () => {
  it("maps an event for the app", async () => {
    const { ctx } = setup([
      { body: { data: { items: [event()], next_cursor: "next-page" } } },
    ]);

    const result = await call(eventsRouter.list, {}, { context: ctx });

    expect(result).toEqual({
      data: [
        {
          id: "evt-1",
          title: "Lagos Live",
          description: "A show",
          venue: "Eko Centre",
          city: "Lagos",
          category: "music",
          imageUrl: "https://img.test/1.jpg",
          startsAt: "2026-12-01T19:00:00.000Z",
          endsAt: "2026-12-01T22:00:00.000Z",
          currency: "NGN",
          fromPriceMinor: 500_000,
          free: false,
          onSale: true,
          pointsFrom: 150,
        },
      ],
      nextCursor: "next-page",
    });
  });

  it("accepts a null cursor from the app's restored query cache", async () => {
    const { ctx } = setup([
      { body: { data: { items: [], next_cursor: null } } },
    ]);

    const result = await call(
      eventsRouter.list,
      { cursor: null, limit: null },
      { context: ctx }
    );

    expect(result).toEqual({ data: [], nextCursor: null });
  });

  it("estimates points from the from-price, and none when free or unpriced", async () => {
    const { ctx } = setup([
      {
        body: {
          data: {
            items: [
              event({
                reference: "priced",
                price_from: { currency: "NGN", scale: 2, minor: "850000" },
              }),
              event({
                reference: "free",
                price_from: { currency: "NGN", scale: 2, minor: "0" },
              }),
              event({ reference: "unpriced", price_from: null }),
            ],
          },
        },
      },
    ]);

    const result = await call(eventsRouter.list, {}, { context: ctx });

    expect(result.data.map((item) => item.pointsFrom)).toEqual([250, 0, 0]);
  });

  it("does not ask Shows for a display currency, which sandbox rejects", async () => {
    const { ctx, calls } = setup([{ body: { data: { items: [] } } }]);

    await call(eventsRouter.list, { q: "live" }, { context: ctx });

    expect(calls[0]).toContain("q=live");
    expect(calls[0]).not.toContain("display_currency");
  });

  it("forwards a limit of 100 to Shows", async () => {
    const { ctx, calls } = setup([{ body: { data: { items: [] } } }]);

    await call(eventsRouter.list, { limit: 100 }, { context: ctx });

    expect(calls[0]).toContain("limit=100");
  });

  it("rejects a limit above 100", async () => {
    const { ctx } = setup([{ body: { data: { items: [] } } }]);

    const error = await expectError(
      call(eventsRouter.list, { limit: 101 }, { context: ctx })
    );

    expect(error.code).toBe("BAD_REQUEST");
  });

  it("warns once per load when Shows fills the largest list it allows", async () => {
    const warn = spyOn(Sentry, "captureMessage").mockReturnValue("event-id");
    const items = Array.from({ length: 100 }, (_, index) =>
      event({ reference: `evt-${index}` })
    );
    const { ctx } = setup([{ body: { data: { items } } }]);

    await call(eventsRouter.list, { limit: 100 }, { context: ctx });
    await call(eventsRouter.list, { limit: 100 }, { context: ctx });

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[1]).toBe("warning");
    warn.mockRestore();
  });

  it("does not warn when a list may still be complete", async () => {
    const warn = spyOn(Sentry, "captureMessage").mockReturnValue("event-id");
    const items = Array.from({ length: 99 }, (_, index) =>
      event({ reference: `evt-${index}` })
    );
    const { ctx } = setup([
      { body: { data: { items } } },
      { body: { data: { items: items.slice(0, 20) } } },
    ]);

    await call(eventsRouter.list, { limit: 100 }, { context: ctx });
    // An older app asks for twenty and always fills its list.
    await call(eventsRouter.list, {}, { context: ctx });

    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("asks Shows for twenty events when no limit is given", async () => {
    const { ctx, calls } = setup([{ body: { data: { items: [] } } }]);

    await call(eventsRouter.list, {}, { context: ctx });

    expect(calls[0]).toContain("limit=20");
  });

  it("serves a list from cache within five minutes and refetches after", async () => {
    setSystemTime(new Date("2026-11-17T10:00:00.000Z"));
    const { ctx, calls } = setup([{ body: { data: { items: [event()] } } }]);

    await call(eventsRouter.list, { q: "live" }, { context: ctx });
    setSystemTime(new Date("2026-11-17T10:04:59.000Z"));
    await call(eventsRouter.list, { q: "live" }, { context: ctx });
    expect(calls).toHaveLength(1);

    setSystemTime(new Date("2026-11-17T10:05:00.001Z"));
    await call(eventsRouter.list, { q: "live" }, { context: ctx });
    expect(calls).toHaveLength(2);
  });

  it("keys the cache by the whole query, not just the event id", async () => {
    const { ctx, calls } = setup([{ body: { data: { items: [event()] } } }]);

    await call(eventsRouter.list, { q: "live" }, { context: ctx });
    await call(eventsRouter.list, { q: "jazz" }, { context: ctx });

    expect(calls).toHaveLength(2);
  });

  it("drops events that report another currency", async () => {
    const { ctx } = setup([
      {
        body: {
          data: {
            items: [
              event({ reference: "naira" }),
              event({ reference: "dollars", currency: "USD" }),
              event({ reference: "unstated", currency: null }),
            ],
          },
        },
      },
    ]);

    const result = await call(eventsRouter.list, {}, { context: ctx });

    expect(result.data.map((item) => item.id)).toEqual(["naira", "unstated"]);
  });

  it("parses the captured sandbox list payload", async () => {
    const { ctx } = setup([{ body: JSON.parse(CAPTURED_LIST) }]);

    const result = await call(eventsRouter.list, {}, { context: ctx });

    expect(
      result.data.map((item) => ({
        id: item.id,
        title: item.title,
        venue: item.venue,
        city: item.city,
        imageUrl: item.imageUrl,
        startsAt: item.startsAt,
        endsAt: item.endsAt,
        fromPriceMinor: item.fromPriceMinor,
        free: item.free,
        onSale: item.onSale,
        nextCursor: result.nextCursor,
      }))
    ).toEqual([
      {
        id: "sandbox-shared-free",
        title: "Community arts afternoon",
        venue: "Lagos event centre",
        city: "Lagos",
        imageUrl: "https://sandbox.shows.ng/images/brand/shows_512x512.png",
        startsAt: "2026-11-25T17:00:00Z",
        endsAt: "2026-11-25T19:00:00Z",
        fromPriceMinor: 0,
        free: true,
        onSale: true,
        nextCursor: null,
      },
      {
        id: "sandbox-shared-sold-out",
        title: "Sold-out comedy evening",
        venue: "Lagos event centre",
        city: "Lagos",
        imageUrl: "https://sandbox.shows.ng/images/brand/shows_512x512.png",
        startsAt: "2026-11-29T17:00:00Z",
        endsAt: "2026-11-29T19:00:00Z",
        fromPriceMinor: null,
        free: false,
        onSale: false,
        nextCursor: null,
      },
      {
        id: "sandbox-shared-multi-day",
        title: "Three-day food festival",
        venue: "Lagos event centre",
        city: "Lagos",
        imageUrl: "https://sandbox.shows.ng/images/brand/shows_512x512.png",
        startsAt: "2026-12-02T17:00:00Z",
        endsAt: "2026-12-04T19:00:00Z",
        fromPriceMinor: 500_000,
        free: false,
        onSale: true,
        nextCursor: null,
      },
    ]);
  });
});

describe("eventsRouter.get", () => {
  it("returns the event's sessions", async () => {
    const { ctx } = setup([
      { body: { data: event() } },
      { body: { data: { event: "evt-1", items: [session()] } } },
    ]);

    const result = await call(
      eventsRouter.get,
      { id: "evt-1" },
      { context: ctx }
    );

    expect(result.sessions).toEqual([
      {
        id: "sess-1",
        eventId: "evt-1",
        startsAt: "2026-12-01T19:00:00.000Z",
        endsAt: "2026-12-01T22:00:00.000Z",
        currency: "NGN",
        fromPriceMinor: null,
        revision: "1",
        timezone: "Africa/Lagos",
        salesOpen: true,
      },
    ]);
  });

  it("maps one event through a test client", async () => {
    const { ctx } = setup([
      { body: { data: event() } },
      { body: { data: { event: "evt-1", items: [] } } },
    ]);

    const client = createTestClient(eventsRouter, ctx);
    const result = await client.get({ id: "evt-1" });

    expect(result.id).toBe("evt-1");
    expect(result.currency).toBe("NGN");
    expect(result.sessions).toEqual([]);
  });

  it("hides an event priced in another currency", async () => {
    const { ctx } = setup([
      { body: { data: event({ currency: "USD" }) } },
      { body: { data: { event: "evt-1", items: [] } } },
    ]);

    const error = await expectError(
      call(eventsRouter.get, { id: "evt-1" }, { context: ctx })
    );

    expect(error.code).toBe("NOT_FOUND");
  });
});

describe("eventsRouter.inventory", () => {
  it("maps tiers and refreshes after fifteen seconds", async () => {
    setSystemTime(new Date("2026-11-17T10:00:00.000Z"));
    const { ctx, calls } = setup([
      { body: { data: inventory() } },
      {
        body: {
          data: inventory({
            items: [
              {
                reference: "tier-1",
                kind: "ticket",
                name: "Regular",
                price: { currency: "NGN", scale: 2, minor: "500000" },
                available_quantity: 4,
              },
            ],
          }),
        },
      },
    ]);

    const first = await call(
      eventsRouter.inventory,
      { eventId: "evt-1", sessionId: "sess-1" },
      { context: ctx }
    );
    expect(first.tiers[0]?.priceMinor).toBe(500_000);

    setSystemTime(new Date("2026-11-17T10:00:14.000Z"));
    await call(
      eventsRouter.inventory,
      { eventId: "evt-1", sessionId: "sess-1" },
      { context: ctx }
    );
    expect(calls).toHaveLength(1);

    setSystemTime(new Date("2026-11-17T10:00:15.001Z"));
    const refreshed = await call(
      eventsRouter.inventory,
      { eventId: "evt-1", sessionId: "sess-1" },
      { context: ctx }
    );
    expect(calls).toHaveLength(2);
    expect(refreshed.available).toBe(4);
  });

  it("keeps separate entries for different sessions", async () => {
    const { ctx, calls } = setup([{ body: { data: inventory() } }]);

    await call(
      eventsRouter.inventory,
      { eventId: "evt-1", sessionId: "sess-1" },
      { context: ctx }
    );
    await call(
      eventsRouter.inventory,
      { eventId: "evt-1", sessionId: "sess-2" },
      { context: ctx }
    );

    expect(calls).toHaveLength(2);
  });

  it("forwards the session and its revision to Shows", async () => {
    const { ctx, calls } = setup([{ body: { data: inventory() } }]);

    await call(
      eventsRouter.inventory,
      { eventId: "evt-1", sessionId: "sess-1", revision: "1" },
      { context: ctx }
    );

    expect(calls[0]).toContain("session=sess-1");
    expect(calls[0]).toContain("session_revision=1");
  });

  it("maps the captured sandbox inventory payload", async () => {
    const { ctx } = setup([{ body: JSON.parse(CAPTURED_INVENTORY) }]);

    const result = await call(
      eventsRouter.inventory,
      {
        eventId: "sandbox-shared-free",
        sessionId: "occ_c6c9bc46a332a849b761efeb8d11941c",
        revision: "1",
      },
      { context: ctx }
    );

    expect(result).toEqual({
      eventId: "sandbox-shared-free",
      sessionId: "occ_c6c9bc46a332a849b761efeb8d11941c",
      currency: "NGN",
      updatedAt: "2026-11-23T08:31:11Z",
      available: 100_000,
      soldOut: false,
      // Add-ons are inventory too, but only ticket references are buyable.
      tiers: [
        {
          id: "ticket:4",
          name: "Free admission",
          priceMinor: 0,
          available: 100_000,
          soldOut: false,
        },
      ],
    });
  });
});

describe("Shows error mapping", () => {
  it("maps 404 to NOT_FOUND", async () => {
    const { ctx } = setup([
      { status: 404, body: { error: { code: "not_found" } } },
    ]);

    const error = await expectError(
      call(eventsRouter.get, { id: "missing" }, { context: ctx })
    );

    expect(error.code).toBe("NOT_FOUND");
  });

  it("maps 422 to BAD_REQUEST", async () => {
    const { ctx } = setup([
      { status: 422, body: { error: { code: "invalid_input" } } },
    ]);

    const error = await expectError(
      call(eventsRouter.list, { q: "live" }, { context: ctx })
    );

    expect(error.code).toBe("BAD_REQUEST");
  });

  it("maps 429 to TOO_MANY_REQUESTS", async () => {
    const { ctx } = setup([
      {
        status: 429,
        body: { error: { code: "rate_limited" } },
        headers: { "retry-after": "0" },
      },
    ]);

    const error = await expectError(
      call(eventsRouter.list, { q: "live" }, { context: ctx })
    );

    expect(error.code).toBe("TOO_MANY_REQUESTS");
  });

  it("never forwards a Shows message or the credential", async () => {
    const { ctx } = setup([
      {
        status: 401,
        body: {
          error: {
            code: "unauthorized",
            message: "invalid token test-credential",
          },
        },
      },
    ]);

    const error = await expectError(
      call(eventsRouter.list, {}, { context: ctx })
    );

    expect(error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(error.message).not.toContain("test-credential");
    expect(error.message).not.toContain("invalid token");
  });
});

describe("missing credential", () => {
  it("returns a defined SERVICE_UNAVAILABLE instead of throwing", async () => {
    const ctx = mockContext({
      payload: createFakePayload(),
      shows: null,
    });

    const error = await expectError(
      call(eventsRouter.list, {}, { context: ctx })
    );

    expect(error.code).toBe("SERVICE_UNAVAILABLE");
  });
});

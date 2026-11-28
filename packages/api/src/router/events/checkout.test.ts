import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  setSystemTime,
} from "bun:test";
import { call } from "@orpc/server";

import type { ShowsConfig } from "../../lib/shows/config";
import type {
  ShowsCheckout,
  ShowsEvent,
  ShowsInventory,
  ShowsSession,
} from "../../lib/shows/types";
import {
  createFakePayload,
  type Doc,
  expectError,
  type FakePayload,
  mockContext,
} from "../../test-utils";
import { eventsRouter } from "./index";

type Reply = {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
  throws?: unknown;
};

type Recorded = {
  url: string;
  method: string;
  key: string | null;
  body: string | null;
};

type Routes = {
  inventory?: Reply | Reply[];
  events?: Reply | Reply[];
  sessions?: Reply | Reply[];
  checkouts?: Reply | Reply[];
  purchases?: Reply | Reply[];
  orders?: Reply | Reply[];
};

/** Bun's fetch carries `preconnect`, so a bare function is not `typeof fetch`. */
function asFetch(
  handler: (input: unknown, init?: RequestInit) => Promise<Response>
): typeof fetch {
  return Object.assign(handler, { preconnect: () => undefined });
}

const BUYER = {
  id: "user-1",
  name: "Ada Obi",
  email: "ada@test.dev",
  phone: "+2348012345678",
  isAnonymous: false,
};

const CHECKOUT: ShowsCheckout = {
  reference: "ref-1",
  checkoutUrl: "https://pay.test/ref-1",
  expiresAt: "2026-11-17T10:15:00.000Z",
};

/** Deliberately not the live defaults: the body and output must follow config. */
const ORIGIN = "https://cms.staging.test";
const RETURN_URL = `${ORIGIN}/events/return`;
const CHECKOUT_OUTPUT = { ...CHECKOUT, returnUrl: RETURN_URL };

const CHECKOUT_RESPONSE = {
  data: {
    purchase: CHECKOUT.reference,
    environment: "sandbox",
    checkout_url: CHECKOUT.checkoutUrl,
    expires_at: CHECKOUT.expiresAt,
  },
};

const INPUT = {
  eventId: "evt-1",
  sessionId: "sess-1",
  sessionRevision: "1",
  tickets: [{ type: "tier-1", quantity: 2 }],
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type SetupOptions = {
  routes?: Routes;
  orders?: Doc[];
  user?: Record<string, unknown> | null;
  shows?: ShowsConfig | null;
  onFetch?: (call: Recorded, payload: FakePayload) => void;
};

function listed(value?: Reply | Reply[]): Reply[] {
  if (value === undefined) {
    return [{}];
  }
  return Array.isArray(value) ? value : [value];
}

function setup({
  routes = {},
  orders = [],
  user = BUYER,
  shows,
  onFetch,
}: SetupOptions = {}) {
  const payload = createFakePayload({
    collections: { "ticket-orders": orders },
  });
  const calls: Recorded[] = [];
  const queues = {
    inventory: listed(routes.inventory ?? { body: { data: inventory() } }),
    events: listed(routes.events ?? { body: { data: event() } }),
    sessions: listed(
      routes.sessions ?? {
        body: { data: { event: "evt-1", items: [session()] } },
      }
    ),
    checkouts: listed(routes.checkouts),
    purchases: listed(routes.purchases),
    orders: listed(routes.orders ?? { body: { data: orderDetail() } }),
  };
  const cursors: Record<keyof typeof queues, number> = {
    inventory: 0,
    events: 0,
    sessions: 0,
    checkouts: 0,
    purchases: 0,
    orders: 0,
  };

  const fetchImpl = asFetch((input, init) => {
    const url = String(input);
    const callRecord: Recorded = {
      url,
      method: (init?.method ?? "GET").toUpperCase(),
      key: new Headers(init?.headers).get("idempotency-key"),
      body: typeof init?.body === "string" ? init.body : null,
    };
    calls.push(callRecord);
    onFetch?.(callRecord, payload);

    let bucket: keyof typeof queues = "events";
    if (url.includes("/inventory")) {
      bucket = "inventory";
    } else if (url.endsWith("/sessions")) {
      bucket = "sessions";
    } else if (url.includes("/checkouts")) {
      bucket = "checkouts";
    } else if (url.includes("/orders/")) {
      bucket = "orders";
    } else if (url.includes("/purchases/")) {
      bucket = "purchases";
    }

    const replies = queues[bucket];
    const reply = replies[Math.min(cursors[bucket], replies.length - 1)] ?? {};
    cursors[bucket] += 1;

    if (reply.throws !== undefined) {
      throw reply.throws;
    }

    return Promise.resolve(
      Response.json(reply.body ?? {}, {
        status: reply.status ?? 200,
        headers: reply.headers,
      })
    );
  });

  const ctx = mockContext({
    payload,
    shows:
      shows === undefined
        ? {
            credential: "test-credential",
            origin: ORIGIN,
            returnUrl: RETURN_URL,
            baseUrl: "https://shows.test",
            fetchImpl,
          }
        : shows,
    user: user as never,
  });

  return { calls, ctx, payload };
}

function event(overrides: Partial<ShowsEvent> = {}): ShowsEvent {
  return {
    reference: "evt-1",
    name: "Lagos Live",
    description: "A show",
    location: { venue: "Eko Centre", city: "Lagos" },
    category: "music",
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
        available_quantity: 10,
      },
      {
        reference: "tier-2",
        kind: "ticket",
        name: "VIP",
        price: { currency: "NGN", scale: 2, minor: "1000000" },
        available_quantity: 4,
      },
    ],
    ...overrides,
  };
}

function order(overrides: Doc = {}): Doc {
  return {
    id: "order-1",
    user: "user-1",
    clientRef: "client-1",
    idempotencyKey: "key-1",
    reference: "ref-1",
    state: "paid",
    eventId: "evt-1",
    sessionId: "sess-1",
    sessionRevision: "1",
    items: [{ type: "tier-1", quantity: 2, unitPriceMinor: 500_000 }],
    amountMinor: 1_000_000,
    currency: "NGN",
    refundedMinor: 0,
    pointsAwarded: 0,
    lastSyncedAt: "2026-11-17T09:00:00.000Z",
    createdAt: "2026-11-17T09:00:00.000Z",
    ...overrides,
  };
}

/** The purchase wire shape: state plus the committed order reference. */
function purchase(overrides: Record<string, unknown> = {}) {
  return {
    reference: "ref-1",
    state: "confirmed",
    order_reference: "ord-1",
    ...overrides,
  };
}

/** `GET /products/ticketing/orders/{order}` — `PartnerOrder`. */
function orderDetail(overrides: Record<string, unknown> = {}) {
  return {
    reference: "ord-1",
    purchase: "ref-1",
    submitted_at: "2026-11-17T09:00:00Z",
    payment_state: "confirmed",
    fulfilment_state: "pending",
    refund_state: null,
    currency: "NGN",
    scale: 2,
    total_minor: "1000000",
    refunded_minor: "0",
    ...overrides,
  };
}

const NOW = new Date("2026-11-17T10:00:00.000Z");

beforeEach(() => {
  setSystemTime(NOW);
});

afterEach(() => {
  setSystemTime();
});

describe("eventsRouter.checkout", () => {
  it("writes the order row before calling Shows", async () => {
    const atPost: Array<{
      state: unknown;
      reference: unknown;
      rows: number;
    }> = [];

    const { calls, ctx, payload } = setup({
      routes: { checkouts: { body: CHECKOUT_RESPONSE } },
      onFetch: (call, fake) => {
        if (call.method !== "POST") {
          return;
        }
        const rows = fake.docs("ticket-orders");
        const row = rows[0];
        atPost.push({
          rows: rows.length,
          state: row?.state,
          reference: row?.reference,
        });
      },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(result).toEqual(CHECKOUT_OUTPUT);
    expect(atPost).toEqual([
      { rows: 1, state: "pending", reference: undefined },
    ]);

    const [row] = payload.docs("ticket-orders");
    expect(row).toMatchObject({
      user: "user-1",
      eventId: "evt-1",
      eventName: "Lagos Live",
      sessionId: "sess-1",
      sessionRevision: "1",
      sessionAt: "2026-12-01T19:00:00.000Z",
      state: "pending",
      currency: "NGN",
      amountMinor: 1_000_000,
      reference: "ref-1",
      checkoutUrl: "https://pay.test/ref-1",
      checkoutExpiresAt: "2026-11-17T10:15:00.000Z",
      buyer: {
        name: "Ada Obi",
        email: "ada@test.dev",
        phone: "+2348012345678",
      },
      items: [{ type: "tier-1", quantity: 2, unitPriceMinor: 500_000 }],
    });
    expect(row?.clientRef).toMatch(UUID);

    const post = calls.find((entry) => entry.method === "POST");
    expect(post?.url).toBe("https://shows.test/products/ticketing/checkouts");
    expect(post?.key).toBe(row?.idempotencyKey);
    expect(post?.body).toBe(
      JSON.stringify({
        origin: ORIGIN,
        return_url: RETURN_URL,
        customer: {
          reference: "user-1",
          first_name: "Ada",
          last_name: "Obi",
          email: "ada@test.dev",
          phone: "+2348012345678",
        },
        items: [
          {
            event: "evt-1",
            inventory: "tier-1",
            kind: "ticket",
            quantity: 2,
            seats: [],
            session: "sess-1",
            session_revision: 1,
          },
        ],
      })
    );

    const orderOps = payload.calls
      .filter((entry) => entry.collection === "ticket-orders")
      .map((entry) => entry.op);
    expect(orderOps).toEqual(["find", "find", "create", "update"]);
  });

  it("passes the session and its revision to the inventory read", async () => {
    const { calls, ctx } = setup({
      routes: { checkouts: { body: CHECKOUT_RESPONSE } },
    });

    await call(eventsRouter.checkout, INPUT, { context: ctx });

    const inventoryCall = calls.find((entry) =>
      entry.url.includes("/inventory")
    );
    expect(inventoryCall?.url).toContain("session=sess-1");
    expect(inventoryCall?.url).toContain("session_revision=1");
  });

  it("retries product_outcome_unknown once with the same key and body", async () => {
    const { calls, ctx, payload } = setup({
      routes: {
        checkouts: [
          {
            status: 500,
            body: {
              error: { code: "product_outcome_unknown", message: "unknown" },
            },
          },
          { body: CHECKOUT_RESPONSE },
        ],
      },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(result.reference).toBe("ref-1");
    const posts = calls.filter((entry) => entry.method === "POST");
    expect(posts).toHaveLength(2);
    expect(posts[0]?.key).toBe(posts[1]?.key);
    expect(posts[0]?.body).toBe(posts[1]?.body);
    expect(payload.docs("ticket-orders")).toHaveLength(1);
  });

  it("reuses a stored checkout inside fifteen minutes without calling Shows", async () => {
    const { calls, ctx, payload } = setup({
      routes: { checkouts: { body: CHECKOUT_RESPONSE } },
    });

    const first = await call(eventsRouter.checkout, INPUT, { context: ctx });
    setSystemTime(new Date(NOW.getTime() + 5 * 60 * 1000));
    const second = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(second).toEqual(first);
    expect(payload.docs("ticket-orders")).toHaveLength(1);
    expect(calls.filter((entry) => entry.method === "POST")).toHaveLength(1);
  });

  it("returns a stored checkout without calling Shows when Shows is down", async () => {
    const down = new DOMException("could not reach Shows", "TimeoutError");
    const { calls, ctx } = setup({
      orders: [
        order({
          state: "pending",
          reference: "ref-9",
          checkoutUrl: "https://pay.test/ref-9",
          checkoutExpiresAt: "2026-11-17T10:15:00.000Z",
          createdAt: "2026-11-17T09:55:00.000Z",
        }),
      ],
      routes: {
        inventory: { throws: down },
        events: { throws: down },
        sessions: { throws: down },
        checkouts: { throws: down },
      },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(result).toEqual({
      reference: "ref-9",
      checkoutUrl: "https://pay.test/ref-9",
      expiresAt: "2026-11-17T10:15:00.000Z",
      returnUrl: RETURN_URL,
    });
    expect(calls).toHaveLength(0);
  });

  it("mints a new checkout when the row is past the hold even if the link has not expired", async () => {
    const { calls, ctx, payload } = setup({
      orders: [
        order({
          state: "pending",
          reference: "ref-old",
          clientRef: "client-old",
          idempotencyKey: "key-old",
          checkoutUrl: "https://pay.test/ref-old",
          checkoutExpiresAt: "2026-11-17T10:30:00.000Z",
          createdAt: "2026-11-17T09:44:00.000Z",
        }),
      ],
      routes: { checkouts: { body: CHECKOUT_RESPONSE } },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(result).toEqual(CHECKOUT_OUTPUT);
    const rows = payload.docs("ticket-orders");
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.reference === "ref-old")?.state).toBe(
      "expired"
    );
    expect(calls.filter((entry) => entry.method === "POST")).toHaveLength(1);
  });

  it("does not serve a stored checkout with an unparseable expiry", async () => {
    const { calls, ctx, payload } = setup({
      orders: [
        order({
          state: "pending",
          reference: "ref-old",
          clientRef: "client-old",
          idempotencyKey: "key-old",
          checkoutUrl: "https://pay.test/ref-old",
          checkoutExpiresAt: "not-a-date",
          createdAt: "2026-11-17T09:55:00.000Z",
        }),
      ],
      routes: { checkouts: { body: CHECKOUT_RESPONSE } },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(result).toEqual(CHECKOUT_OUTPUT);
    const posts = calls.filter((entry) => entry.method === "POST");
    expect(posts).toHaveLength(1);
    expect(posts[0]?.key).toBe("key-old");
    expect(payload.docs("ticket-orders")[0]?.checkoutUrl).toBe(
      "https://pay.test/ref-1"
    );
  });

  it("expires a stale pending row before creating a new checkout", async () => {
    const { calls, ctx, payload } = setup({
      routes: {
        checkouts: [
          { body: CHECKOUT_RESPONSE },
          {
            body: {
              data: {
                purchase: "ref-2",
                environment: "sandbox",
                checkout_url: "https://pay.test/ref-2",
                expires_at: "2026-11-17T10:31:00.000Z",
              },
            },
          },
        ],
      },
    });

    const first = await call(eventsRouter.checkout, INPUT, { context: ctx });
    setSystemTime(new Date(NOW.getTime() + 16 * 60 * 1000));
    const second = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(first.reference).toBe("ref-1");
    expect(second.reference).toBe("ref-2");

    const rows = payload.docs("ticket-orders");
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.reference === "ref-1")?.state).toBe(
      "expired"
    );
    expect(rows.find((row) => row.reference === "ref-2")?.state).toBe(
      "pending"
    );

    const posts = calls.filter((entry) => entry.method === "POST");
    expect(posts).toHaveLength(2);
    expect(posts[1]?.key).not.toBe(posts[0]?.key);
  });

  it("does not expire a row that was paid between the read and the write", async () => {
    const { ctx, payload } = setup({
      orders: [order({ state: "pending" })],
      routes: { checkouts: { body: CHECKOUT_RESPONSE } },
    });

    // Simulate the race: the reaper's read returns a stale pending row, and a
    // payment lands before its write.
    const find = payload.find.bind(payload);
    let pendingReads = 0;
    payload.find = async (args) => {
      const result = await find(args);
      if (
        args.collection === "ticket-orders" &&
        JSON.stringify(args.where).includes('"equals":"pending"')
      ) {
        pendingReads += 1;
        const target = payload.docs("ticket-orders")[0];
        if (pendingReads === 2 && target) {
          target.state = "paid";
        }
      }
      return result;
    };

    await call(eventsRouter.checkout, INPUT, { context: ctx });

    const rows = payload.docs("ticket-orders");
    expect(rows.find((row) => row.reference === "ref-1")?.state).toBe("paid");
    expect(rows).toHaveLength(2);
  });

  it("serialises two same-user taps into one row and one checkout", async () => {
    const { calls, ctx, payload } = setup({
      routes: { checkouts: { body: CHECKOUT_RESPONSE } },
    });

    const [left, right] = await Promise.all([
      call(eventsRouter.checkout, INPUT, { context: ctx }),
      call(eventsRouter.checkout, INPUT, { context: ctx }),
    ]);

    expect(left).toEqual(CHECKOUT_OUTPUT);
    expect(right).toEqual(CHECKOUT_OUTPUT);
    expect(payload.docs("ticket-orders")).toHaveLength(1);
    expect(calls.filter((entry) => entry.method === "POST")).toHaveLength(1);
  });

  it("leaves a pending row after a timeout so the next attempt reuses its key", async () => {
    const timeout = new DOMException("timed out", "TimeoutError");
    const { calls, ctx, payload } = setup({
      routes: {
        checkouts: [{ throws: timeout }, { body: CHECKOUT_RESPONSE }],
      },
    });

    const error = await expectError(
      call(eventsRouter.checkout, INPUT, { context: ctx })
    );
    expect(error.code).toBe("INTERNAL_SERVER_ERROR");

    const [pending] = payload.docs("ticket-orders");
    expect(pending).toMatchObject({ state: "pending" });
    expect(pending?.reference).toBeUndefined();
    expect(pending?.checkoutUrl).toBeUndefined();
    expect(pending?.sessionRevision).toBe("1");

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(result.reference).toBe("ref-1");
    expect(payload.docs("ticket-orders")).toHaveLength(1);
    const posts = calls.filter((entry) => entry.method === "POST");
    expect(posts).toHaveLength(2);
    expect(posts[1]?.key).toBe(posts[0]?.key);
    // The row, not the input, rebuilds the body: same revision and all.
    expect(posts[1]?.body).toBe(posts[0]?.body);
    expect(JSON.parse(String(posts[1]?.body)).items[0].session_revision).toBe(
      1
    );
  });

  it("refuses a guest without touching Shows", async () => {
    const { calls, ctx, payload } = setup({
      user: { ...BUYER, id: "guest-1", isAnonymous: true },
    });

    const error = await expectError(
      call(eventsRouter.checkout, INPUT, { context: ctx })
    );

    expect(error.code).toBe("FORBIDDEN");
    expect(calls).toHaveLength(0);
    expect(payload.docs("ticket-orders")).toHaveLength(0);
  });

  it("refuses a buyer without a phone before touching Shows", async () => {
    const { calls, ctx, payload } = setup({
      user: {
        id: "user-1",
        name: "Ada Obi",
        email: "ada@test.dev",
        isAnonymous: false,
      },
    });

    const error = await expectError(
      call(eventsRouter.checkout, INPUT, { context: ctx })
    );

    expect(error.code).toBe("BAD_REQUEST");
    expect(error.message).toBe(
      "Add a phone number to your account to buy tickets."
    );
    expect(calls).toHaveLength(0);
    expect(payload.docs("ticket-orders")).toHaveLength(0);
  });

  it("maps insufficient stock to a defined error with fixed copy", async () => {
    const { ctx, payload } = setup({
      routes: {
        checkouts: {
          status: 409,
          body: {
            error: {
              code: "insufficient_stock",
              message: "tier tier-1 has 1 left (secret detail)",
            },
          },
        },
      },
    });

    const error = await expectError(
      call(eventsRouter.checkout, INPUT, { context: ctx })
    );

    expect(error.code).toBe("INSUFFICIENT_STOCK");
    expect(error.message).not.toContain("secret detail");
    expect(payload.docs("ticket-orders")[0]?.state).toBe("failed");
  });

  it("refuses a sold-out tier before writing or calling Shows", async () => {
    const { calls, ctx, payload } = setup({
      routes: {
        inventory: {
          body: {
            data: inventory({
              items: [
                {
                  reference: "tier-1",
                  kind: "ticket",
                  name: "Regular",
                  price: { currency: "NGN", scale: 2, minor: "500000" },
                  available_quantity: 0,
                },
              ],
            }),
          },
        },
      },
    });

    const error = await expectError(
      call(eventsRouter.checkout, INPUT, { context: ctx })
    );

    expect(error.code).toBe("INSUFFICIENT_STOCK");
    expect(calls.filter((entry) => entry.method === "POST")).toHaveLength(0);
    expect(payload.docs("ticket-orders")).toHaveLength(0);
  });

  it("caps a ticket type at four", async () => {
    const { ctx } = setup();

    const error = await expectError(
      call(
        eventsRouter.checkout,
        {
          ...INPUT,
          tickets: [{ type: "tier-1", quantity: 5 }],
        },
        { context: ctx }
      )
    );

    expect(error.code).toBe("BAD_REQUEST");
  });

  it("returns SERVICE_UNAVAILABLE when Shows is unconfigured", async () => {
    const { calls, ctx, payload } = setup({ shows: null });

    const error = await expectError(
      call(eventsRouter.checkout, INPUT, { context: ctx })
    );

    expect(error.code).toBe("SERVICE_UNAVAILABLE");
    expect(calls).toHaveLength(0);
    expect(payload.docs("ticket-orders")).toHaveLength(0);
  });
});

describe("eventsRouter.order", () => {
  it("returns only the caller's own order", async () => {
    const { calls, ctx } = setup({
      orders: [
        order({ id: "order-1", user: "user-1", reference: "ref-1" }),
        order({ id: "order-2", user: "user-2", reference: "ref-2" }),
      ],
    });

    const mine = await call(
      eventsRouter.order,
      { reference: "ref-1" },
      { context: ctx }
    );
    expect(mine.reference).toBe("ref-1");

    const error = await expectError(
      call(eventsRouter.order, { reference: "ref-2" }, { context: ctx })
    );
    expect(error.code).toBe("NOT_FOUND");
    expect(calls).toHaveLength(0);
  });

  it("offers the stored checkout while a pending order can still finish", async () => {
    const fresh = "2026-11-17T09:59:50.000Z";
    const { calls, ctx } = setup({
      orders: [
        order({
          state: "pending",
          lastSyncedAt: fresh,
          checkoutUrl: "https://shows.test/checkout/1",
          checkoutExpiresAt: "2026-11-17T10:10:00.000Z",
        }),
        order({
          id: "order-2",
          reference: "ref-2",
          state: "pending",
          lastSyncedAt: fresh,
          checkoutUrl: "https://shows.test/checkout/2",
          checkoutExpiresAt: "2026-11-17T09:50:00.000Z",
        }),
        order({
          id: "order-3",
          reference: "ref-3",
          state: "paid",
          checkoutUrl: "https://shows.test/checkout/3",
          checkoutExpiresAt: "2026-11-17T10:10:00.000Z",
        }),
      ],
    });

    const open = await call(
      eventsRouter.order,
      { reference: "ref-1" },
      { context: ctx }
    );
    expect(open.resumeCheckout).toEqual({
      url: "https://shows.test/checkout/1",
      expiresAt: "2026-11-17T10:10:00.000Z",
    });

    const expired = await call(
      eventsRouter.order,
      { reference: "ref-2" },
      { context: ctx }
    );
    expect(expired.resumeCheckout).toBeNull();

    const paid = await call(
      eventsRouter.order,
      { reference: "ref-3" },
      { context: ctx }
    );
    expect(paid.resumeCheckout).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("applies the reported state and returns the refreshed row", async () => {
    const { calls, ctx, payload } = setup({
      orders: [
        order({
          state: "pending",
          pointsAwarded: 0,
          lastSyncedAt: "2026-11-17T09:59:29.000Z",
        }),
      ],
      routes: { purchases: { body: { data: purchase() } } },
    });

    const result = await call(
      eventsRouter.order,
      { reference: "ref-1" },
      { context: ctx }
    );

    expect(result.state).toBe("paid");
    expect(result.pointsAwarded).toBe(300);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.url).toContain("/products/ticketing/orders/ord-1");
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "paid",
      amountMinor: 1_000_000,
      orderReference: "ord-1",
      lastSyncedAt: NOW.toISOString(),
    });
  });

  it("expires a pending order when the purchase expired", async () => {
    const { ctx, payload } = setup({
      orders: [
        order({
          state: "pending",
          lastSyncedAt: "2026-11-17T09:59:29.000Z",
        }),
      ],
      routes: {
        purchases: {
          body: {
            data: purchase({ state: "expired", order_reference: null }),
          },
        },
      },
    });

    const result = await call(
      eventsRouter.order,
      { reference: "ref-1" },
      { context: ctx }
    );

    expect(result.state).toBe("expired");
    expect(payload.docs("ticket-orders")[0]?.state).toBe("expired");
  });

  it("stamps lastSyncedAt when the purchase is still pending", async () => {
    const { calls, ctx, payload } = setup({
      orders: [
        order({
          state: "pending",
          lastSyncedAt: "2026-11-17T09:59:29.000Z",
        }),
      ],
      routes: {
        purchases: {
          body: {
            data: purchase({
              state: "payment_pending",
              order_reference: null,
            }),
          },
        },
      },
    });

    const result = await call(
      eventsRouter.order,
      { reference: "ref-1" },
      { context: ctx }
    );

    expect(result.state).toBe("pending");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toContain("/products/ticketing/purchases/ref-1");
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "pending",
      amountMinor: 1_000_000,
      currency: "NGN",
      refundedMinor: 0,
      lastSyncedAt: NOW.toISOString(),
    });
  });

  it("stamps lastSyncedAt when the reported state is unusable", async () => {
    const { ctx, payload } = setup({
      orders: [
        order({
          state: "pending",
          lastSyncedAt: "2026-11-17T09:59:29.000Z",
        }),
      ],
      routes: {
        purchases: {
          body: {
            data: purchase({ state: "processing", order_reference: null }),
          },
        },
      },
    });

    const result = await call(
      eventsRouter.order,
      { reference: "ref-1" },
      { context: ctx }
    );

    expect(result.state).toBe("pending");
    // An unknown state is logged, but still counts as a sync so the next poll
    // is throttled like any other pending read.
    expect(typeof payload.docs("ticket-orders")[0]?.lastSyncedAt).toBe(
      "string"
    );
  });

  it("returns the row unchanged when the refresh 404s", async () => {
    const { calls, ctx, payload } = setup({
      orders: [
        order({
          state: "pending",
          lastSyncedAt: "2026-11-17T09:59:29.000Z",
        }),
      ],
      routes: {
        purchases: { status: 404, body: { error: { code: "not_found" } } },
      },
    });

    const result = await call(
      eventsRouter.order,
      { reference: "ref-1" },
      { context: ctx }
    );

    expect(result.state).toBe("pending");
    expect(calls).toHaveLength(1);
    expect(payload.docs("ticket-orders")[0]?.lastSyncedAt).toBe(
      "2026-11-17T09:59:29.000Z"
    );
  });

  it("returns the row unchanged when the refresh times out", async () => {
    const { calls, ctx, payload } = setup({
      orders: [
        order({
          state: "pending",
          lastSyncedAt: "2026-11-17T09:59:29.000Z",
        }),
      ],
      routes: {
        purchases: { throws: new DOMException("timed out", "TimeoutError") },
      },
    });

    const result = await call(
      eventsRouter.order,
      { reference: "ref-1" },
      { context: ctx }
    );

    expect(result.state).toBe("pending");
    expect(calls).toHaveLength(1);
    expect(payload.docs("ticket-orders")[0]?.lastSyncedAt).toBe(
      "2026-11-17T09:59:29.000Z"
    );
  });

  it("skips the refresh when the pending order is fresh", async () => {
    const { calls, ctx, payload } = setup({
      orders: [
        order({
          state: "pending",
          lastSyncedAt: "2026-11-17T09:59:40.000Z",
        }),
      ],
    });

    const result = await call(
      eventsRouter.order,
      { reference: "ref-1" },
      { context: ctx }
    );

    expect(result.state).toBe("pending");
    expect(calls).toHaveLength(0);
    expect(payload.docs("ticket-orders")[0]?.state).toBe("pending");
  });

  it("returns SERVICE_UNAVAILABLE when Shows is unconfigured", async () => {
    const { ctx } = setup({
      shows: null,
      orders: [order({ state: "paid" })],
    });

    const error = await expectError(
      call(eventsRouter.order, { reference: "ref-1" }, { context: ctx })
    );

    expect(error.code).toBe("SERVICE_UNAVAILABLE");
  });
});

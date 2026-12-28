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

import { withKeyedLock } from "../../lib/keyedLock";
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
  databaseError,
  expectError,
  type FakePayload,
  mockContext,
  quotedBuyerData,
  stubDrizzle,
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
  users?: Doc[];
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
  users = [],
  user = BUYER,
  shows,
  onFetch,
}: SetupOptions = {}) {
  const payload = createFakePayload({
    collections: { "ticket-orders": orders, users },
  });
  // The one raw statement here: save a phone on an account that has none.
  stubDrizzle(payload, ({ sql, params }) => {
    const [phone, userId] = params;
    const account = payload.docs("users").find((row) => row.id === userId);
    if (sql.includes("UPDATE users SET phone") && account && !account.phone) {
      account.phone = phone;
    }
    return [];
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
    user: BUYER.id,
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

/** A purchase nobody has paid for: Shows has no order for it yet. */
function unpaidPurchase(overrides: Record<string, unknown> = {}) {
  return purchase({
    state: "awaiting_buyer",
    order_reference: null,
    ...overrides,
  });
}

function checkoutResponse(reference: string, expiresAt: string) {
  return {
    data: {
      purchase: reference,
      environment: "sandbox",
      checkout_url: `https://pay.test/${reference}-fresh`,
      expires_at: expiresAt,
    },
  };
}

/** A pending order whose payment link ran out an hour ago. */
function lapsedOrder(overrides: Doc = {}): Doc {
  return order({
    state: "pending",
    buyer: {
      name: "Stored Buyer",
      email: "stored@test.dev",
      phone: "+2348000000000",
    },
    checkoutUrl: "https://pay.test/ref-1",
    checkoutExpiresAt: "2026-11-17T09:10:00.000Z",
    ...overrides,
  });
}

function postsIn(calls: Recorded[]): Recorded[] {
  return calls.filter((entry) => entry.method === "POST");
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

/** The signed-in buyer, with part of their account changed. */
function buyer(overrides: Record<string, unknown> = {}) {
  return { ...BUYER, ...overrides };
}

let buyers = 0;

/**
 * Sign in as someone new for each test in a block. The checkout limit is 20 a
 * minute per user and the clock is frozen, so one shared buyer would run out.
 */
function useNewBuyerPerTest() {
  beforeEach(() => {
    buyers += 1;
    BUYER.id = `buyer-${buyers}`;
  });
  afterEach(() => {
    BUYER.id = "user-1";
  });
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

    expect(result).toEqual({ ...CHECKOUT_OUTPUT, reused: false });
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

    expect(first).toEqual({ ...CHECKOUT_OUTPUT, reused: false });
    expect(second).toEqual({ ...CHECKOUT_OUTPUT, reused: true });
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
      reused: true,
    });
    expect(calls).toHaveLength(0);
  });

  it("asks Shows, then reuses the order past the hold while its link is live", async () => {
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
      routes: {
        purchases: { body: { data: unpaidPurchase({ reference: "ref-old" }) } },
        checkouts: { body: CHECKOUT_RESPONSE },
      },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(result).toEqual({
      reference: "ref-old",
      checkoutUrl: "https://pay.test/ref-old",
      expiresAt: "2026-11-17T10:30:00.000Z",
      returnUrl: RETURN_URL,
      reused: true,
    });
    const rows = payload.docs("ticket-orders");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.state).toBe("pending");
    expect(
      calls.filter((entry) => entry.url.includes("/purchases/"))
    ).toHaveLength(1);
    expect(calls.filter((entry) => entry.method === "POST")).toHaveLength(0);
  });

  it("does not serve a stored checkout with an unparseable expiry", async () => {
    const { calls, ctx, payload } = setup({
      orders: [
        order({
          state: "pending",
          reference: "ref-1",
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

    expect(result).toEqual({ ...CHECKOUT_OUTPUT, reused: true });
    const posts = calls.filter((entry) => entry.method === "POST");
    expect(posts).toHaveLength(1);
    expect(posts[0]?.key).toBe("key-old");
    expect(payload.docs("ticket-orders")[0]?.checkoutUrl).toBe(
      "https://pay.test/ref-1"
    );
  });

  it("replaces a stale order only once Shows says it expired", async () => {
    const { calls, ctx, payload } = setup({
      routes: {
        checkouts: [
          { body: CHECKOUT_RESPONSE },
          { body: checkoutResponse("ref-2", "2026-11-17T10:31:00.000Z") },
        ],
        purchases: { body: { data: unpaidPurchase({ state: "expired" }) } },
      },
    });

    const first = await call(eventsRouter.checkout, INPUT, { context: ctx });
    setSystemTime(new Date(NOW.getTime() + 16 * 60 * 1000));
    const second = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(first).toMatchObject({ reference: "ref-1", reused: false });
    expect(second).toMatchObject({ reference: "ref-2", reused: false });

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

  describe("when a payment lands between the read and the write", () => {
    useNewBuyerPerTest();

    /** The in-lock read returns a stale pending row, then the row is paid. */
    function payAfterLockedRead(payload: FakePayload) {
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
    }

    it("returns the paid order without expiring it or starting another", async () => {
      const { calls, ctx, payload } = setup({
        orders: [lapsedOrder()],
        routes: { checkouts: { body: CHECKOUT_RESPONSE } },
      });
      payAfterLockedRead(payload);

      const result = await call(eventsRouter.checkout, INPUT, {
        context: ctx,
      });

      expect(result).toMatchObject({ reference: "ref-1", reused: true });
      const rows = payload.docs("ticket-orders");
      expect(rows).toHaveLength(1);
      expect(rows[0]?.state).toBe("paid");
      expect(postsIn(calls)).toHaveLength(0);
    });

    it("does not expire an old order that has no reference", async () => {
      const { ctx, payload } = setup({
        orders: [order({ state: "pending", reference: undefined })],
        routes: { checkouts: { body: CHECKOUT_RESPONSE } },
      });
      payAfterLockedRead(payload);

      await call(eventsRouter.checkout, INPUT, { context: ctx });

      expect(payload.docs("ticket-orders")[0]).toMatchObject({
        id: "order-1",
        state: "paid",
      });
    });
  });

  it("serialises two same-user taps into one row and one checkout", async () => {
    const { calls, ctx, payload } = setup({
      routes: { checkouts: { body: CHECKOUT_RESPONSE } },
    });

    const [left, right] = await Promise.all([
      call(eventsRouter.checkout, INPUT, { context: ctx }),
      call(eventsRouter.checkout, INPUT, { context: ctx }),
    ]);

    // The first tap takes the lock first, so it starts the order.
    expect(left).toEqual({ ...CHECKOUT_OUTPUT, reused: false });
    expect(right).toEqual({ ...CHECKOUT_OUTPUT, reused: true });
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

describe("eventsRouter.checkout reuse", () => {
  useNewBuyerPerTest();

  const FRESH = checkoutResponse("ref-1", "2026-11-17T10:10:00.000Z");
  const FRESH_LINK = {
    reference: "ref-1",
    checkoutUrl: "https://pay.test/ref-1-fresh",
    expiresAt: "2026-11-17T10:10:00.000Z",
    returnUrl: RETURN_URL,
    reused: true,
  };
  const STORED_LINK = {
    reference: "ref-1",
    checkoutUrl: "https://pay.test/ref-1",
    expiresAt: "2026-11-17T09:10:00.000Z",
    returnUrl: RETURN_URL,
    reused: true,
  };

  it("replays the stored key and body when the link expired and Shows says pending", async () => {
    const { calls, ctx, payload } = setup({
      orders: [lapsedOrder()],
      routes: {
        purchases: { body: { data: unpaidPurchase() } },
        checkouts: { body: FRESH },
      },
    });

    const result = await call(
      eventsRouter.checkout,
      { ...INPUT, booking: { name: "New Name", phone: "08031234567" } },
      { context: ctx }
    );

    expect(result).toEqual(FRESH_LINK);
    const [post, ...others] = postsIn(calls);
    expect(others).toHaveLength(0);
    expect(post?.key).toBe("key-1");
    expect(JSON.parse(String(post?.body)).customer).toEqual({
      reference: BUYER.id,
      first_name: "Stored",
      last_name: "Buyer",
      email: "stored@test.dev",
      phone: "+2348000000000",
    });
    const rows = payload.docs("ticket-orders");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      state: "pending",
      idempotencyKey: "key-1",
      checkoutUrl: "https://pay.test/ref-1-fresh",
      checkoutExpiresAt: "2026-11-17T10:10:00.000Z",
    });
  });

  it("reuses the order even when its own hold sold the tickets out", async () => {
    const { ctx, payload } = setup({
      orders: [lapsedOrder()],
      routes: {
        inventory: { body: { data: inventory({ items: [] }) } },
        purchases: { body: { data: unpaidPurchase() } },
        checkouts: { body: FRESH },
      },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(result).toEqual(FRESH_LINK);
    expect(payload.docs("ticket-orders")).toHaveLength(1);
  });

  it("reuses the order when Shows cannot be read", async () => {
    const down = new DOMException("could not reach Shows", "TimeoutError");
    const { ctx, payload } = setup({
      orders: [lapsedOrder()],
      routes: {
        inventory: { throws: down },
        events: { throws: down },
        sessions: { throws: down },
        purchases: { throws: down },
        checkouts: { throws: down },
      },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(result).toEqual(STORED_LINK);
    expect(payload.docs("ticket-orders")).toHaveLength(1);
    expect(payload.docs("ticket-orders")[0]?.state).toBe("pending");
  });

  it("never fails an order Shows knows about when the replay is refused", async () => {
    const { ctx, payload } = setup({
      orders: [lapsedOrder()],
      routes: {
        purchases: { body: { data: unpaidPurchase() } },
        checkouts: {
          status: 422,
          body: { error: { code: "insufficient_stock", message: "none" } },
        },
      },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(result).toEqual(STORED_LINK);
    expect(payload.docs("ticket-orders")).toHaveLength(1);
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "pending",
      checkoutUrl: "https://pay.test/ref-1",
    });
  });

  it("keeps the stored link when the replay names another purchase", async () => {
    const { ctx, payload } = setup({
      orders: [lapsedOrder()],
      routes: {
        purchases: { body: { data: unpaidPurchase() } },
        checkouts: {
          body: checkoutResponse("ref-other", "2026-11-17T10:10:00.000Z"),
        },
      },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(result).toEqual(STORED_LINK);
    expect(payload.docs("ticket-orders")).toHaveLength(1);
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      reference: "ref-1",
      checkoutUrl: "https://pay.test/ref-1",
    });
  });

  it("does not replay while Shows is checking the payment", async () => {
    const { calls, ctx, payload } = setup({
      orders: [lapsedOrder()],
      routes: {
        purchases: { body: { data: purchase({ state: "payment_pending" }) } },
        orders: {
          body: { data: orderDetail({ payment_state: "awaiting_payment" }) },
        },
        checkouts: { body: FRESH },
      },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(result).toEqual(STORED_LINK);
    expect(postsIn(calls)).toHaveLength(0);
    expect(payload.docs("ticket-orders")).toHaveLength(1);
    expect(payload.docs("ticket-orders")[0]?.paymentStage).toBe("checking");
  });

  it("returns the order Shows says was just paid instead of selling it twice", async () => {
    const { calls, ctx, payload } = setup({
      orders: [lapsedOrder()],
      routes: {
        purchases: { body: { data: purchase() } },
        checkouts: { body: FRESH },
      },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(result).toEqual(STORED_LINK);
    expect(postsIn(calls)).toHaveLength(0);
    expect(payload.docs("ticket-orders")).toHaveLength(1);
    expect(payload.docs("ticket-orders")[0]?.state).toBe("paid");
  });

  it("lets the buyer buy again once an earlier order is paid", async () => {
    const { ctx, payload } = setup({
      orders: [order({ reference: "ref-paid" })],
      routes: { checkouts: { body: CHECKOUT_RESPONSE } },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(result).toMatchObject({ reference: "ref-1", reused: false });
    expect(payload.docs("ticket-orders")).toHaveLength(2);
  });

  for (const state of ["expired", "cancelled"]) {
    it(`starts a new order once Shows says the old one is ${state}`, async () => {
      const { calls, ctx, payload } = setup({
        orders: [lapsedOrder()],
        routes: {
          purchases: { body: { data: unpaidPurchase({ state }) } },
          checkouts: {
            body: checkoutResponse("ref-2", "2026-11-17T10:10:00.000Z"),
          },
        },
      });

      const result = await call(eventsRouter.checkout, INPUT, {
        context: ctx,
      });

      expect(result).toMatchObject({ reference: "ref-2", reused: false });
      const rows = payload.docs("ticket-orders");
      expect(rows).toHaveLength(2);
      expect(rows[0]?.state).toBe(state);
      expect(rows[1]?.state).toBe("pending");
      expect(postsIn(calls)[0]?.key).not.toBe("key-1");
    });
  }

  it("does not hand out a link for an order that closed during the replay", async () => {
    const { ctx, payload } = setup({
      orders: [lapsedOrder()],
      routes: {
        purchases: { body: { data: unpaidPurchase() } },
        checkouts: [
          { body: FRESH },
          { body: checkoutResponse("ref-2", "2026-11-17T10:10:00.000Z") },
        ],
      },
      onFetch: (entry, fake) => {
        const row = fake.docs("ticket-orders")[0];
        if (entry.key === "key-1" && row) {
          row.state = "expired";
        }
      },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(result).toMatchObject({ reference: "ref-2", reused: false });
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "expired",
      checkoutUrl: "https://pay.test/ref-1",
    });
  });

  it("leaves an order for other tickets on the same date pending", async () => {
    const { calls, ctx, payload } = setup({
      orders: [
        lapsedOrder({
          reference: "ref-vip",
          items: [{ type: "tier-2", quantity: 1, unitPriceMinor: 1_000_000 }],
        }),
      ],
      routes: { checkouts: { body: CHECKOUT_RESPONSE } },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(result).toMatchObject({ reference: "ref-1", reused: false });
    const rows = payload.docs("ticket-orders");
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.reference === "ref-vip")?.state).toBe(
      "pending"
    );
    expect(calls.some((entry) => entry.url.includes("/purchases/"))).toBe(
      false
    );
  });

  it("still expires an old order that never got a payment link", async () => {
    const { calls, ctx, payload } = setup({
      orders: [
        order({
          state: "pending",
          reference: undefined,
          createdAt: "2026-11-17T09:44:00.000Z",
        }),
      ],
      routes: { checkouts: { body: CHECKOUT_RESPONSE } },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(result).toMatchObject({ reference: "ref-1", reused: false });
    const rows = payload.docs("ticket-orders");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.state).toBe("expired");
    expect(postsIn(calls)[0]?.key).not.toBe("key-1");
  });

  describe("when the date was revised", () => {
    const REVISED = { ...INPUT, sessionRevision: "2" };
    const live = (overrides: Doc = {}) =>
      lapsedOrder({
        createdAt: "2026-11-17T09:55:00.000Z",
        checkoutExpiresAt: "2026-11-17T10:05:00.000Z",
        ...overrides,
      });
    const routes = {
      checkouts: {
        body: checkoutResponse("ref-2", "2026-11-17T10:10:00.000Z"),
      },
    };

    it("starts a new order when the old one is unpaid", async () => {
      const { calls, ctx, payload } = setup({
        orders: [live({ paymentStage: "unpaid" })],
        routes: { ...routes, purchases: { body: { data: unpaidPurchase() } } },
      });

      const result = await call(eventsRouter.checkout, REVISED, {
        context: ctx,
      });

      expect(result).toMatchObject({ reference: "ref-2", reused: false });
      const rows = payload.docs("ticket-orders");
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({ reference: "ref-1", state: "pending" });
      const body = JSON.parse(String(postsIn(calls)[0]?.body));
      expect(body.items[0].session_revision).toBe(2);
    });

    it("reuses an order whose payment is being checked", async () => {
      const { calls, ctx, payload } = setup({
        orders: [live({ paymentStage: "checking" })],
        routes,
      });

      const result = await call(eventsRouter.checkout, REVISED, {
        context: ctx,
      });

      expect(result).toMatchObject({ reference: "ref-1", reused: true });
      expect(payload.docs("ticket-orders")).toHaveLength(1);
      expect(calls).toHaveLength(0);
    });

    it("asks Shows before deciding a stored unpaid order was not paid", async () => {
      const { calls, ctx, payload } = setup({
        orders: [live({ paymentStage: "unpaid" })],
        routes: {
          ...routes,
          purchases: {
            body: {
              data: unpaidPurchase({ state: "payment_pending" }),
            },
          },
        },
      });

      const result = await call(eventsRouter.checkout, REVISED, {
        context: ctx,
      });

      expect(result).toMatchObject({ reference: "ref-1", reused: true });
      expect(payload.docs("ticket-orders")).toHaveLength(1);
      expect(postsIn(calls)).toHaveLength(0);
    });

    it("reuses the order when Shows cannot say whether it was paid", async () => {
      const { ctx, payload } = setup({
        orders: [live()],
        routes: {
          ...routes,
          purchases: { throws: new DOMException("timed out", "TimeoutError") },
        },
      });

      const result = await call(eventsRouter.checkout, REVISED, {
        context: ctx,
      });

      expect(result).toMatchObject({ reference: "ref-1", reused: true });
      expect(payload.docs("ticket-orders")).toHaveLength(1);
    });
  });
});

describe("eventsRouter.checkout booking details", () => {
  useNewBuyerPerTest();

  const oneWord = () => buyer({ name: "Ada", phone: "" });
  const NAME_MESSAGE = "Add your first and last name to buy tickets.";
  const PHONE_MESSAGE = "Add a phone number to your account to buy tickets.";
  const routes = { checkouts: { body: CHECKOUT_RESPONSE } };
  const customerOf = (calls: Recorded[]) =>
    JSON.parse(String(postsIn(calls)[0]?.body)).customer;

  it("books under the given name and saves only the phone to the account", async () => {
    const { calls, ctx, payload } = setup({
      user: oneWord(),
      users: [oneWord()],
      routes,
    });

    await call(
      eventsRouter.checkout,
      { ...INPUT, booking: { name: "Ada Obi", phone: "08031234567" } },
      { context: ctx }
    );

    expect(customerOf(calls)).toMatchObject({
      first_name: "Ada",
      last_name: "Obi",
      phone: "+2348031234567",
    });
    expect(payload.docs("users")[0]).toMatchObject({
      name: "Ada",
      phone: "+2348031234567",
    });
    expect(payload.docs("ticket-orders")[0]?.buyer).toEqual({
      name: "Ada Obi",
      email: "ada@test.dev",
      phone: "+2348031234567",
    });
  });

  it("sells tickets to two people sharing a number", async () => {
    const { ctx, payload } = setup({
      user: oneWord(),
      users: [oneWord(), { ...BUYER, id: "user-2", phone: "+2348031234567" }],
      routes,
    });

    const result = await call(
      eventsRouter.checkout,
      { ...INPUT, booking: { name: "Ada Obi", phone: "08031234567" } },
      { context: ctx }
    );

    expect(result.reference).toBe("ref-1");
    expect(payload.docs("users")[0]?.phone).toBe("+2348031234567");
  });

  it("still sells the ticket, and logs no buyer data, when the phone cannot be saved", async () => {
    const { ctx, payload } = setup({
      user: oneWord(),
      users: [oneWord()],
      routes,
    });
    stubDrizzle(payload, () => {
      throw Object.assign(
        new Error("Failed query: UPDATE users params: +2348031234567,Ada"),
        { code: "57014" }
      );
    });
    const warn = spyOn(console, "warn").mockImplementation(() => undefined);

    try {
      const result = await call(
        eventsRouter.checkout,
        { ...INPUT, booking: { name: "Ada Obi", phone: "08031234567" } },
        { context: ctx }
      );

      expect(result.reference).toBe("ref-1");
      expect(warn).toHaveBeenCalledTimes(1);
      const logged = JSON.stringify(warn.mock.calls);
      expect(logged).toContain(BUYER.id);
      expect(logged).toContain("57014");
      expect(logged).not.toContain("8031234567");
      expect(logged).not.toContain("Ada");
    } finally {
      warn.mockRestore();
    }
  });

  it("saves the phone without rewriting the rest of the account", async () => {
    const { ctx, payload } = setup({
      user: oneWord(),
      users: [oneWord()],
      routes,
    });

    await call(
      eventsRouter.checkout,
      { ...INPUT, booking: { name: "Ada Obi", phone: "08031234567" } },
      { context: ctx }
    );

    expect(payload.docs("users")[0]?.phone).toBe("+2348031234567");
    const phoneWrites = payload.calls.filter(
      ({ op, collection, args }) =>
        op === "update" && collection === "users" && "phone" in args.data
    );
    expect(phoneWrites).toHaveLength(0);
  });

  it("books with a typed phone and leaves a usable account phone alone", async () => {
    const { calls, ctx, payload } = setup({
      users: [buyer()],
      routes,
    });

    await call(
      eventsRouter.checkout,
      { ...INPUT, booking: { phone: "08031234567" } },
      { context: ctx }
    );

    expect(customerOf(calls).phone).toBe("+2348031234567");
    expect(payload.docs("ticket-orders")[0]?.buyer.phone).toBe(
      "+2348031234567"
    );
    expect(payload.docs("users")[0]?.phone).toBe("+2348012345678");
  });

  it("uses the booking phone but keeps an unusable account phone", async () => {
    const user = buyer({ phone: "12345" });
    const { calls, ctx, payload } = setup({
      user,
      users: [{ ...user }],
      routes,
    });

    await call(
      eventsRouter.checkout,
      { ...INPUT, booking: { phone: "08031234567" } },
      { context: ctx }
    );

    expect(customerOf(calls).phone).toBe("+2348031234567");
    expect(payload.docs("users")[0]?.phone).toBe("12345");
  });

  it("reads the saved phone when the session still has the old account", async () => {
    const { calls, ctx } = setup({
      user: buyer({ phone: "" }),
      users: [{ ...BUYER, phone: "+2348031234567" }],
      routes,
    });

    await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(customerOf(calls).phone).toBe("+2348031234567");
  });

  it("falls back to the name on the newest order", async () => {
    const { calls, ctx } = setup({
      user: buyer({ name: "Ada" }),
      orders: [
        order({ sessionId: "sess-0", buyer: { name: "Ada Obi" } }),
        order({
          id: "order-0",
          reference: "ref-0",
          sessionId: "sess-0",
          createdAt: "2026-11-01T09:00:00.000Z",
          buyer: { name: "Old Name" },
        }),
      ],
      routes: {
        checkouts: {
          body: checkoutResponse("ref-2", "2026-11-17T10:10:00.000Z"),
        },
      },
    });

    await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(customerOf(calls)).toMatchObject({
      first_name: "Ada",
      last_name: "Obi",
    });
  });

  const refused = [
    {
      title: "a missing phone",
      account: { phone: "" },
      booking: undefined,
      message: PHONE_MESSAGE,
    },
    {
      title: "an invalid booking phone",
      account: { phone: "" },
      booking: { phone: "abc" },
      message: PHONE_MESSAGE,
    },
    {
      title: "a missing last name",
      account: { name: "Ada" },
      booking: undefined,
      message: NAME_MESSAGE,
    },
    {
      title: "a booking name with no last name",
      account: {},
      booking: { name: "Ada" },
      message: NAME_MESSAGE,
    },
    {
      title: "a missing last name before saving the phone",
      account: { name: "Ada", phone: "" },
      booking: { phone: "08031234567" },
      message: NAME_MESSAGE,
    },
  ];
  for (const { title, account, booking, message } of refused) {
    it(`refuses ${title} without calling Shows`, async () => {
      const user = buyer(account);
      const { calls, ctx, payload } = setup({ user, users: [{ ...user }] });

      const error = await expectError(
        call(eventsRouter.checkout, { ...INPUT, booking }, { context: ctx })
      );

      expect(error.code).toBe("BAD_REQUEST");
      expect(error.message).toBe(message);
      expect(calls).toHaveLength(0);
      expect(payload.docs("ticket-orders")).toHaveLength(0);
      expect(payload.docs("users")[0]?.phone).toBe(user.phone);
    });
  }

  it("stores what the ticket needs, preferring the date's own details", async () => {
    const { ctx, payload } = setup({
      routes: {
        ...routes,
        events: {
          body: {
            data: event({
              image_url: "https://img.test/lagos.jpg",
              location: { venue: "Eko Centre", address: "Plot 1415" },
            }),
          },
        },
        sessions: {
          body: {
            data: {
              event: "evt-1",
              items: [
                session({
                  ends_at: "2026-12-01T23:30:00.000Z",
                  location: { venue: "Landmark", address: "Water Corp Dr" },
                }),
              ],
            },
          },
        },
      },
    });

    await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      eventImageUrl: "https://img.test/lagos.jpg",
      eventVenue: "Landmark",
      eventAddress: "Water Corp Dr",
      eventEndsAt: "2026-12-01T23:30:00.000Z",
      eventTimezone: "Africa/Lagos",
      items: [
        {
          type: "tier-1",
          name: "Regular",
          quantity: 2,
          unitPriceMinor: 500_000,
        },
      ],
    });
  });

  it.each([
    ["its only date the event's end", null, 1, "2026-12-01T22:00:00.000Z"],
    ["one of several dates no end", null, 2, null],
    [
      "a date with its own end that end",
      "2026-12-01T21:00:00.000Z",
      2,
      "2026-12-01T21:00:00.000Z",
    ],
  ])("gives %s", async (_, endsAt, dates, expected) => {
    const items = [
      session({ ends_at: endsAt }),
      session({ reference: "sess-2", starts_at: "2026-12-08T19:00:00.000Z" }),
    ].slice(0, dates);
    const { ctx, payload } = setup({
      routes: {
        ...routes,
        sessions: { body: { data: { event: "evt-1", items } } },
      },
    });

    await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(payload.docs("ticket-orders")[0]?.eventEndsAt ?? null).toBe(
      expected
    );
  });

  it("falls back to the event, and never pairs a venue with another's address", async () => {
    const run = async (location: ShowsSession["location"]) => {
      const { ctx, payload } = setup({
        routes: {
          ...routes,
          events: {
            body: {
              data: event({
                ends_at: null,
                location: { venue: "Eko Centre", address: "Plot 1415" },
              }),
            },
          },
          sessions: {
            body: {
              data: { items: [session({ ends_at: null, location })] },
            },
          },
        },
      });
      await call(eventsRouter.checkout, INPUT, { context: ctx });
      return payload.docs("ticket-orders")[0];
    };

    const plain = await run(null);
    expect(plain).toMatchObject({
      eventVenue: "Eko Centre",
      eventAddress: "Plot 1415",
    });
    expect(plain?.eventEndsAt ?? null).toBeNull();
    expect(plain?.eventImageUrl ?? null).toBeNull();

    const moved = await run({ venue: "Landmark" });
    expect(moved?.eventVenue).toBe("Landmark");
    expect(moved?.eventAddress ?? null).toBeNull();
  });
});

describe("eventsRouter.bookingDetails", () => {
  useNewBuyerPerTest();

  it("asks for nothing when the account has both", async () => {
    const { calls, ctx } = setup({ users: [{ ...BUYER }] });

    const result = await call(eventsRouter.bookingDetails, undefined, {
      context: ctx,
    });

    expect(result).toEqual({
      email: "ada@test.dev",
      name: "Ada Obi",
      needsName: false,
      needsPhone: false,
    });
    expect(calls).toHaveLength(0);
  });

  it("asks for a last name and a usable phone", async () => {
    const user = buyer({ name: "Ada", phone: "12345" });
    const { ctx } = setup({ user, users: [{ ...user }] });

    const result = await call(eventsRouter.bookingDetails, undefined, {
      context: ctx,
    });

    expect(result).toEqual({
      email: "ada@test.dev",
      name: null,
      needsName: true,
      needsPhone: true,
    });
  });

  it("reuses the name from the buyer's own earlier order", async () => {
    const user = buyer({ name: "Ada" });
    const mine = order({ buyer: { name: "Ada Obi" } });
    const theirs = order({
      id: "order-2",
      user: "user-2",
      reference: "ref-2",
      createdAt: "2026-11-17T09:30:00.000Z",
      buyer: { name: "Someone Else" },
    });

    const own = setup({ user, orders: [mine, theirs] });
    expect(
      await call(eventsRouter.bookingDetails, undefined, { context: own.ctx })
    ).toMatchObject({ name: "Ada Obi", needsName: false });

    const other = setup({ user, orders: [theirs] });
    expect(
      await call(eventsRouter.bookingDetails, undefined, {
        context: other.ctx,
      })
    ).toMatchObject({ name: null, needsName: true });
  });

  it("refuses a guest", async () => {
    const { ctx } = setup({ user: buyer({ isAnonymous: true }) });

    const error = await expectError(
      call(eventsRouter.bookingDetails, undefined, { context: ctx })
    );
    expect(error.code).toBe("FORBIDDEN");
  });
});

describe("eventsRouter.resume", () => {
  useNewBuyerPerTest();

  const FRESH = checkoutResponse("ref-1", "2026-11-17T10:10:00.000Z");
  const resume = (ctx: ReturnType<typeof setup>["ctx"], reference = "ref-1") =>
    call(eventsRouter.resume, { reference }, { context: ctx });

  for (const state of ["pending", "paid"]) {
    it(`stores a fresh link for the buyer's own ${state} order`, async () => {
      const { calls, ctx, payload } = setup({
        orders: [lapsedOrder({ state })],
        routes: { checkouts: { body: FRESH } },
      });

      expect(await resume(ctx)).toEqual({
        reference: "ref-1",
        checkoutUrl: "https://pay.test/ref-1-fresh",
        expiresAt: "2026-11-17T10:10:00.000Z",
      });

      expect(calls).toHaveLength(1);
      expect(calls[0]?.key).toBe("key-1");
      expect(JSON.parse(String(calls[0]?.body))).toEqual({
        origin: ORIGIN,
        return_url: RETURN_URL,
        customer: {
          reference: BUYER.id,
          first_name: "Stored",
          last_name: "Buyer",
          email: "stored@test.dev",
          phone: "+2348000000000",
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
      });
      expect(payload.docs("ticket-orders")[0]).toMatchObject({
        state,
        checkoutUrl: "https://pay.test/ref-1-fresh",
        checkoutExpiresAt: "2026-11-17T10:10:00.000Z",
      });
    });
  }

  for (const state of ["expired", "failed", "cancelled", "refunded"]) {
    it(`refuses an order that is ${state}`, async () => {
      const { calls, ctx } = setup({ orders: [lapsedOrder({ state })] });

      const error = await expectError(resume(ctx));

      expect(error.code).toBe("BAD_REQUEST");
      expect(calls).toHaveLength(0);
    });
  }

  it("hides another buyer's order", async () => {
    const { calls, ctx } = setup({
      orders: [lapsedOrder({ user: "user-2" })],
    });

    expect((await expectError(resume(ctx))).code).toBe("NOT_FOUND");
    expect(calls).toHaveLength(0);
  });

  it("refuses a different purchase and leaves the order alone", async () => {
    const before = lapsedOrder();
    const { ctx, payload } = setup({
      orders: [{ ...before }],
      routes: {
        checkouts: {
          body: checkoutResponse("ref-other", "2026-11-17T10:10:00.000Z"),
        },
      },
    });

    expect((await expectError(resume(ctx))).code).toBe("INTERNAL_SERVER_ERROR");
    expect(payload.docs("ticket-orders")).toEqual([before]);
  });

  it("leaves the order pending when Shows refuses", async () => {
    const before = lapsedOrder();
    const { ctx, payload } = setup({
      orders: [{ ...before }],
      routes: {
        checkouts: {
          status: 422,
          body: { error: { code: "session_changed", message: "moved" } },
        },
      },
    });

    expect((await expectError(resume(ctx))).code).toBe("BAD_REQUEST");
    expect(payload.docs("ticket-orders")).toEqual([before]);
  });

  for (const { state, code } of [
    { state: "paid", code: null },
    { state: "expired", code: "BAD_REQUEST" },
  ]) {
    it(`handles an order that became ${state} while Shows answered`, async () => {
      const { ctx, payload } = setup({
        orders: [lapsedOrder()],
        routes: { checkouts: { body: FRESH } },
        onFetch: (_entry, fake) => {
          const row = fake.docs("ticket-orders")[0];
          if (row) {
            row.state = state;
          }
        },
      });

      const failure = await resume(ctx).then(
        () => null,
        (error: { code: string }) => error.code
      );

      expect(failure).toBe(code);
      expect(payload.docs("ticket-orders")[0]).toMatchObject({
        state,
        checkoutUrl: code
          ? "https://pay.test/ref-1"
          : "https://pay.test/ref-1-fresh",
      });
    });
  }

  it("waits for a checkout of the same date instead of racing it", async () => {
    const { calls, ctx, payload } = setup({
      orders: [lapsedOrder()],
      routes: {
        purchases: { body: { data: unpaidPurchase({ state: "expired" }) } },
        checkouts: {
          body: checkoutResponse("ref-2", "2026-11-17T10:10:00.000Z"),
        },
      },
    });
    // Hold the checkout, and so its lock, while it asks about the old order.
    const asked = Promise.withResolvers<void>();
    const answer = Promise.withResolvers<void>();
    const reply = ctx.shows?.fetchImpl;
    if (!(ctx.shows && reply)) {
      throw new Error("setup gives every test a Shows config");
    }
    ctx.shows.fetchImpl = asFetch(async (input, init) => {
      if (String(input).includes("/purchases/")) {
        asked.resolve();
        await answer.promise;
      }
      return reply(String(input), init);
    });

    const buying = call(eventsRouter.checkout, INPUT, { context: ctx });
    await asked.promise;
    const resuming = expectError(resume(ctx));
    await Bun.sleep(5);
    expect(postsIn(calls)).toHaveLength(0);

    answer.resolve();
    expect((await buying).reference).toBe("ref-2");
    expect((await resuming).code).toBe("BAD_REQUEST");
    expect(postsIn(calls)).toHaveLength(1);
    expect(payload.docs("ticket-orders")[0]?.state).toBe("expired");
  });

  it("returns SERVICE_UNAVAILABLE when Shows is unconfigured", async () => {
    const { ctx } = setup({ shows: null, orders: [lapsedOrder()] });

    expect((await expectError(resume(ctx))).code).toBe("SERVICE_UNAVAILABLE");
  });
});

describe("orders whose event was called off", () => {
  useNewBuyerPerTest();

  const CANCELLED = { eventCancelledAt: "2026-11-17T09:58:00.000Z" };
  const live = (overrides: Doc = {}) =>
    lapsedOrder({
      createdAt: "2026-11-17T09:55:00.000Z",
      checkoutExpiresAt: "2026-11-17T10:05:00.000Z",
      ...CANCELLED,
      ...overrides,
    });
  const second = {
    body: checkoutResponse("ref-2", "2026-11-17T10:10:00.000Z"),
  };
  const buy = (ctx: ReturnType<typeof setup>["ctx"]) =>
    call(eventsRouter.checkout, INPUT, { context: ctx });
  const resume = (ctx: ReturnType<typeof setup>["ctx"]) =>
    call(eventsRouter.resume, { reference: "ref-1" }, { context: ctx });

  for (const { title, row } of [
    { title: "with a live link", row: () => live() },
    { title: "with an expired link", row: () => lapsedOrder(CANCELLED) },
    {
      title: "that never got a reference",
      row: () => live({ reference: undefined, checkoutUrl: undefined }),
    },
  ]) {
    it(`does not reuse one ${title} while Shows still sells the date`, async () => {
      const { calls, ctx, payload } = setup({
        orders: [row()],
        routes: {
          checkouts: second,
          purchases: { body: { data: unpaidPurchase() } },
        },
      });

      expect(await buy(ctx)).toMatchObject({
        reference: "ref-2",
        reused: false,
      });
      expect(postsIn(calls)).toHaveLength(1);
      expect(postsIn(calls)[0]?.key).not.toBe("key-1");
      const rows = payload.docs("ticket-orders");
      expect(rows).toHaveLength(2);
      expect(rows[0]?.state).toBe("pending");
    });
  }

  for (const { title, routes } of [
    {
      title: "event",
      routes: {
        events: { body: { data: event({ availability: "not_on_sale" }) } },
      },
    },
    {
      title: "date",
      routes: {
        sessions: {
          body: { data: { items: [session({ sales_open: false })] } },
        },
      },
    },
  ]) {
    it(`starts nothing once Shows stops selling the ${title}`, async () => {
      const { calls, ctx, payload } = setup({ orders: [live()], routes });

      expect((await expectError(buy(ctx))).code).toBe("INSUFFICIENT_STOCK");
      expect(postsIn(calls)).toHaveLength(0);
      expect(payload.docs("ticket-orders")).toHaveLength(1);
    });
  }

  for (const { title, row, purchases } of [
    {
      title: "with a live link",
      row: () => live({ paymentStage: "checking" }),
      purchases: { status: 500 },
    },
    {
      title: "with an expired link",
      row: () => lapsedOrder({ ...CANCELLED, paymentStage: "checking" }),
      purchases: {
        body: { data: unpaidPurchase({ state: "payment_pending" }) },
      },
    },
    {
      title: "with an expired link when Shows cannot be read",
      row: () => lapsedOrder({ ...CANCELLED, paymentStage: "checking" }),
      purchases: { status: 500 },
    },
    {
      title: "that Shows only now reports as being checked",
      row: () => lapsedOrder(),
      purchases: {
        body: { data: unpaidPurchase({ state: "payment_pending" }) },
      },
    },
  ]) {
    it(`returns one being checked ${title}, without a replay`, async () => {
      const { calls, ctx, payload } = setup({
        orders: [row()],
        routes: { checkouts: second, purchases },
        onFetch: (_entry, fake) => {
          Object.assign(fake.docs("ticket-orders")[0] ?? {}, CANCELLED);
        },
      });

      expect(await buy(ctx)).toMatchObject({
        reference: "ref-1",
        checkoutUrl: "https://pay.test/ref-1",
        reused: true,
      });
      expect(postsIn(calls)).toHaveLength(0);
      expect(payload.docs("ticket-orders")).toHaveLength(1);
    });
  }

  it("does not reuse one that was being checked once Shows says it is unpaid", async () => {
    const { ctx } = setup({
      orders: [lapsedOrder({ ...CANCELLED, paymentStage: "checking" })],
      routes: {
        checkouts: second,
        purchases: { body: { data: unpaidPurchase() } },
      },
    });

    expect(await buy(ctx)).toMatchObject({ reference: "ref-2", reused: false });
  });

  it("does not resume one being checked", async () => {
    const { calls, ctx } = setup({
      orders: [live({ paymentStage: "checking" })],
    });

    expect((await expectError(resume(ctx))).code).toBe("BAD_REQUEST");
    expect(calls).toHaveLength(0);
  });

  it("does not reuse an order called off while Shows was asked about it", async () => {
    const { ctx } = setup({
      orders: [lapsedOrder()],
      routes: {
        checkouts: second,
        purchases: { body: { data: unpaidPurchase() } },
      },
      onFetch: (entry, fake) => {
        const row = fake.docs("ticket-orders")[0];
        if (entry.url.includes("/purchases/") && row) {
          Object.assign(row, CANCELLED);
        }
      },
    });

    expect(await buy(ctx)).toMatchObject({ reference: "ref-2", reused: false });
  });

  it("does not resume an unpaid one", async () => {
    const { calls, ctx } = setup({ orders: [live()] });

    expect((await expectError(resume(ctx))).code).toBe("BAD_REQUEST");
    expect(calls).toHaveLength(0);
  });

  it("does not store a link when the event is called off while Shows answers", async () => {
    const { ctx, payload } = setup({
      orders: [lapsedOrder()],
      routes: {
        checkouts: {
          body: checkoutResponse("ref-1", "2026-11-17T10:10:00.000Z"),
        },
      },
      onFetch: (_entry, fake) => {
        Object.assign(fake.docs("ticket-orders")[0] ?? {}, CANCELLED);
      },
    });

    expect((await expectError(resume(ctx))).code).toBe("BAD_REQUEST");
    expect(payload.docs("ticket-orders")[0]?.checkoutUrl).toBe(
      "https://pay.test/ref-1"
    );
  });

  it("still resumes a paid one", async () => {
    const { ctx } = setup({
      orders: [live({ state: "paid" })],
      routes: {
        checkouts: {
          body: checkoutResponse("ref-1", "2026-11-17T10:10:00.000Z"),
        },
      },
    });

    expect((await resume(ctx)).checkoutUrl).toBe(
      "https://pay.test/ref-1-fresh"
    );
  });

  it("offers no payment link on the order screen", async () => {
    const { ctx } = setup({
      orders: [live({ lastSyncedAt: "2026-11-17T09:59:50.000Z" })],
    });

    const result = await call(
      eventsRouter.order,
      { reference: "ref-1" },
      { context: ctx }
    );
    expect(result.resumeCheckout).toBeNull();
  });
});

describe("checkout writes and the order lock", () => {
  useNewBuyerPerTest();

  /**
   * Run `act` while another writer holds the order, check that nothing was
   * written meanwhile, then let that writer change the row and finish.
   */
  async function whileLocked<T>(
    act: () => Promise<T>,
    { waiting, change }: { waiting: () => void; change: () => void }
  ): Promise<T> {
    const release = Promise.withResolvers<void>();
    const holder = withKeyedLock("ticket-order:ref-1", async () => {
      await release.promise;
      change();
    });
    const acting = act();
    try {
      await Bun.sleep(5);
      waiting();
    } finally {
      release.resolve();
      await holder;
    }
    return await acting;
  }

  it("waits to store a resumed link and keeps what landed first", async () => {
    const { calls, ctx, payload } = setup({
      orders: [lapsedOrder()],
      routes: {
        checkouts: {
          body: checkoutResponse("ref-1", "2026-11-17T10:10:00.000Z"),
        },
      },
    });
    const row = () => payload.docs("ticket-orders")[0];

    await whileLocked(
      () => call(eventsRouter.resume, { reference: "ref-1" }, { context: ctx }),
      {
        waiting: () => {
          expect(postsIn(calls)).toHaveLength(1);
          expect(row()?.checkoutUrl).toBe("https://pay.test/ref-1");
        },
        change: () =>
          Object.assign(row() ?? {}, {
            state: "paid",
            refundedMinor: 100_000,
            pointsAwarded: 300,
          }),
      }
    );

    expect(row()).toMatchObject({
      state: "paid",
      refundedMinor: 100_000,
      pointsAwarded: 300,
      checkoutUrl: "https://pay.test/ref-1-fresh",
    });
  });

  it("does not store a link on an order refunded while it waited", async () => {
    const { ctx, payload } = setup({
      orders: [lapsedOrder({ state: "paid" })],
      routes: {
        checkouts: {
          body: checkoutResponse("ref-1", "2026-11-17T10:10:00.000Z"),
        },
      },
    });

    const row = () => payload.docs("ticket-orders")[0];
    const error = await whileLocked(
      () =>
        expectError(
          call(eventsRouter.resume, { reference: "ref-1" }, { context: ctx })
        ),
      {
        waiting: () =>
          expect(row()?.checkoutUrl).toBe("https://pay.test/ref-1"),
        change: () => Object.assign(row() ?? {}, { state: "refunded" }),
      }
    );

    expect(error.code).toBe("BAD_REQUEST");
    expect(row()).toMatchObject({
      state: "refunded",
      checkoutUrl: "https://pay.test/ref-1",
    });
  });

  it("logs no buyer data when a renewed link cannot be stored", async () => {
    const { ctx, payload } = setup({
      orders: [lapsedOrder()],
      routes: {
        purchases: { body: { data: unpaidPurchase() } },
        checkouts: {
          body: checkoutResponse("ref-1", "2026-11-17T10:10:00.000Z"),
        },
      },
    });
    const update = payload.update.bind(payload);
    payload.update = (args) =>
      "checkoutUrl" in args.data
        ? Promise.reject(new Error("Failed query params: +2348000000000"))
        : update(args);
    const warn = spyOn(console, "warn").mockImplementation(() => undefined);

    try {
      const result = await call(eventsRouter.checkout, INPUT, {
        context: ctx,
      });
      expect(result.checkoutUrl).toBe("https://pay.test/ref-1");
      expect(warn).toHaveBeenCalled();
      expect(JSON.stringify(warn.mock.calls)).not.toContain("2348000000000");
    } finally {
      warn.mockRestore();
    }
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

describe("eventsRouter.order for the order screen", () => {
  useNewBuyerPerTest();

  const unpaid = {
    purchases: { body: { data: unpaidPurchase() } },
  };

  const read = (ctx: ReturnType<typeof setup>["ctx"]) =>
    call(eventsRouter.order, { reference: "ref-1" }, { context: ctx });

  /** A time `seconds` before the frozen clock. */
  const ago = (seconds: number) =>
    new Date(NOW.getTime() - seconds * 1000).toISOString();

  it.each([
    ["under 15 minutes old, synced 4 seconds ago", 60, 4, 0],
    ["under 15 minutes old, synced 5 seconds ago", 60, 5, 1],
    ["over 15 minutes old, synced 29 seconds ago", 16 * 60, 29, 0],
    ["over 15 minutes old, synced 30 seconds ago", 16 * 60, 30, 1],
  ])("spaces Shows reads for an order %s", async (_, age, synced, reads) => {
    for (const state of ["pending", "expired"]) {
      const { calls, ctx } = setup({
        orders: [
          order({ state, createdAt: ago(age), lastSyncedAt: ago(synced) }),
        ],
        routes: unpaid,
      });

      await read(ctx);

      expect(calls).toHaveLength(reads);
    }
  });

  it("does not let a sync time in the future block a refresh", async () => {
    const { calls, ctx } = setup({
      orders: [order({ state: "pending", lastSyncedAt: ago(-60 * 60) })],
      routes: unpaid,
    });

    await read(ctx);

    expect(calls).toHaveLength(1);
  });

  it("finds a late payment on an expired order", async () => {
    const { ctx } = setup({
      orders: [order({ state: "expired", createdAt: ago(71 * 60 * 60) })],
      routes: { purchases: { body: { data: purchase() } } },
    });

    const result = await read(ctx);

    expect(result.state).toBe("paid");
  });

  it.each([
    ["an order expired 72 hours after it was made", "expired", 72 * 60 * 60],
    ["a paid order", "paid", 60],
  ])("does not ask Shows about %s", async (_, state, age) => {
    const { calls, ctx } = setup({
      orders: [order({ state, createdAt: ago(age) })],
    });

    const result = await read(ctx);

    expect(result.state).toBe(state as "expired" | "paid");
    expect(calls).toHaveLength(0);
  });

  it("returns the stored expired order when Shows cannot be read", async () => {
    const { calls, ctx } = setup({
      orders: [order({ state: "expired", createdAt: ago(60 * 60) })],
      routes: {
        purchases: { status: 404, body: { error: { code: "not_found" } } },
      },
    });

    const result = await read(ctx);

    expect(result.state).toBe("expired");
    expect(calls).toHaveLength(1);
  });

  it("returns the stage and closing time Shows just reported", async () => {
    const { ctx } = setup({
      orders: [order({ state: "pending" })],
      routes: {
        purchases: {
          body: {
            data: unpaidPurchase({ expires_at: "2026-11-17T11:00:00.000Z" }),
          },
        },
      },
    });

    const result = await read(ctx);

    expect(result.paymentStage).toBe("unpaid");
    expect(result.payBy).toBe("2026-11-17T11:00:00.000Z");
  });
});

describe("eventsRouter.get sessions", () => {
  it.each([
    [false, false],
    [true, true],
    [null, true],
    [undefined, true],
  ])("reads sales_open %p as salesOpen %p", async (salesOpen, expected) => {
    const { ctx } = setup({
      routes: {
        sessions: {
          body: {
            data: {
              event: "evt-1",
              items: [session({ sales_open: salesOpen })],
            },
          },
        },
      },
    });

    const result = await call(
      eventsRouter.get,
      { id: "evt-1" },
      { context: ctx }
    );

    expect(result.sessions[0]?.salesOpen).toBe(expected);
  });

  it("returns each date's own timezone, or null", async () => {
    const { ctx } = setup({
      routes: {
        sessions: {
          body: {
            data: {
              event: "evt-1",
              items: [session(), session({ timezone: undefined })],
            },
          },
        },
      },
    });

    const result = await call(
      eventsRouter.get,
      { id: "evt-1" },
      { context: ctx }
    );

    expect(result.sessions.map((entry) => entry.timezone)).toEqual([
      "Africa/Lagos",
      null,
    ]);
  });
});

describe("errors that leave the events procedures", () => {
  useNewBuyerPerTest();

  const fresh = {
    body: checkoutResponse("ref-1", "2026-11-17T10:10:00.000Z"),
  };
  type Ctx = ReturnType<typeof setup>["ctx"];

  // sentryMiddleware reports exactly the error these calls reject with.
  for (const { title, orders, refuse, act } of [
    {
      title: "checkout when the order cannot be created",
      orders: () => [],
      refuse: "create",
      act: (ctx: Ctx) => call(eventsRouter.checkout, INPUT, { context: ctx }),
    },
    {
      title: "checkout when the first link cannot be stored",
      orders: () => [],
      refuse: "update",
      act: (ctx: Ctx) => call(eventsRouter.checkout, INPUT, { context: ctx }),
    },
    {
      title: "resume when the link cannot be stored",
      orders: () => [lapsedOrder()],
      refuse: "update",
      act: (ctx: Ctx) =>
        call(eventsRouter.resume, { reference: "ref-1" }, { context: ctx }),
    },
    {
      title: "order when the refresh cannot be stored",
      orders: () => [lapsedOrder()],
      refuse: "update",
      act: (ctx: Ctx) =>
        call(eventsRouter.order, { reference: "ref-1" }, { context: ctx }),
    },
  ] as const) {
    it(`carry no buyer data from ${title}`, async () => {
      const { ctx, payload } = setup({
        orders: orders(),
        routes: {
          checkouts: fresh,
          purchases: { body: { data: purchase() } },
        },
      });
      payload[refuse] = async () => {
        throw databaseError();
      };

      const error = await expectError(act(ctx));

      expect(error.message).toBe("Ticket order write failed");
      expect(quotedBuyerData(error)).toEqual([]);
    });
  }

  it("logs a failed Shows read without the message Shows sent", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const { ctx } = setup({
        orders: [lapsedOrder()],
        routes: {
          purchases: {
            status: 422,
            body: {
              error: { code: "invalid_input", message: "ada@test.dev refused" },
            },
          },
        },
      });

      await call(eventsRouter.order, { reference: "ref-1" }, { context: ctx });

      expect(warn).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(warn.mock.calls)).toContain("invalid_input");
      expect(quotedBuyerData(warn.mock.calls)).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("replaying a checkout made under another configuration", () => {
  useNewBuyerPerTest();

  const FIRST_ORIGIN = "https://old.staging.test";
  const FIRST_RETURN_URL = `${FIRST_ORIGIN}/events/return`;
  const FIRST = {
    checkoutOrigin: FIRST_ORIGIN,
    checkoutReturnUrl: FIRST_RETURN_URL,
  };
  const FRESH = checkoutResponse("ref-1", "2026-11-17T10:10:00.000Z");
  const unanswered = (overrides: Doc = {}) =>
    lapsedOrder({
      reference: undefined,
      checkoutUrl: undefined,
      checkoutExpiresAt: undefined,
      createdAt: "2026-11-17T09:55:00.000Z",
      ...overrides,
    });
  const sentUrls = (calls: Recorded[]) =>
    postsIn(calls).map((post) => {
      const body = JSON.parse(String(post.body));
      return { origin: body.origin, return_url: body.return_url };
    });
  const firstUrls = { origin: FIRST_ORIGIN, return_url: FIRST_RETURN_URL };
  const currentUrls = { origin: ORIGIN, return_url: RETURN_URL };

  it("stores both URLs on a new order before calling Shows", async () => {
    const atPost: unknown[] = [];
    const { ctx } = setup({
      routes: { checkouts: { body: CHECKOUT_RESPONSE } },
      onFetch: (entry, fake) => {
        if (entry.method !== "POST") {
          return;
        }
        const row = fake.docs("ticket-orders")[0];
        atPost.push({
          checkoutOrigin: row?.checkoutOrigin,
          checkoutReturnUrl: row?.checkoutReturnUrl,
        });
      },
    });

    await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(atPost).toEqual([
      { checkoutOrigin: ORIGIN, checkoutReturnUrl: RETURN_URL },
    ]);
  });

  it("resumes with the stored URLs", async () => {
    const { calls, ctx } = setup({
      orders: [lapsedOrder(FIRST)],
      routes: { checkouts: { body: FRESH } },
    });

    await call(eventsRouter.resume, { reference: "ref-1" }, { context: ctx });

    expect(sentUrls(calls)).toEqual([firstUrls]);
  });

  it("renews an expired link with the stored URLs and returns them", async () => {
    const { calls, ctx } = setup({
      orders: [lapsedOrder(FIRST)],
      routes: {
        purchases: { body: { data: unpaidPurchase() } },
        checkouts: { body: FRESH },
      },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(sentUrls(calls)).toEqual([firstUrls]);
    expect(result.returnUrl).toBe(FIRST_RETURN_URL);
  });

  it("retries an unanswered order with the stored URLs and returns them", async () => {
    const { calls, ctx, payload } = setup({
      orders: [unanswered(FIRST)],
      routes: { checkouts: { body: CHECKOUT_RESPONSE } },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(payload.docs("ticket-orders")).toHaveLength(1);
    expect(sentUrls(calls)).toEqual([firstUrls]);
    expect(result.returnUrl).toBe(FIRST_RETURN_URL);
  });

  it("returns the stored return URL with a live link", async () => {
    const { ctx } = setup({
      orders: [
        lapsedOrder({
          ...FIRST,
          createdAt: "2026-11-17T09:55:00.000Z",
          checkoutExpiresAt: "2026-11-17T10:05:00.000Z",
        }),
      ],
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(result.returnUrl).toBe(FIRST_RETURN_URL);
  });

  it("uses the current URLs for an order that stored none", async () => {
    const { calls, ctx } = setup({
      orders: [unanswered({ checkoutOrigin: null, checkoutReturnUrl: null })],
      routes: { checkouts: { body: CHECKOUT_RESPONSE } },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(sentUrls(calls)).toEqual([currentUrls]);
    expect(result.returnUrl).toBe(RETURN_URL);
  });

  const CONFLICT = {
    status: 409,
    body: { error: { code: "idempotency_conflict", message: "differs" } },
  };

  it("leaves the order alone when resume meets an idempotency conflict", async () => {
    const before = lapsedOrder();
    const { ctx, payload } = setup({
      orders: [{ ...before }],
      routes: { checkouts: CONFLICT },
    });

    const error = await expectError(
      call(eventsRouter.resume, { reference: "ref-1" }, { context: ctx })
    );

    expect(error.code).toBe("INTERNAL_SERVER_ERROR");
    expect(payload.docs("ticket-orders")).toEqual([before]);
  });

  it("hands back the stored link when reuse meets an idempotency conflict", async () => {
    const { ctx, payload } = setup({
      orders: [lapsedOrder()],
      routes: {
        purchases: { body: { data: unpaidPurchase() } },
        checkouts: CONFLICT,
      },
    });

    const result = await call(eventsRouter.checkout, INPUT, { context: ctx });

    expect(result).toMatchObject({
      reference: "ref-1",
      checkoutUrl: "https://pay.test/ref-1",
      reused: true,
    });
    expect(payload.docs("ticket-orders")).toHaveLength(1);
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "pending",
      checkoutUrl: "https://pay.test/ref-1",
    });
  });
});

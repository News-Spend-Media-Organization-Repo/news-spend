import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  setSystemTime,
} from "bun:test";
import { call } from "@orpc/server";

import {
  createFakePayload,
  type Doc,
  expectError,
  matchesWhere,
  mockContext,
} from "../../test-utils";
import { eventsRouter } from "./index";

/** Frozen clock: "ended" is judged against this. */
const NOW = new Date("2026-11-17T10:00:00.000Z");
const HOUR_MS = 60 * 60 * 1000;

let userId = "lister-0";
let users = 0;

beforeEach(() => {
  setSystemTime(NOW);
  // The list limit is per user and the clock is frozen.
  users += 1;
  userId = `lister-${users}`;
});

afterEach(() => {
  setSystemTime();
});

function hours(offset: number): string {
  return new Date(NOW.getTime() + offset * HOUR_MS).toISOString();
}

/** A paid order whose event is tomorrow; `id` doubles as its reference. */
function row(id: string, overrides: Doc = {}): Doc {
  return {
    id,
    user: userId,
    reference: id,
    state: "paid",
    eventId: "evt-1",
    sessionAt: hours(24),
    eventEndsAt: hours(27),
    items: [{ type: "tier-1", quantity: 1, unitPriceMinor: 500_000 }],
    amountMinor: 500_000,
    createdAt: hours(-48),
    ...overrides,
  };
}

/** No Shows at all: the list must work from our own rows. */
function setup(orders: Doc[], user: Record<string, unknown> = {}) {
  const payload = createFakePayload({
    collections: { "ticket-orders": orders },
  });
  const ctx = mockContext({
    payload,
    user: { id: userId, isAnonymous: false, ...user } as never,
  });
  const list = (input: { when: "upcoming" | "past"; page?: number | null }) =>
    call(eventsRouter.orders, input, { context: ctx });
  const references = async (when: "upcoming" | "past") =>
    (await list({ when })).data.map((order) => order.reference);
  return { list, payload, references };
}

describe("eventsRouter.orders", () => {
  it("puts live orders that have not ended in upcoming, soonest first", async () => {
    const { references } = setup([
      row("later", { sessionAt: hours(72), eventEndsAt: hours(75) }),
      row("expired", { state: "expired" }),
      row("sooner", { state: "pending" }),
      row("running", { sessionAt: hours(-1), eventEndsAt: hours(1) }),
    ]);

    expect(await references("upcoming")).toEqual([
      "running",
      "sooner",
      "later",
    ]);
    expect(await references("past")).toEqual(["expired"]);
  });

  it("puts everything else in past, newest first", async () => {
    const { references } = setup([
      row("ended", {
        sessionAt: hours(-5),
        eventEndsAt: hours(-2),
        createdAt: hours(-90),
      }),
      row("expired", { state: "expired", createdAt: hours(-10) }),
      row("failed", { state: "failed", createdAt: hours(-30) }),
      row("cancelled", { state: "cancelled", createdAt: hours(-20) }),
      row("refunded", { state: "refunded", createdAt: hours(-40) }),
    ]);

    expect(await references("past")).toEqual([
      "expired",
      "cancelled",
      "failed",
      "refunded",
      "ended",
    ]);
    expect(await references("upcoming")).toEqual([]);
  });

  it("lists every order in exactly one of the two", async () => {
    const states = [
      "pending",
      "paid",
      "expired",
      "cancelled",
      "refunded",
      "failed",
      null,
    ];
    // Ends before, at and after now, plus each way the times can be missing.
    const times = [-48, -24, -23, 0, 1, null];
    const orders: Doc[] = [];
    for (const state of states) {
      for (const endsAt of times) {
        for (const sessionAt of times) {
          for (const calledOff of [hours(-1), null]) {
            for (const paymentStage of ["unpaid", "checking", null]) {
              orders.push(
                row(
                  `${state}:${endsAt}:${sessionAt}:${calledOff}:${paymentStage}`,
                  {
                    state,
                    eventEndsAt: endsAt === null ? null : hours(endsAt),
                    sessionAt: sessionAt === null ? null : hours(sessionAt),
                    eventCancelledAt: calledOff,
                    paymentStage,
                  }
                )
              );
            }
          }
        }
      }
    }
    const { list, payload } = setup(orders);
    await list({ when: "upcoming" });
    await list({ when: "past" });
    // Too many rows to page through, so the two queries are applied directly.
    const [upcoming, past] = payload.calls
      .filter((entry) => entry.collection === "ticket-orders")
      .map((entry) => entry.args.where);

    const misplaced = orders.filter(
      (order) => matchesWhere(order, upcoming) === matchesWhere(order, past)
    );

    expect(misplaced.map((order) => order.id)).toEqual([]);
  });

  it("moves a called-off order that can no longer be paid to past", async () => {
    const calledOff = { eventCancelledAt: hours(-1) };
    const { references } = setup([
      row("unpaid", {
        ...calledOff,
        state: "pending",
        paymentStage: "unpaid",
      }),
      row("unpaid-no-state", {
        ...calledOff,
        state: null,
        paymentStage: "unpaid",
        createdAt: hours(-72),
      }),
      row("checking", {
        ...calledOff,
        state: "pending",
        paymentStage: "checking",
      }),
      row("unheard", { ...calledOff, state: "pending" }),
      row("paid", { ...calledOff, paymentStage: "unpaid" }),
      row("still-on", { state: "pending", paymentStage: "unpaid" }),
    ]);

    expect(await references("upcoming")).toEqual([
      "checking",
      "paid",
      "still-on",
      "unheard",
    ]);
    expect(await references("past")).toEqual(["unpaid", "unpaid-no-state"]);
  });

  it("ends an event with no end time 24 hours after it starts", async () => {
    const { references } = setup([
      row("over", { sessionAt: hours(-24), eventEndsAt: null }),
      row("on", { sessionAt: hours(-23), eventEndsAt: undefined }),
    ]);

    expect(await references("upcoming")).toEqual(["on"]);
    expect(await references("past")).toEqual(["over"]);
  });

  it("keeps an order with no times at all in upcoming, sorted last", async () => {
    const { references } = setup([
      row("undated", { sessionAt: null, eventEndsAt: null }),
      row("dated", { sessionAt: hours(500), eventEndsAt: hours(503) }),
    ]);

    expect(await references("upcoming")).toEqual(["dated", "undated"]);
    expect(await references("past")).toEqual([]);
  });

  it("never lists a row Shows gave no reference", async () => {
    const { references } = setup([
      row("none", { reference: null }),
      row("absent", { reference: undefined, state: "failed" }),
      row("empty", { reference: "" }),
    ]);

    expect(await references("upcoming")).toEqual([]);
    expect(await references("past")).toEqual([]);
  });

  it("never lists another user's orders", async () => {
    const { references } = setup([
      row("mine"),
      row("theirs", { user: "someone-else" }),
      row("theirs-past", { user: "someone-else", state: "expired" }),
      row("orphan", { user: null }),
    ]);

    expect(await references("upcoming")).toEqual(["mine"]);
    expect(await references("past")).toEqual([]);
  });

  it("refuses a guest", async () => {
    const { list } = setup([row("mine")], { isAnonymous: true });

    const error = await expectError(list({ when: "upcoming" }));

    expect(error.code).toBe("FORBIDDEN");
  });

  it("returns 20 a page", async () => {
    // Every row shares its times, so only the tie-breaker orders them.
    const ids = Array.from(
      { length: 21 },
      (_, index) => `order-${String(index).padStart(2, "0")}`
    );
    const { list } = setup([...ids].reverse().map((id) => row(id)));

    const first = await list({ when: "upcoming" });
    const second = await list({ when: "upcoming", page: 2 });

    expect(first.data.map((order) => order.reference)).toEqual(
      ids.slice(0, 20)
    );
    expect(first.nextPage).toBe(2);
    expect(second.data.map((order) => order.reference)).toEqual(ids.slice(20));
    expect(second.nextPage).toBeNull();
  });

  it("reads a null page, as the persisted query cache sends it, as the first", async () => {
    const { list } = setup([row("mine")]);

    const result = await list({ when: "upcoming", page: null });

    expect(result.data).toHaveLength(1);
  });

  it("reads only: nothing is settled or written", async () => {
    const { list, payload } = setup([row("waiting", { state: "pending" })]);

    await list({ when: "upcoming" });

    expect(
      payload.calls
        .filter((entry) => entry.collection === "ticket-orders")
        .map((entry) => entry.op)
    ).toEqual(["find"]);
  });

  it("returns null for what an old order never stored", async () => {
    const { list } = setup([row("old", { eventEndsAt: undefined })]);

    const [order] = (await list({ when: "upcoming" })).data;

    expect(order).toMatchObject({
      paymentStage: null,
      payBy: null,
      eventCancelled: false,
      venue: null,
      address: null,
      imageUrl: null,
      endsAt: null,
      timezone: null,
      pointsReversed: 0,
      items: [
        { type: "tier-1", name: null, quantity: 1, unitPriceMinor: 500_000 },
      ],
    });
  });

  it("returns what the ticket stored about its event", async () => {
    const { list } = setup([
      row("new", {
        eventVenue: "Eko Centre",
        eventAddress: "1 Marina",
        eventImageUrl: "https://img.test/a.jpg",
        eventTimezone: "Africa/Lagos",
        pointsReversed: 40,
        // Stored while pending; neither means anything once paid.
        paymentStage: "unpaid",
        purchaseExpiresAt: hours(1),
        items: [
          {
            type: "tier-1",
            name: "Regular",
            quantity: 1,
            unitPriceMinor: 500_000,
          },
        ],
      }),
    ]);

    const [order] = (await list({ when: "upcoming" })).data;

    expect(order).toMatchObject({
      paymentStage: null,
      payBy: null,
      venue: "Eko Centre",
      address: "1 Marina",
      imageUrl: "https://img.test/a.jpg",
      endsAt: hours(27),
      timezone: "Africa/Lagos",
      pointsReversed: 40,
      items: [{ name: "Regular" }],
    });
  });

  it("says where a pending order's payment stands and when it closes", async () => {
    const { list } = setup([
      row("unpaid", {
        state: "pending",
        paymentStage: "unpaid",
        purchaseExpiresAt: hours(1),
        sessionAt: hours(1),
      }),
      row("unknown", { state: "pending", sessionAt: hours(2) }),
    ]);

    const result = await list({ when: "upcoming" });

    expect(
      result.data.map(({ paymentStage, payBy }) => ({ paymentStage, payBy }))
    ).toEqual([
      { paymentStage: "unpaid", payBy: hours(1) },
      // Only say "not paid" when Shows said so.
      { paymentStage: "checking", payBy: null },
    ]);
  });

  it("says when a cancellation was the event's, and what was refunded", async () => {
    const { list } = setup([
      row("called-off", {
        state: "cancelled",
        eventCancelledAt: hours(-1),
        refundedMinor: 500_000,
      }),
    ]);

    const [order] = (await list({ when: "past" })).data;

    expect(order).toMatchObject({
      state: "cancelled",
      eventCancelled: true,
      refundedMinor: 500_000,
    });
  });

  it("returns no buyer details, keys or payment link", async () => {
    const { list } = setup([
      row("mine", {
        // A link the order screen would offer: unpaid and not yet expired.
        state: "pending",
        checkoutExpiresAt: hours(1),
        buyer: { name: "Ada Obi", email: "ada@test.dev" },
        idempotencyKey: "key-1",
        clientRef: "client-1",
        checkoutUrl: "https://pay.test/mine",
      }),
    ]);

    const result = await list({ when: "upcoming" });
    const text = JSON.stringify(result);

    expect(result.data.map((order) => order.resumeCheckout)).toEqual([null]);

    expect(text).not.toContain("ada@test.dev");
    expect(text).not.toContain("key-1");
    expect(text).not.toContain("client-1");
    expect(text).not.toContain("pay.test");
  });
});

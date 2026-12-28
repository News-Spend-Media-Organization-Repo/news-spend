import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  setSystemTime,
} from "bun:test";

import type { ShowsConfig } from "../lib/shows/config";
import {
  createFakePayload,
  databaseError,
  quotedBuyerData,
} from "../test-utils";
import { reconcileTicketOrders } from "./ticketOrders";

/**
 * The reconciliation job is the safety net for a lost webhook, or for a crash
 * between storing `paid` and awarding points. It reads Shows, then hands the
 * report to `applyOrderState` — it never writes the state itself.
 */

const NOW = new Date("2026-11-17T12:00:00.000Z");
const OLD = new Date(NOW.getTime() - 5 * 60_000).toISOString();

function order(overrides: Record<string, unknown> = {}) {
  return {
    id: "order-1",
    user: "user-1",
    reference: "ref_1",
    state: "pending",
    eventId: "event-1",
    eventName: "Lagos Live",
    amountMinor: 850_000,
    refundedMinor: 0,
    pointsAwarded: 0,
    pointsReversed: 0,
    createdAt: OLD,
    ...overrides,
  };
}

/** Purchases carry state and the committed order reference; no amounts. */
function purchase(reference = "ref_1", state = "confirmed") {
  return {
    data: {
      reference,
      state,
      order_reference: state === "confirmed" ? "ord_1" : null,
    },
  };
}

/** The committed order carries the money, as decimal strings. */
function paidOrder(overrides: Record<string, unknown> = {}) {
  return {
    data: {
      reference: "ord_1",
      purchase: "ref_1",
      payment_state: "confirmed",
      fulfilment_state: "pending",
      refund_state: null,
      currency: "NGN",
      scale: 2,
      total_minor: "850000",
      refunded_minor: "0",
      ...overrides,
    },
  };
}

const PAID_PURCHASE = purchase();

/** A Shows config whose fetch answers from `purchases`/`orders`; no network. */
function shows(
  purchases: Record<string, unknown>,
  orders: Record<string, unknown> = { ord_1: paidOrder() }
): ShowsConfig {
  return {
    credential: "test-credential",
    origin: "https://cms.newsspend.com",
    returnUrl: "https://cms.newsspend.com/events/return",
    fetchImpl: ((input: Parameters<typeof fetch>[0]) => {
      const url = new URL(String(input));
      const reference = decodeURIComponent(url.pathname.split("/").pop() ?? "");
      const bucket = url.pathname.includes("/orders/") ? orders : purchases;
      const reply = bucket[reference];

      if (reply instanceof Error) {
        throw reply;
      }
      if (reply === undefined) {
        return Promise.resolve(
          Response.json(
            { error: { code: "not_found", message: "missing" } },
            { status: 404 }
          )
        );
      }
      return Promise.resolve(Response.json(reply));
    }) as typeof fetch,
  };
}

describe("reconcileTicketOrders", () => {
  // The per-event cap looks back 30 days from the real clock, while these rows
  // are dated from NOW. Without pinning the clock the capped rows age out of
  // the window and the cap stops applying.
  beforeEach(() => {
    setSystemTime(NOW);
  });

  afterEach(() => {
    setSystemTime();
  });

  it("moves a pending order older than 30s to paid", async () => {
    const payload = createFakePayload({
      collections: { "ticket-orders": [order()] },
    });

    const result = await reconcileTicketOrders(payload as never, {
      now: NOW,
      shows: shows({ ref_1: PAID_PURCHASE }),
    });

    expect(result).toEqual({ checked: 1, changed: 1, failed: 0 });
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "paid",
      pointsAwarded: 250,
    });
  });

  it("checks a pending order whose last sync is old even when it is new", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [
          order({
            createdAt: new Date(NOW.getTime() - 5000).toISOString(),
            lastSyncedAt: new Date(NOW.getTime() - 60_000).toISOString(),
          }),
        ],
      },
    });

    const result = await reconcileTicketOrders(payload as never, {
      now: NOW,
      shows: shows({ ref_1: PAID_PURCHASE }),
    });

    expect(result).toEqual({ checked: 1, changed: 1, failed: 0 });
  });

  it("skips a fresh pending order", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [
          order({ createdAt: new Date(NOW.getTime() - 10_000).toISOString() }),
        ],
      },
    });

    const result = await reconcileTicketOrders(payload as never, {
      now: NOW,
      shows: shows({ ref_1: PAID_PURCHASE }),
    });

    expect(result).toEqual({ checked: 0, changed: 0, failed: 0 });
    expect(payload.docs("ticket-orders")[0]?.state).toBe("pending");
  });

  it("skips an abandoned checkout with no reference", async () => {
    const payload = createFakePayload({
      collections: { "ticket-orders": [order({ reference: null })] },
    });

    const result = await reconcileTicketOrders(payload as never, {
      now: NOW,
      shows: shows({}),
    });

    expect(result).toEqual({ checked: 0, changed: 0, failed: 0 });
  });

  it("skips an order beyond the 72 hour window", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [
          order({
            createdAt: new Date(NOW.getTime() - 73 * 3_600_000).toISOString(),
          }),
        ],
      },
    });

    const result = await reconcileTicketOrders(payload as never, {
      now: NOW,
      shows: shows({ ref_1: PAID_PURCHASE }),
    });

    expect(result).toEqual({ checked: 0, changed: 0, failed: 0 });
    expect(payload.docs("ticket-orders")[0]?.state).toBe("pending");
  });

  it("awards a paid order that has no points yet", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [order({ state: "paid", pointsAwarded: 0 })],
      },
    });

    const result = await reconcileTicketOrders(payload as never, {
      now: NOW,
      shows: shows({ ref_1: PAID_PURCHASE }),
    });

    expect(result).toEqual({ checked: 1, changed: 0, failed: 0 });
    expect(
      payload.docs("activities").filter((row) => row.action === "eventTicket")
    ).toHaveLength(1);
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "paid",
      pointsAwarded: 250,
    });
  });

  it("counts a failed read and keeps going", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [
          order({
            id: "order-1",
            reference: "ref_1",
            createdAt: new Date(NOW.getTime() - 10 * 60_000).toISOString(),
          }),
          order({
            id: "order-2",
            reference: "ref_2",
            createdAt: new Date(NOW.getTime() - 5 * 60_000).toISOString(),
          }),
        ],
      },
    });

    const result = await reconcileTicketOrders(payload as never, {
      now: NOW,
      shows: shows({
        ref_1: new Error("Shows is down"),
        ref_2: purchase("ref_2"),
      }),
    });

    expect(result).toEqual({ checked: 2, changed: 1, failed: 1 });
    expect(
      payload.docs("ticket-orders").find((row) => row.reference === "ref_2")
    ).toMatchObject({ state: "paid", pointsAwarded: 250 });
  });

  it("changes nothing on a second run", async () => {
    const payload = createFakePayload({
      collections: { "ticket-orders": [order()] },
    });
    const options = {
      now: NOW,
      shows: shows({ ref_1: PAID_PURCHASE }),
    };

    const first = await reconcileTicketOrders(payload as never, options);
    const second = await reconcileTicketOrders(payload as never, options);

    expect(first).toEqual({ checked: 1, changed: 1, failed: 0 });
    expect(second).toEqual({ checked: 0, changed: 0, failed: 0 });
    expect(
      payload.docs("activities").filter((row) => row.action === "eventTicket")
    ).toHaveLength(1);
    expect(payload.docs("ticket-orders")[0]?.awardAttemptedAt).toBeTruthy();
  });

  it("does not re-select an award that was capped", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [
          order({ state: "paid", pointsAwarded: 0 }),
          order({
            id: "order-2",
            reference: "ref_2",
            state: "paid",
            pointsAwarded: 100,
            createdAt: new Date(NOW.getTime() - 6 * 60_000).toISOString(),
          }),
          order({
            id: "order-3",
            reference: "ref_3",
            state: "paid",
            pointsAwarded: 100,
            createdAt: new Date(NOW.getTime() - 7 * 60_000).toISOString(),
          }),
        ],
      },
    });
    const options = {
      now: NOW,
      shows: shows({ ref_1: PAID_PURCHASE }),
    };

    const first = await reconcileTicketOrders(payload as never, options);
    const second = await reconcileTicketOrders(payload as never, options);

    expect(first).toEqual({ checked: 1, changed: 0, failed: 0 });
    expect(second).toEqual({ checked: 0, changed: 0, failed: 0 });
    expect(payload.docs("activities")).toHaveLength(0);
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      pointsAwarded: 0,
    });
  });

  for (const op of ["update", "findByID"] as const) {
    it(`counts a failed ${op} and logs only its code`, async () => {
      const payload = createFakePayload({
        collections: { "ticket-orders": [order()] },
      });
      payload[op] = async () => {
        throw databaseError();
      };
      const logged: unknown[] = [];
      payload.logger.error = (...args: unknown[]) => {
        logged.push(args);
      };

      const result = await reconcileTicketOrders(payload as never, {
        now: NOW,
        shows: shows({ ref_1: PAID_PURCHASE }),
      });

      expect(result).toEqual({ checked: 1, changed: 0, failed: 1 });
      expect(JSON.stringify(logged)).toContain("ref_1");
      expect(JSON.stringify(logged)).toContain("40001");
      expect(quotedBuyerData(logged)).toEqual([]);
    });
  }

  it("re-selects a row whose award attempt threw", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [order({ state: "paid", pointsAwarded: 0 })],
      },
    });
    const create = payload.create.bind(payload);
    payload.create = (args) => {
      if (args.collection === "activities") {
        throw new Error("activities write failed");
      }
      return create(args);
    };
    const options = {
      now: NOW,
      shows: shows({ ref_1: PAID_PURCHASE }),
    };

    const first = await reconcileTicketOrders(payload as never, options);
    expect(first).toEqual({ checked: 1, changed: 0, failed: 1 });
    expect(payload.docs("ticket-orders")[0]?.awardAttemptedAt).toBeUndefined();

    const second = await reconcileTicketOrders(payload as never, options);
    expect(second).toEqual({ checked: 1, changed: 0, failed: 1 });
  });

  it("reverses a partial refund when a pending order reads back paid", async () => {
    const payload = createFakePayload({
      collections: { "ticket-orders": [order()] },
    });

    const result = await reconcileTicketOrders(payload as never, {
      now: NOW,
      shows: shows(
        { ref_1: PAID_PURCHASE },
        {
          ord_1: paidOrder({
            refund_state: "completed",
            refunded_minor: "425000",
          }),
        }
      ),
    });

    expect(result).toEqual({ checked: 1, changed: 1, failed: 0 });
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "paid",
      amountMinor: 850_000,
      refundedMinor: 425_000,
      pointsAwarded: 250,
      pointsReversed: 125,
    });
    expect(
      payload.docs("activities").filter((row) => row.action === "pointReversal")
    ).toHaveLength(1);
  });

  it("leaves an unknown purchase state pending and stamps lastSyncedAt", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [order({ state: "pending", pointsAwarded: 0 })],
      },
    });

    const result = await reconcileTicketOrders(payload as never, {
      now: NOW,
      shows: shows({ ref_1: purchase("ref_1", "processing") }),
    });

    expect(result).toEqual({ checked: 1, changed: 0, failed: 0 });
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "pending",
    });
    expect(typeof payload.docs("ticket-orders")[0]?.lastSyncedAt).toBe(
      "string"
    );
  });

  it("rotates the 50-row window so a newer order is reached on the second run", async () => {
    const older = Array.from({ length: 60 }, (_, index) =>
      order({
        id: `pending-${index}`,
        reference: `pending-${index}`,
        createdAt: new Date(
          NOW.getTime() - (index + 10) * 60_000
        ).toISOString(),
      })
    );
    const newer = order({
      id: "newer",
      reference: "newer",
      createdAt: new Date(NOW.getTime() - 5 * 60_000).toISOString(),
    });
    const payload = createFakePayload({
      collections: { "ticket-orders": [...older, newer] },
    });

    const purchases: Record<string, unknown> = {};
    for (const row of older) {
      purchases[String(row.reference)] = purchase(
        String(row.reference),
        "ready"
      );
    }
    purchases.newer = purchase("newer");
    const options = { now: NOW, shows: shows(purchases) };

    const first = await reconcileTicketOrders(payload as never, options);
    expect(first.checked).toBe(50);
    expect(
      payload.docs("ticket-orders").find((row) => row.reference === "newer")
        ?.state
    ).toBe("pending");

    const second = await reconcileTicketOrders(payload as never, options);

    // The 60th older row and the newer one, which the first run's window never
    // reached because a pending read used to leave `lastSyncedAt` untouched.
    expect(second.checked).toBe(11);
    expect(
      payload.docs("ticket-orders").find((row) => row.reference === "newer")
    ).toMatchObject({ state: "paid", pointsAwarded: 250 });
  });

  it("still recovers paid rows when 50 stale pending rows are older", async () => {
    const pending = Array.from({ length: 50 }, (_, index) =>
      order({
        id: `pending-${index}`,
        reference: `pending-${index}`,
        createdAt: new Date(
          NOW.getTime() - (index + 10) * 60_000
        ).toISOString(),
      })
    );
    const paid = order({
      id: "paid-1",
      reference: "paid-1",
      state: "paid",
      pointsAwarded: 0,
      createdAt: new Date(NOW.getTime() - 5 * 60_000).toISOString(),
    });
    const payload = createFakePayload({
      collections: { "ticket-orders": [...pending, paid] },
    });

    const purchases: Record<string, unknown> = {};
    for (const row of pending) {
      purchases[String(row.reference)] = purchase(
        String(row.reference),
        "ready"
      );
    }
    purchases["paid-1"] = purchase("paid-1");

    const result = await reconcileTicketOrders(payload as never, {
      now: NOW,
      shows: shows(purchases),
    });

    expect(result.checked).toBe(50);
    expect(result.failed).toBe(0);
    expect(
      payload.docs("ticket-orders").find((row) => row.reference === "paid-1")
    ).toMatchObject({ state: "paid", pointsAwarded: 250 });
  });

  it("pays an expired order inside 72 hours that Shows now reports paid", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [
          order({
            state: "expired",
            createdAt: new Date(NOW.getTime() - 71 * 3_600_000).toISOString(),
          }),
        ],
      },
    });
    const options = { now: NOW, shows: shows({ ref_1: PAID_PURCHASE }) };

    const first = await reconcileTicketOrders(payload as never, options);
    const second = await reconcileTicketOrders(payload as never, options);

    expect(first).toEqual({ checked: 1, changed: 1, failed: 0 });
    expect(second).toEqual({ checked: 0, changed: 0, failed: 0 });
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "paid",
      pointsAwarded: 250,
    });
    expect(payload.docs("activities")).toHaveLength(1);
  });

  it("does not read an expired order older than 72 hours", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [
          order({
            state: "expired",
            createdAt: new Date(NOW.getTime() - 73 * 3_600_000).toISOString(),
          }),
        ],
      },
    });

    const result = await reconcileTicketOrders(payload as never, {
      now: NOW,
      shows: shows({ ref_1: PAID_PURCHASE }),
    });

    expect(result).toEqual({ checked: 0, changed: 0, failed: 0 });
    expect(payload.docs("ticket-orders")[0]?.state).toBe("expired");
  });

  it("does not re-read an expired order it has just checked", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [
          order({
            state: "expired",
            lastSyncedAt: new Date(NOW.getTime() - 10_000).toISOString(),
          }),
        ],
      },
    });

    const result = await reconcileTicketOrders(payload as never, {
      now: NOW,
      shows: shows({ ref_1: PAID_PURCHASE }),
    });

    expect(result.checked).toBe(0);
  });

  /** A Shows where nothing is paid, recording which purchases are read. */
  function readOrder() {
    const reads: string[] = [];
    const config = shows({});
    config.fetchImpl = ((input: Parameters<typeof fetch>[0]) => {
      const reference = String(input).split("/").pop() ?? "";
      reads.push(reference);
      const state = reference.startsWith("expired") ? "expired" : "ready";
      return Promise.resolve(Response.json(purchase(reference, state)));
    }) as typeof fetch;
    return { reads, config };
  }

  function rowsOf(state: string, count: number, minutesOld: number) {
    return Array.from({ length: count }, (_, index) =>
      order({
        id: `${state}-${index}`,
        reference: `${state}-${index}`,
        state,
        createdAt: new Date(
          NOW.getTime() - (index + minutesOld) * 60_000
        ).toISOString(),
      })
    );
  }

  it("reads 50 stale pending rows before 10 older expired rows", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [
          ...rowsOf("expired", 10, 500),
          ...rowsOf("pending", 50, 10),
        ],
      },
    });
    const { reads, config } = readOrder();
    const options = { now: NOW, shows: config };

    await reconcileTicketOrders(payload as never, options);
    expect(reads).toHaveLength(50);
    expect(reads.every((reference) => reference.startsWith("pending"))).toBe(
      true
    );

    await reconcileTicketOrders(payload as never, options);
    expect(reads.slice(50)).toHaveLength(10);
    expect(
      reads.slice(50).every((reference) => reference.startsWith("expired"))
    ).toBe(true);
  });

  it("spends a shared budget on pending rows first", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [
          ...rowsOf("expired", 10, 500),
          ...rowsOf("pending", 3, 10),
        ],
      },
    });
    const { reads, config } = readOrder();

    await reconcileTicketOrders(payload as never, {
      now: NOW,
      shows: config,
      limit: 5,
    });

    expect(reads.map((reference) => reference.split("-")[0])).toEqual([
      "pending",
      "pending",
      "pending",
      "expired",
      "expired",
    ]);
  });

  it.each([
    ["pending", 60, 2],
    ["expired", 120, 3],
  ])("reaches every %s row over runs 15 minutes apart", async (state, count, runs) => {
    const payload = createFakePayload({
      collections: { "ticket-orders": rowsOf(state, count, 10) },
    });
    const { reads, config } = readOrder();

    for (let run = 0; run < runs; run += 1) {
      const now = new Date(NOW.getTime() + run * 15 * 60_000);
      setSystemTime(now);
      await reconcileTicketOrders(payload as never, { now, shows: config });
    }

    expect(new Set(reads).size).toBe(count);
  });

  it("reads paid recovery before older pending rows", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [
          ...rowsOf("pending", 3, 100),
          ...rowsOf("paid", 1, 10),
        ],
      },
    });
    const { reads, config } = readOrder();

    await reconcileTicketOrders(payload as never, { now: NOW, shows: config });

    expect(reads).toHaveLength(4);
    expect(reads[0]).toBe("paid-0");
  });

  it("does not unpay a recovered order on one cancelled read", async () => {
    const payload = createFakePayload({
      collections: { "ticket-orders": [order({ state: "paid" })] },
    });
    let orderReads = 0;
    const config = shows({ ref_1: PAID_PURCHASE });
    const answer = config.fetchImpl as typeof fetch;
    config.fetchImpl = ((...args: Parameters<typeof fetch>) => {
      if (String(args[0]).includes("/orders/")) {
        orderReads += 1;
        if (orderReads === 1) {
          return Promise.resolve(
            Response.json(paidOrder({ payment_state: "cancelled" }))
          );
        }
      }
      return answer(...args);
    }) as typeof fetch;

    await reconcileTicketOrders(payload as never, { now: NOW, shows: config });

    expect(orderReads).toBe(2);
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "paid",
      pointsAwarded: 250,
    });
    expect(payload.docs("activities")).toHaveLength(1);
  });
});

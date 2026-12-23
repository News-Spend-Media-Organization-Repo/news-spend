import { describe, expect, it } from "bun:test";

import {
  createFakePayload,
  databaseError,
  expectError,
  quotedBuyerData,
} from "../test-utils";
import type { ShowsConfig } from "./shows/config";
import { settleFromShows } from "./shows/settle";
import {
  applyOrderState,
  closeUnsentOrder,
  pointsFor,
  recordCheckout,
  stampUnpaidEventCancelled,
  storeCheckoutLink,
} from "./ticketOrders";

/**
 * The order state machine and its Dream Points.
 *
 * The brief fixes the award at 30 points per ₦1,000 (floored to 10, at least
 * 50, at most 600) and makes the purchase reference the idempotency key, so a
 * replayed webhook can never pay twice. Refunds give back the same proportion
 * of what was paid, never more.
 */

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
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function activities(
  payload: ReturnType<typeof createFakePayload>,
  action: string
) {
  return payload.docs("activities").filter((row) => row.action === action);
}

describe("pointsFor", () => {
  it("pays nothing for nothing", () => {
    expect(pointsFor(0)).toBe(0);
    expect(pointsFor(-1)).toBe(0);
  });

  it("pays the 50-point minimum below one thousand naira", () => {
    expect(pointsFor(499)).toBe(50);
    expect(pointsFor(1000)).toBe(50);
  });

  it("pays 30 per ₦1,000, floored to ten", () => {
    // ₦8,500 → 255 raw, floored to 250.
    expect(pointsFor(850_000)).toBe(250);
  });

  it("caps at 600 points", () => {
    // ₦30,000 → 900 raw, capped.
    expect(pointsFor(3_000_000)).toBe(600);
  });
});

describe("applyOrderState", () => {
  it("awards once for a replayed paid event", async () => {
    const payload = createFakePayload({
      collections: { "ticket-orders": [order()] },
    });
    const paid = {
      reference: "ref_1",
      state: "paid" as const,
      orderVersion: "1",
    };

    await expect(applyOrderState(payload as never, paid)).resolves.toBe(
      "applied"
    );
    await expect(applyOrderState(payload as never, paid)).resolves.toBe(
      "ignored"
    );

    const awards = activities(payload, "eventTicket");
    expect(awards).toHaveLength(1);
    expect(awards[0]).toMatchObject({
      point: 250,
      action: "eventTicket",
      providerRef: "shows:order:ref_1",
      user: "user-1",
      description: "Lagos Live ticket",
      metadata: {
        source: "shows",
        reference: "ref_1",
        orderReference: null,
      },
    });
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "paid",
      orderVersion: "1",
      pointsAwarded: 250,
    });
  });

  it("ignores an older order version", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [order({ state: "paid", orderVersion: "10" })],
      },
    });

    await expect(
      applyOrderState(payload as never, {
        reference: "ref_1",
        state: "cancelled",
        orderVersion: "9",
      })
    ).resolves.toBe("ignored");
    expect(payload.docs("ticket-orders")[0]?.state).toBe("paid");
  });

  it("compares versions numerically, not as strings", async () => {
    const payload = createFakePayload({
      collections: { "ticket-orders": [order()] },
    });

    await applyOrderState(payload as never, {
      reference: "ref_1",
      state: "expired",
      orderVersion: "9",
    });
    await applyOrderState(payload as never, {
      reference: "ref_1",
      state: "paid",
      orderVersion: "10",
    });

    // A string compare would put "9" after "10" and leave the row expired.
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "paid",
      orderVersion: "10",
    });
  });

  it("reverses proportionally on two partial refunds without exceeding the award", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [order({ state: "paid", pointsAwarded: 250 })],
      },
    });

    await applyOrderState(payload as never, {
      reference: "ref_1",
      state: "refunded",
      refundId: "refund-1",
      refundedMinor: 425_000,
      orderVersion: "1",
    });
    await applyOrderState(payload as never, {
      reference: "ref_1",
      state: "refunded",
      refundId: "refund-2",
      refundedMinor: 850_000,
      orderVersion: "2",
    });
    // A later, larger-looking refund cannot reverse more than the award.
    await applyOrderState(payload as never, {
      reference: "ref_1",
      state: "refunded",
      refundId: "refund-3",
      refundedMinor: 1_700_000,
      orderVersion: "3",
    });

    const reversals = activities(payload, "pointReversal");
    expect(reversals.map((row) => row.point)).toEqual([-125, -125]);
    expect(reversals[0]?.providerRef).toBe("shows:refund:ref_1:refund-1");
    expect(reversals[1]?.providerRef).toBe("shows:refund:ref_1:refund-2");
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      pointsReversed: 250,
    });
  });

  it("writes a delta reversal when one refund id grows", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [order({ state: "paid", pointsAwarded: 250 })],
      },
    });
    const refund = (refundedMinor: number) => ({
      reference: "ref_1",
      state: "refunded" as const,
      refundId: "refund-1",
      refundedMinor,
    });

    await applyOrderState(payload as never, refund(425_000));
    await applyOrderState(payload as never, refund(850_000));

    const reversals = activities(payload, "pointReversal");
    expect(reversals.map((row) => row.point)).toEqual([-125, -125]);
    expect(reversals.map((row) => row.providerRef)).toEqual([
      "shows:refund:ref_1:refund-1",
      "shows:refund:ref_1:refund-1:250",
    ]);
    // The ledger must give back exactly what was awarded, no more and no less.
    expect(
      reversals.reduce((total, row) => total - Number(row.point ?? 0), 0)
    ).toBe(250);
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      refundedMinor: 850_000,
      pointsReversed: 250,
    });
  });

  it("does not award when a refund arrived before paid", async () => {
    const payload = createFakePayload({
      collections: { "ticket-orders": [order()] },
    });

    await applyOrderState(payload as never, {
      reference: "ref_1",
      state: "refunded",
      refundId: "refund-1",
      refundedMinor: 850_000,
      orderVersion: "1",
    });
    await applyOrderState(payload as never, {
      reference: "ref_1",
      state: "paid",
      orderVersion: "1",
    });

    expect(activities(payload, "eventTicket")).toHaveLength(0);
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      // A fully refunded order must not read as paid after a late transition.
      state: "refunded",
      pointsAwarded: 0,
      refundedMinor: 850_000,
    });
  });

  it("reverses a pre-award partial refund once the paid event lands", async () => {
    const payload = createFakePayload({
      collections: { "ticket-orders": [order()] },
    });

    await applyOrderState(payload as never, {
      reference: "ref_1",
      state: "refunded",
      refundId: "refund-1",
      refundedMinor: 425_000,
      orderVersion: "1",
    });
    expect(activities(payload, "pointReversal")).toHaveLength(0);

    await applyOrderState(payload as never, {
      reference: "ref_1",
      state: "paid",
      orderVersion: "1",
    });

    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "paid",
      pointsAwarded: 250,
      pointsReversed: 125,
    });
    expect(
      activities(payload, "pointReversal").map((row) => row.point)
    ).toEqual([-125]);
  });

  it("never reverses more than the points actually awarded", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [order({ amountMinor: 425_000 })],
      },
    });

    // Award 120 points at the lower total.
    await applyOrderState(payload as never, {
      reference: "ref_1",
      state: "paid",
      amountMinor: 425_000,
      orderVersion: "1",
    });
    expect(payload.docs("ticket-orders")[0]?.pointsAwarded).toBe(120);

    // A refund recorded before the total is raised takes back all 120.
    await applyOrderState(payload as never, {
      reference: "ref_1",
      state: "refunded",
      refundId: "refund-1",
      refundedMinor: 425_000,
      orderVersion: "1",
    });
    expect(payload.docs("ticket-orders")[0]?.pointsReversed).toBe(120);

    // The paid transition raises the total to 850,000. Recomputing the award
    // from 850,000 would reverse 125; it must stay at the 120 actually paid.
    await applyOrderState(payload as never, {
      reference: "ref_1",
      state: "paid",
      amountMinor: 850_000,
      orderVersion: "2",
    });

    const reversed = activities(payload, "pointReversal").reduce(
      (total, row) => total - Number(row.point ?? 0),
      0
    );
    expect(reversed).toBe(120);
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "paid",
      pointsAwarded: 120,
      pointsReversed: 120,
      amountMinor: 850_000,
    });
  });

  it("skips the award when the paid event reports its own full refund", async () => {
    const payload = createFakePayload({
      collections: { "ticket-orders": [order()] },
    });

    await expect(
      applyOrderState(payload as never, {
        reference: "ref_1",
        state: "paid",
        amountMinor: 850_000,
        refundedMinor: 850_000,
        refundId: "transition:850000",
        orderVersion: "1",
      })
    ).resolves.toBe("applied");

    // The refund total arrives with the payment: nothing may be paid, and the
    // points must not be awarded and immediately taken back.
    expect(activities(payload, "eventTicket")).toHaveLength(0);
    expect(activities(payload, "pointReversal")).toHaveLength(0);
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "refunded",
      refundedMinor: 850_000,
      pointsAwarded: 0,
    });
  });

  it("does not flip a fully refunded order back to paid", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [
          order({
            state: "refunded",
            refundedMinor: 850_000,
            pointsAwarded: 250,
            pointsReversed: 250,
          }),
        ],
      },
    });

    await expect(
      applyOrderState(payload as never, {
        reference: "ref_1",
        state: "paid",
        amountMinor: 850_000,
        orderVersion: "2",
      })
    ).resolves.toBe("applied");

    expect(activities(payload, "eventTicket")).toHaveLength(0);
    expect(activities(payload, "pointReversal")).toHaveLength(0);
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "refunded",
      pointsAwarded: 250,
      pointsReversed: 250,
    });
  });

  it("treats an unparseable order version as absent", async () => {
    const payload = createFakePayload({
      collections: { "ticket-orders": [order()] },
    });

    // Failing this would ask Shows to retry a delivery that can never pass.
    await expect(
      applyOrderState(payload as never, {
        reference: "ref_1",
        state: "paid",
        orderVersion: "v2",
      })
    ).resolves.toBe("applied");

    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "paid",
      pointsAwarded: 250,
    });
    expect(payload.docs("ticket-orders")[0]?.orderVersion).toBeUndefined();
  });

  it("does not divide by a missing order total when reversing", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [
          order({ state: "paid", amountMinor: 0, pointsAwarded: 250 }),
        ],
      },
    });

    await applyOrderState(payload as never, {
      reference: "ref_1",
      state: "refunded",
      refundId: "refund-1",
      refundedMinor: 425_000,
    });

    expect(activities(payload, "pointReversal")).toHaveLength(0);
    expect(payload.docs("ticket-orders")[0]?.pointsReversed ?? 0).toBe(0);
  });

  it("does not double-reverse a duplicate refund event", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [order({ state: "paid", pointsAwarded: 250 })],
      },
    });
    const refund = {
      reference: "ref_1",
      state: "refunded" as const,
      refundId: "refund-1",
      refundedMinor: 425_000,
      orderVersion: "1",
    };

    await applyOrderState(payload as never, refund);
    await applyOrderState(payload as never, refund);

    expect(activities(payload, "pointReversal")).toHaveLength(1);
    expect(payload.docs("ticket-orders")[0]?.pointsReversed).toBe(125);
  });

  it("stops awarding after two paid orders for the same event", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [
          order({ id: "order-a", reference: "ref_a", state: "paid" }),
          order({ id: "order-b", reference: "ref_b", state: "paid" }),
          order({ id: "order-c", reference: "ref_c" }),
        ],
      },
    });

    await applyOrderState(payload as never, {
      reference: "ref_c",
      state: "paid",
      orderVersion: "1",
    });

    expect(activities(payload, "eventTicket")).toHaveLength(0);
    expect(payload.docs("ticket-orders")[2]?.pointsAwarded).toBe(0);
  });

  it("applies two refunds that each start at version 1", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [order({ state: "paid", pointsAwarded: 250 })],
      },
    });

    await expect(
      applyOrderState(payload as never, {
        reference: "ref_1",
        state: "refunded",
        refundId: "refund-1",
        refundedMinor: 425_000,
        orderVersion: "1",
      })
    ).resolves.toBe("applied");
    await expect(
      applyOrderState(payload as never, {
        reference: "ref_1",
        state: "refunded",
        refundId: "refund-2",
        refundedMinor: 850_000,
        // Every refund aggregate has its own version 1; it must not gate.
        orderVersion: "1",
      })
    ).resolves.toBe("applied");

    const reversals = activities(payload, "pointReversal");
    expect(reversals.map((row) => row.point)).toEqual([-125, -125]);
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      refundedMinor: 850_000,
      pointsReversed: 250,
    });
  });

  it("does not regress a late older refund or reverse twice", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [
          order({
            state: "refunded",
            pointsAwarded: 250,
            pointsReversed: 250,
            refundedMinor: 850_000,
            refundVersion: "2",
          }),
        ],
        activities: [
          {
            id: "activity-1",
            user: "user-1",
            action: "eventTicket",
            point: 250,
            providerRef: "shows:order:ref_1",
          },
          {
            id: "activity-2",
            user: "user-1",
            action: "pointReversal",
            point: -125,
            providerRef: "shows:refund:ref_1:refund-1",
          },
          {
            id: "activity-3",
            user: "user-1",
            action: "pointReversal",
            point: -125,
            providerRef: "shows:refund:ref_1:refund-2",
          },
        ],
      },
    });

    await applyOrderState(payload as never, {
      reference: "ref_1",
      state: "refunded",
      refundId: "refund-old",
      refundedMinor: 425_000,
      orderVersion: "1",
    });

    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      refundedMinor: 850_000,
      pointsReversed: 250,
    });
    expect(activities(payload, "pointReversal")).toHaveLength(2);
  });

  it("prices the award from the signed amount, not the shelf price", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [order({ amountMinor: 100_000 })],
      },
    });

    await applyOrderState(payload as never, {
      reference: "ref_1",
      state: "paid",
      amountMinor: 850_000,
      orderVersion: "1",
    });

    expect(activities(payload, "eventTicket")[0]?.point).toBe(250);
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      amountMinor: 850_000,
      pointsAwarded: 250,
    });
  });

  it("reconciles a crash after the award activity was created", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [order()],
        activities: [
          {
            id: "activity-1",
            user: "user-1",
            action: "eventTicket",
            point: 250,
            providerRef: "shows:order:ref_1",
          },
        ],
      },
    });

    await applyOrderState(payload as never, {
      reference: "ref_1",
      state: "paid",
      orderVersion: "1",
    });

    expect(activities(payload, "eventTicket")).toHaveLength(1);
    expect(payload.docs("ticket-orders")[0]?.pointsAwarded).toBe(250);
  });

  it("fails for a reference it cannot resolve", async () => {
    const payload = createFakePayload();

    await expect(
      applyOrderState(payload as never, {
        reference: "ref_unknown",
        state: "paid",
      })
    ).resolves.toBe("failed");
  });
});

const EXPIRES_AT = "2026-12-23T12:30:00.000Z";

/** A Shows config answering one purchase and, when given, its order. */
function shows(
  purchase: { state: string; order_reference?: string | null },
  paymentState?: string,
  onRead?: () => void
): ShowsConfig {
  return {
    credential: "test-credential",
    origin: "https://cms.newsspend.com",
    returnUrl: "https://cms.newsspend.com/events/return",
    fetchImpl: ((input: Parameters<typeof fetch>[0]) => {
      onRead?.();
      return Promise.resolve(
        Response.json({
          data: String(input).includes("/orders/")
            ? {
                reference: "ord_1",
                purchase: "ref_1",
                payment_state: paymentState,
                refund_state: null,
                currency: "NGN",
                scale: 2,
                total_minor: "850000",
                refunded_minor: "0",
              }
            : { reference: "ref_1", expires_at: EXPIRES_AT, ...purchase },
        })
      );
    }) as typeof fetch,
  };
}

const WITH_ORDER = { state: "payment_pending", order_reference: "ord_1" };

describe("settle", () => {
  function seeded(overrides: Record<string, unknown> = {}) {
    return createFakePayload({
      collections: { "ticket-orders": [order(overrides)] },
    });
  }

  it('stores an unpaid stage for purchase "quoted" with no order', async () => {
    const payload = seeded();

    await expect(
      settleFromShows(payload as never, shows({ state: "quoted" }), "ref_1")
    ).resolves.toBe("ignored");

    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "pending",
      paymentStage: "unpaid",
      purchaseExpiresAt: EXPIRES_AT,
      lastSyncedAt: expect.any(String),
    });
    expect(payload.docs("ticket-orders")[0]?.orderReference).toBeUndefined();
  });

  it.each([
    "payment_pending",
    "confirmed",
    "completed",
  ])('stores a checking stage for purchase "%s" with no order', async (state) => {
    const payload = seeded();

    await settleFromShows(payload as never, shows({ state }), "ref_1");

    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "pending",
      paymentStage: "checking",
    });
  });

  it.each([
    "awaiting_payment",
    "manual_review",
  ])('stores a checking stage for order "%s"', async (paymentState) => {
    const payload = seeded();

    await settleFromShows(
      payload as never,
      shows(
        { state: "awaiting_checkout", order_reference: "ord_1" },
        paymentState
      ),
      "ref_1"
    );

    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "pending",
      paymentStage: "checking",
      orderReference: "ord_1",
      purchaseExpiresAt: EXPIRES_AT,
    });
  });

  it("returns an expired row to pending when Shows still reports it pending", async () => {
    const payload = seeded({ state: "expired" });

    await expect(
      settleFromShows(
        payload as never,
        shows(WITH_ORDER, "awaiting_payment"),
        "ref_1"
      )
    ).resolves.toBe("applied");

    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "pending",
      paymentStage: "checking",
      orderReference: "ord_1",
      purchaseExpiresAt: EXPIRES_AT,
    });
    expect(payload.docs("activities")).toHaveLength(0);
  });

  it.each([
    "paid",
    "cancelled",
    "refunded",
    "failed",
  ])("never moves a %s row back to pending", async (state) => {
    const payload = seeded({ state });

    await expect(
      settleFromShows(
        payload as never,
        shows(WITH_ORDER, "awaiting_payment"),
        "ref_1"
      )
    ).resolves.toBe("ignored");

    const row = payload.docs("ticket-orders")[0];
    expect(row?.state).toBe(state);
    expect(row?.paymentStage).toBeUndefined();
  });

  it("does not overwrite a payment that lands while Shows is being read", async () => {
    const payload = seeded();
    const config = shows({ state: "quoted" }, undefined, () => {
      Object.assign(payload.docs("ticket-orders")[0] ?? {}, {
        state: "paid",
        pointsAwarded: 250,
      });
    });

    await settleFromShows(payload as never, config, "ref_1");

    const row = payload.docs("ticket-orders")[0];
    expect(row).toMatchObject({ state: "paid", pointsAwarded: 250 });
    expect(row?.paymentStage).toBeUndefined();
  });

  it("does not overwrite a payment that lands between the row read and the stamp", async () => {
    for (const state of ["pending", "expired"]) {
      const payload = seeded({ state });
      const find = payload.find;
      payload.find = async (args) => {
        const result = await find(args);
        const docs = result.docs.map((doc) => ({ ...doc }));
        Object.assign(payload.docs("ticket-orders")[0] ?? {}, {
          state: "paid",
        });
        return { ...result, docs };
      };

      await expect(
        settleFromShows(payload as never, shows({ state: "quoted" }), "ref_1")
      ).resolves.toBe("ignored");

      const row = payload.docs("ticket-orders")[0];
      expect(row?.state).toBe("paid");
      expect(row?.paymentStage).toBeUndefined();
    }
  });

  it.each([
    ["paid", {}],
    ["cancelled", { eventCancelledAt: "2026-12-20T09:00:00.000Z" }],
  ])('keeps a row that became %s during a stale "expired" read', async (state, extra) => {
    const payload = seeded(extra);
    const config = shows({ state: "expired" }, undefined, () => {
      Object.assign(payload.docs("ticket-orders")[0] ?? {}, { state });
    });

    await expect(
      settleFromShows(payload as never, config, "ref_1")
    ).resolves.toBe("ignored");

    expect(payload.docs("ticket-orders")[0]?.state).toBe(state);
  });

  it("stamps an expired row Shows still reports expired", async () => {
    const old = "2026-11-17T09:00:00.000Z";
    const payload = seeded({ state: "expired", lastSyncedAt: old });

    await settleFromShows(
      payload as never,
      shows({ state: "expired" }),
      "ref_1"
    );

    const row = payload.docs("ticket-orders")[0];
    expect(row?.state).toBe("expired");
    expect(Date.parse(row?.lastSyncedAt)).toBeGreaterThan(Date.parse(old));
  });

  it("surfaces a stamp the database refused without quoting the row", async () => {
    const payload = seeded();
    payload.update = async () => ({
      docs: [],
      errors: [{ id: "order-1", message: databaseError().message }],
    });

    const error = await expectError(
      settleFromShows(payload as never, shows({ state: "quoted" }), "ref_1")
    );

    expect(error.message).toBe("Ticket order write failed");
    expect(quotedBuyerData(error)).toEqual([]);
  });

  it("fails for a purchase with no row", async () => {
    await expect(
      settleFromShows(
        createFakePayload() as never,
        shows({ state: "quoted" }),
        "ref_1"
      )
    ).resolves.toBe("failed");
  });
});

describe("applyOrderState after an event is cancelled", () => {
  const CANCELLED_AT = "2026-12-20T09:00:00.000Z";

  it("stores a late payment as cancelled and awards nothing", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [order({ eventCancelledAt: CANCELLED_AT })],
      },
    });

    await applyOrderState(payload as never, {
      reference: "ref_1",
      state: "paid",
      amountMinor: 850_000,
    });

    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "cancelled",
      eventCancelledAt: CANCELLED_AT,
      pointsAwarded: 0,
      awardAttemptedAt: expect.any(String),
    });
    expect(payload.docs("activities")).toHaveLength(0);
  });

  it("still reverses an award whose row was never stamped", async () => {
    // The activity landed but the row write after it did not.
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [order({ eventCancelledAt: CANCELLED_AT })],
        activities: [
          {
            id: "activity-1",
            user: "user-1",
            action: "eventTicket",
            point: 250,
            providerRef: "shows:order:ref_1",
          },
        ],
      },
    });

    await applyOrderState(payload as never, {
      reference: "ref_1",
      state: "paid",
      amountMinor: 850_000,
      refundedMinor: 425_000,
      refundId: "refund-1",
    });

    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "cancelled",
      pointsAwarded: 250,
      pointsReversed: 125,
    });
  });

  it("keeps a full refund that landed before the cancellation was applied", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [order({ state: "refunded", refundedMinor: 850_000 })],
      },
    });

    await applyOrderState(payload as never, {
      reference: "ref_1",
      state: "cancelled",
      eventCancelled: true,
    });

    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "refunded",
      eventCancelledAt: expect.any(String),
    });
  });

  it("does not award a capped order once its siblings are cancelled", async () => {
    // A cancellation is applied in batches, so a refund can reach this order
    // after its siblings were stamped but before it was.
    const cancelled = { state: "cancelled", eventCancelledAt: CANCELLED_AT };
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [
          order({ ...cancelled, id: "a", reference: "a", pointsAwarded: 250 }),
          order({ ...cancelled, id: "b", reference: "b", pointsAwarded: 250 }),
          order({ id: "c", reference: "c", state: "paid" }),
        ],
      },
    });

    await applyOrderState(payload as never, {
      reference: "c",
      state: "paid",
      amountMinor: 850_000,
      refundedMinor: 425_000,
      refundId: "refund-1",
    });

    expect(payload.docs("activities")).toHaveLength(0);
    expect(payload.docs("ticket-orders")[2]).toMatchObject({
      state: "paid",
      refundedMinor: 425_000,
      pointsAwarded: 0,
    });
  });
});

describe("settle: a cancelled report", () => {
  type Read = { order: string } | { purchase: string } | "down";

  /**
   * A Shows answering one full report per entry: a committed order in that
   * payment state, or a purchase with no order. `onReport` runs as each starts.
   */
  function reports(reads: Read[], onReport?: (index: number) => void) {
    let started = 0;
    const purchaseReads = () => started;
    const config = shows({ state: "confirmed" });
    config.fetchImpl = ((input: Parameters<typeof fetch>[0]) => {
      const isOrder = String(input).includes("/orders/");
      if (!isOrder) {
        onReport?.(started);
        started += 1;
      }
      const read = reads[started - 1];
      if (!read) {
        throw new Error("unexpected extra read");
      }
      if (read === "down") {
        throw new Error("Shows is down");
      }
      const data = isOrder
        ? {
            reference: "ord_1",
            purchase: "ref_1",
            payment_state: "order" in read ? read.order : null,
            refund_state: null,
            currency: "NGN",
            scale: 2,
            total_minor: "850000",
            refunded_minor: "0",
          }
        : {
            reference: "ref_1",
            state: "purchase" in read ? read.purchase : "confirmed",
            order_reference: "order" in read ? "ord_1" : null,
          };
      return Promise.resolve(Response.json({ data }));
    }) as typeof fetch;
    return { config, purchaseReads };
  }

  const AWARD = {
    id: "activity-1",
    user: "user-1",
    action: "eventTicket",
    point: 250,
    providerRef: "shows:order:ref_1",
  };

  function seeded(overrides: Record<string, unknown> = {}) {
    return createFakePayload({
      collections: {
        "ticket-orders": [
          order({ state: "paid", pointsAwarded: 250, ...overrides }),
        ],
        activities: [AWARD],
      },
    });
  }

  it.each([
    ["order", { order: "cancelled" }],
    ["purchase", { purchase: "cancelled" }],
  ] as const)("applies a %s cancellation a second read confirms", async (_label, read) => {
    const payload = seeded();
    const { config, purchaseReads } = reports([read, read]);

    await expect(
      settleFromShows(payload as never, config, "ref_1")
    ).resolves.toBe("applied");

    expect(purchaseReads()).toBe(2);
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "cancelled",
      pointsAwarded: 250,
    });
  });

  it("keeps a paid row paid when the second read says paid", async () => {
    const payload = seeded();
    const { config, purchaseReads } = reports([
      { order: "cancelled" },
      { order: "confirmed" },
    ]);

    await settleFromShows(payload as never, config, "ref_1");

    expect(purchaseReads()).toBe(2);
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "paid",
      pointsAwarded: 250,
      pointsReversed: 0,
    });
    expect(payload.docs("activities")).toEqual([AWARD]);
  });

  it.each([
    "awaiting_payment",
    "expired",
  ])('keeps a paid row paid when the second read says "%s"', async (state) => {
    const payload = seeded();
    const { config } = reports([{ order: "cancelled" }, { order: state }]);

    await settleFromShows(payload as never, config, "ref_1");

    expect(payload.docs("ticket-orders")[0]?.state).toBe("paid");
  });

  it("leaves the row alone and asks for a retry when the second read fails", async () => {
    const payload = seeded();
    const before = { ...payload.docs("ticket-orders")[0] };
    const { config } = reports([{ order: "cancelled" }, "down"]);

    await expect(
      settleFromShows(payload as never, config, "ref_1")
    ).resolves.toBe("failed");

    expect(payload.docs("ticket-orders")[0]).toEqual(before);
  });

  it("confirms again when the payment landed during the first read", async () => {
    const payload = seeded({ state: "pending", pointsAwarded: 0 });
    const { config, purchaseReads } = reports(
      [{ order: "cancelled" }, { order: "confirmed" }],
      () => {
        Object.assign(payload.docs("ticket-orders")[0] ?? {}, {
          state: "paid",
          pointsAwarded: 250,
        });
      }
    );

    await settleFromShows(payload as never, config, "ref_1");

    expect(purchaseReads()).toBe(2);
    expect(payload.docs("ticket-orders")[0]?.state).toBe("paid");
  });

  it("confirms again when the payment lands while this write waits its turn", async () => {
    const payload = seeded({ state: "pending", pointsAwarded: 0 });
    const { config, purchaseReads } = reports([
      { order: "cancelled" },
      { order: "confirmed" },
    ]);

    // The payment takes the row's lock first; the settle queues behind it.
    await Promise.all([
      applyOrderState(payload as never, { reference: "ref_1", state: "paid" }),
      settleFromShows(payload as never, config, "ref_1"),
    ]);

    expect(purchaseReads()).toBe(2);
    expect(payload.docs("ticket-orders")[0]?.state).toBe("paid");
  });

  it.each([
    "pending",
    "expired",
    "cancelled",
    "refunded",
  ])("reads Shows once for a %s row", async (state) => {
    const payload = seeded({ state });
    const { config, purchaseReads } = reports([{ order: "cancelled" }]);

    await settleFromShows(payload as never, config, "ref_1");

    expect(purchaseReads()).toBe(1);
    expect(payload.docs("ticket-orders")[0]?.state).toBe("cancelled");
  });
});

describe("writes that race on one order", () => {
  const LINK = {
    reference: "ref_1",
    checkoutUrl: "https://pay.test/fresh",
    expiresAt: "2026-11-17T10:10:00.000Z",
  };

  /**
   * Payload reads a row, then writes every field of it back, so two writers
   * that overlap undo each other. The plain fake merges and would hide that.
   */
  function racing(row: Record<string, unknown>) {
    const payload = createFakePayload({
      collections: { "ticket-orders": [row] },
    });
    const update = payload.update.bind(payload);
    payload.update = async (args) => {
      if (args.collection !== "ticket-orders") {
        return update(args);
      }
      const before = structuredClone(payload.docs("ticket-orders")[0]);
      // The link write is the slow one, so unprotected it would land last.
      await Bun.sleep("checkoutUrl" in args.data ? 20 : 1);
      return update({ ...args, data: { ...before, ...args.data } });
    };
    return payload;
  }

  const stored = (payload: ReturnType<typeof racing>) =>
    payload.docs("ticket-orders")[0];

  it("keeps a payment that lands beside a new link", async () => {
    const payload = racing(order());

    await Promise.all([
      storeCheckoutLink(payload as never, "order-1", LINK),
      applyOrderState(payload as never, { reference: "ref_1", state: "paid" }),
    ]);

    expect(stored(payload)).toMatchObject({
      state: "paid",
      pointsAwarded: 250,
      checkoutUrl: LINK.checkoutUrl,
    });
  });

  it("keeps a refund that lands beside a new link", async () => {
    const payload = racing(order({ state: "paid", pointsAwarded: 250 }));

    await Promise.all([
      applyOrderState(payload as never, {
        reference: "ref_1",
        state: "refunded",
        refundId: "refund-1",
        refundedMinor: 850_000,
      }),
      storeCheckoutLink(payload as never, "order-1", LINK),
    ]);

    expect(stored(payload)).toMatchObject({
      state: "refunded",
      refundedMinor: 850_000,
      pointsReversed: 250,
    });
  });

  it("keeps a cancelled event that lands beside the first link", async () => {
    const payload = racing(order({ reference: undefined }));

    await Promise.all([
      recordCheckout(payload as never, "order-1", LINK),
      stampUnpaidEventCancelled(payload as never, { id: "order-1" }, "pending"),
    ]);

    expect(stored(payload)).toMatchObject({
      reference: "ref_1",
      checkoutUrl: LINK.checkoutUrl,
      state: "pending",
    });
    expect(stored(payload)?.eventCancelledAt).toBeString();
  });

  it("keeps a payment when the event is called off using a row read before it had a reference", async () => {
    const payload = racing(order({ reference: undefined }));

    await recordCheckout(payload as never, "order-1", LINK);
    const [stamped] = await Promise.all([
      stampUnpaidEventCancelled(payload as never, { id: "order-1" }, "pending"),
      applyOrderState(payload as never, { reference: "ref_1", state: "paid" }),
    ]);

    // Whichever goes first, a payment for a called-off event is not a ticket.
    expect(stored(payload)?.state).toBe(stamped ? "cancelled" : "paid");
    expect(Boolean(stored(payload)?.eventCancelledAt)).toBe(stamped);
  });

  it("keeps a cancelled event beside our own expiry", async () => {
    const payload = racing(order({ reference: undefined }));

    await Promise.all([
      stampUnpaidEventCancelled(payload as never, { id: "order-1" }, "pending"),
      closeUnsentOrder(payload as never, "order-1", "expired"),
    ]);

    expect(stored(payload)?.state).toBe("expired");
    expect(stored(payload)?.eventCancelledAt).toBeString();
  });

  it("never closes an order Shows knows about", async () => {
    const payload = racing(order());

    expect(await closeUnsentOrder(payload as never, "order-1", "failed")).toBe(
      false
    );
    expect(stored(payload)?.state).toBe("pending");
  });

  it("stores a link only while the order can still use one", async () => {
    const cases = [
      { row: { state: "pending" }, kept: true },
      { row: { state: "paid" }, kept: true },
      { row: { state: "expired" }, kept: false },
      { row: { state: "refunded" }, kept: false },
      {
        row: { state: "pending", eventCancelledAt: "2026-11-17" },
        kept: false,
      },
      { row: { state: "paid", eventCancelledAt: "2026-11-17" }, kept: true },
    ];
    for (const { row, kept } of cases) {
      const payload = racing(order(row));
      expect(await storeCheckoutLink(payload as never, "order-1", LINK)).toBe(
        kept
      );
      expect(stored(payload)?.checkoutUrl === LINK.checkoutUrl).toBe(kept);
    }
  });
});

describe("a write the database refuses", () => {
  const paid = { reference: "ref_1", state: "paid", amountMinor: 850_000 };
  const checkout = {
    reference: "ref_1",
    checkoutUrl: "https://pay.test/ref_1",
    expiresAt: "2026-12-23T12:00:00.000Z",
  };
  type Fake = ReturnType<typeof createFakePayload>;

  for (const { title, row, refuse, act } of [
    {
      title: "the award's activity",
      row: {},
      refuse: "create",
      act: (payload: Fake) => applyOrderState(payload as never, paid as never),
    },
    {
      title: "the awarded points",
      row: {},
      refuse: "update",
      act: (payload: Fake) => applyOrderState(payload as never, paid as never),
    },
    {
      title: "the refund's activity",
      row: { state: "paid", pointsAwarded: 250 },
      refuse: "create",
      act: (payload: Fake) =>
        applyOrderState(payload as never, {
          reference: "ref_1",
          state: "refunded",
          refundedMinor: 850_000,
          refundId: "refund-1",
        }),
    },
    {
      title: "the reversed points",
      row: { state: "paid", pointsAwarded: 250 },
      refuse: "update",
      act: (payload: Fake) =>
        applyOrderState(payload as never, {
          reference: "ref_1",
          state: "refunded",
          refundedMinor: 850_000,
          refundId: "refund-1",
        }),
    },
    {
      title: "the new state",
      row: {},
      refuse: "update",
      act: (payload: Fake) =>
        applyOrderState(payload as never, {
          reference: "ref_1",
          state: "expired",
        }),
    },
    {
      title: "the first link",
      row: { reference: undefined },
      refuse: "update",
      act: (payload: Fake) =>
        recordCheckout(payload as never, "order-1", checkout),
    },
    {
      title: "a renewed link",
      row: {},
      refuse: "update",
      act: (payload: Fake) =>
        storeCheckoutLink(payload as never, "order-1", checkout),
    },
    {
      title: "the close of an unsent order",
      row: { reference: undefined },
      refuse: "update",
      act: (payload: Fake) =>
        closeUnsentOrder(payload as never, "order-1", "failed"),
    },
  ] as const) {
    it(`throws ${title} with only the error's code`, async () => {
      const payload = createFakePayload({
        collections: { "ticket-orders": [order(row)] },
      });
      payload[refuse] = async () => {
        throw databaseError();
      };

      const error = await expectError(act(payload));

      expect(error.message).toBe("Ticket order write failed");
      expect(error.code).toBe("40001");
      expect(quotedBuyerData(error)).toEqual([]);
    });
  }

  it("still treats a second award as a duplicate", async () => {
    const payload = createFakePayload({
      collections: { "ticket-orders": [order()] },
    });
    payload.create = async () => {
      throw databaseError("23505");
    };

    await expect(
      applyOrderState(payload as never, paid as never)
    ).resolves.toBe("applied");
  });
});

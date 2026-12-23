import type { TicketOrder } from "@news-spend-media/payload/types";
import type { BasePayload } from "payload";

import { isUniqueViolation } from "../router/survey/providerPoints";
import { orderWrite, orderWriteError } from "./errorLabel";
import { withKeyedLock } from "./keyedLock";
import type { ShowsCheckout } from "./shows/types";

/**
 * The ticket order state machine and its Dream Points.
 *
 * Shows owns the order, we own what a confirmed purchase pays. Two rules keep
 * money and points honest:
 *
 * - the purchase reference is the idempotency key, so a replayed webhook can
 *   never pay twice, and a refund can never take back more than was paid;
 * - every event version is compared over the whole decimal value, so version
 *   10 is newer than 9 rather than older because "1" sorts before "9".
 */

/**
 * How long after it was created an order is still checked against Shows. A
 * bank transfer can confirm long after the row was called expired.
 */
export const RECHECK_WINDOW_MS = 72 * 60 * 60 * 1000;

export type TicketOrderState =
  | "paid"
  | "expired"
  | "cancelled"
  | "refunded"
  | "failed";

export type OrderStateInput = {
  reference: string;
  state: TicketOrderState;
  /**
   * The aggregate version as a decimal string. For refunds this is merely
   * recorded in `refundVersion`; refund money is deduplicated by refund id, not
   * by a version, because every refund aggregate has its own version 1.
   */
  orderVersion?: string;
  /** The signed order amount in minor units, when the event carries it. */
  amountMinor?: number;
  /** Shows' committed order reference, stored once the order is known. */
  orderReference?: string;
  refundedMinor?: number;
  refundId?: string;
  /** The event itself was called off, rather than Shows cancelling the order. */
  eventCancelled?: true;
  /** Shows was asked again after the row was seen paid, and still said so. */
  cancellationConfirmed?: true;
};

/**
 * `unconfirmed` means Shows' "cancelled" met a paid row and nothing was
 * written: the answer may be older than the payment. Read Shows again and
 * apply that with `cancellationConfirmed`.
 */
export type ApplyOrderResult = "applied" | "ignored" | "failed" | "unconfirmed";

export type PendingOrderInput = {
  reference: string;
  paymentStage: "unpaid" | "checking";
  purchaseExpiresAt: string | null;
  orderReference: string | null;
};

/**
 * Called once when an order that was waiting is stored as paid. It runs inside
 * the order lock, so it must not be awaited or do slow work.
 */
export type OnOrderPaid = (order: TicketOrder) => void;

export type TicketOrderWithRefund = TicketOrder & { refundId?: string };

export type ReportedOrderState = TicketOrderState | "pending";

const REPORTED_STATES: readonly ReportedOrderState[] = [
  "pending",
  "paid",
  "expired",
  "cancelled",
  "refunded",
  "failed",
];

/**
 * The state Shows reports for a purchase, or null when it reports one this app
 * does not act on. Reads `state` and `status`, the two spellings Shows has used.
 */
export function reportedOrderState(
  value: string | null | undefined
): ReportedOrderState | null {
  const state = value?.trim().toLowerCase();
  return state && (REPORTED_STATES as readonly string[]).includes(state)
    ? (state as ReportedOrderState)
    : null;
}

const POINTS_PER_THOUSAND = 30;
const MINOR_PER_THOUSAND = 100_000;
const MIN_AWARD = 50;
const MAX_AWARD = 600;
const PER_EVENT_LIMIT = 2;
const PER_EVENT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

const DECIMAL = /^\d+$/;

/** 30 points per ₦1,000, floored to ten, at least 50, at most 600. */
export function pointsFor(amountMinor: number): number {
  if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
    return 0;
  }

  const raw = Math.floor(
    (amountMinor * POINTS_PER_THOUSAND) / MINOR_PER_THOUSAND
  );
  const floored = Math.floor(raw / 10) * 10;
  return Math.min(MAX_AWARD, Math.max(MIN_AWARD, floored));
}

function relationId(value: unknown): string | null {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "object" && value !== null && "id" in value) {
    const id = (value as { id?: unknown }).id;
    return typeof id === "string" ? id : null;
  }
  return null;
}

/** The existing activity's point value, or null when it has not been written. */
async function findActivityPoint(
  payload: BasePayload,
  providerRef: string
): Promise<number | null> {
  const { docs } = await payload.find({
    collection: "activities",
    where: { providerRef: { equals: providerRef } },
    limit: 1,
    depth: 0,
  });
  const row = docs[0];
  return row ? Number(row.point ?? 0) : null;
}

async function hasActivity(
  payload: BasePayload,
  providerRef: string
): Promise<boolean> {
  return (await findActivityPoint(payload, providerRef)) !== null;
}

async function reconcileAward(
  payload: BasePayload,
  order: TicketOrder,
  points: number
): Promise<void> {
  if (points !== (order.pointsAwarded ?? 0)) {
    await orderWrite(() =>
      payload.update({
        collection: "ticket-orders",
        id: order.id,
        data: { pointsAwarded: points },
      })
    );
  }
}

/**
 * Whether this user has already been paid for this event often enough. Run
 * before the award so a third ticket in the window pays nothing.
 */
async function paidOrdersForEvent(
  payload: BasePayload,
  order: TicketOrder
): Promise<number> {
  if (!order.eventId) {
    return 0;
  }

  const userId = relationId(order.user);
  if (!userId) {
    return 0;
  }

  const since = new Date(Date.now() - PER_EVENT_WINDOW_MS).toISOString();
  const { docs } = await payload.find({
    collection: "ticket-orders",
    where: {
      and: [
        { user: { equals: userId } },
        { eventId: { equals: order.eventId } },
        {
          or: [
            { state: { equals: "paid" } },
            // Calling the event off must not free up the cap: it is applied in
            // batches, so a refund update can reach an order already refused
            // points after its siblings were cancelled but before it was.
            {
              and: [
                { eventCancelledAt: { exists: true } },
                { pointsAwarded: { greater_than: 0 } },
              ],
            },
          ],
        },
        { createdAt: { greater_than: since } },
      ],
    },
    limit: 100,
    depth: 0,
  });

  return docs.filter((row) => String(row.id) !== String(order.id)).length;
}

/**
 * Pay a confirmed purchase once. The purchase reference is the provider ref,
 * so the unique index decides a race and a replay is simply a duplicate.
 */
export async function awardEventTicketPoints(
  payload: BasePayload,
  order: TicketOrder
): Promise<"awarded" | "duplicate" | "skipped"> {
  const reference = order.reference;
  const amountMinor = order.amountMinor ?? 0;
  const refundedMinor = order.refundedMinor ?? 0;
  if (!reference || amountMinor <= 0) {
    return "skipped";
  }

  // A refund that arrived before the paid event means there is nothing to pay.
  if (refundedMinor >= amountMinor) {
    return "skipped";
  }

  const providerRef = `shows:order:${reference}`;
  const existing = await findActivityPoint(payload, providerRef);
  if (existing !== null) {
    // A previous attempt created the activity but did not stamp the row; the
    // activity is the source of truth for what was actually paid.
    await reconcileAward(payload, order, existing);
    return "duplicate";
  }

  // Nothing new is earned for an event that is not happening. An order awarded
  // before the event was called off keeps its points until it is refunded.
  if (order.eventCancelledAt) {
    return "skipped";
  }

  if ((await paidOrdersForEvent(payload, order)) >= PER_EVENT_LIMIT) {
    return "skipped";
  }

  const userId = relationId(order.user);
  const points = pointsFor(amountMinor);
  if (!userId || points <= 0) {
    return "skipped";
  }

  try {
    await payload.create({
      collection: "activities",
      data: {
        type: "point",
        point: points,
        action: "eventTicket",
        description: `${order.eventName ?? "Event"} ticket`,
        user: userId,
        providerRef,
        metadata: {
          source: "shows",
          reference,
          orderReference: order.orderReference ?? null,
        },
      },
    });
  } catch (error) {
    // Two instances can pass the read together; the unique index decides.
    if (isUniqueViolation(error)) {
      // The other writer's activity may have landed without its row update.
      const paid = await findActivityPoint(payload, providerRef);
      if (paid !== null) {
        await reconcileAward(payload, order, paid);
      }
      return "duplicate";
    }
    throw orderWriteError(error);
  }

  await orderWrite(() =>
    payload.update({
      collection: "ticket-orders",
      id: order.id,
      data: { pointsAwarded: points },
    })
  );
  return "awarded";
}

/**
 * Take back the paid proportion of a refund. The running `pointsReversed`
 * total makes this safe to call again for the same refund, and the refund's
 * own provider ref stops the same refund being taken back twice. A refund that
 * grows under one id writes a delta row keyed by its new target.
 */
export async function reverseEventTicketPoints(
  payload: BasePayload,
  order: TicketOrderWithRefund
): Promise<"reversed" | "nothing_to_reverse"> {
  const reference = order.reference;
  const refundId = order.refundId;
  const awarded = order.pointsAwarded ?? 0;
  const amountMinor = order.amountMinor ?? 0;
  const refundedMinor = order.refundedMinor ?? 0;
  const reversed = order.pointsReversed ?? 0;
  // The guard mirrors the award: without a real order total there is no share
  // to take back, and the ratio below would divide by zero.
  if (
    !(reference && refundId) ||
    awarded <= 0 ||
    !Number.isFinite(amountMinor) ||
    amountMinor <= 0 ||
    refundedMinor <= 0
  ) {
    return "nothing_to_reverse";
  }

  const target = Math.min(
    awarded,
    Math.floor((awarded * refundedMinor) / amountMinor)
  );
  const providerRef = `shows:refund:${reference}:${refundId}`;
  const written = await findActivityPoint(payload, providerRef);
  // A retry after the activity was written but the row was not stamped must
  // count the written row rather than take the same points back again.
  const deltaRef = `${providerRef}:${target}`;
  const writtenDelta =
    written === null ? null : await findActivityPoint(payload, deltaRef);
  const already =
    (written === null ? 0 : -written) +
    (writtenDelta === null ? 0 : -writtenDelta);
  const points = target - Math.max(reversed, already);

  if (points <= 0) {
    if (target > reversed) {
      await orderWrite(() =>
        payload.update({
          collection: "ticket-orders",
          id: order.id,
          data: { pointsReversed: target },
        })
      );
    }
    return "nothing_to_reverse";
  }

  const userId = relationId(order.user);
  if (!userId) {
    return "nothing_to_reverse";
  }

  try {
    await payload.create({
      collection: "activities",
      data: {
        type: "point",
        point: -points,
        action: "pointReversal",
        description: `${order.eventName ?? "Event"} ticket refund`,
        user: userId,
        // The first reversal owns the base ref; a later, larger total under
        // the same refund id gets its own deterministic delta row.
        providerRef: written === null ? providerRef : deltaRef,
        metadata: {
          source: "shows",
          reference,
          orderReference: order.orderReference ?? null,
          refundId,
        },
      },
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return "nothing_to_reverse";
    }
    throw orderWriteError(error);
  }

  await orderWrite(() =>
    payload.update({
      collection: "ticket-orders",
      id: order.id,
      data: { pointsReversed: target },
    })
  );
  return "reversed";
}

function isDecimal(value: string): boolean {
  return DECIMAL.test(value);
}

/** `true` when `incoming` is newer than what the row already has. */
function isNewer(incoming: string, stored: string | null | undefined): boolean {
  if (!(stored && isDecimal(stored))) {
    return true;
  }
  return BigInt(incoming) > BigInt(stored);
}

async function findOrderRow(payload: BasePayload, reference: string) {
  const { docs } = await payload.find({
    collection: "ticket-orders",
    where: { reference: { equals: reference } },
    limit: 1,
    depth: 0,
  });
  return docs[0] ?? null;
}

/** The state to store, once refunds and a cancelled event have had their say. */
function nextStateFor(
  row: TicketOrder,
  input: OrderStateInput,
  fullyRefunded: boolean
): TicketOrderState {
  // The money is already back; the cancellation must not hide that.
  if (input.eventCancelled && row.state === "refunded") {
    return "refunded";
  }
  if (input.state !== "paid") {
    return input.state;
  }
  if (fullyRefunded) {
    return "refunded";
  }
  // Shows keeps calling the order confirmed after the event is called off, so
  // a later refund update would otherwise bring the ticket back to life.
  return row.eventCancelledAt ? "cancelled" : "paid";
}

function orderPatch(
  row: TicketOrder,
  input: OrderStateInput,
  refundAggregate: boolean,
  nextState: TicketOrderState,
  nextRefunded: number
): Record<string, unknown> {
  const data: Record<string, unknown> = {
    state: nextState,
    lastSyncedAt: new Date().toISOString(),
    refundedMinor: nextRefunded,
  };
  if (input.orderVersion !== undefined) {
    data[refundAggregate ? "refundVersion" : "orderVersion"] =
      input.orderVersion;
  }
  if (input.orderReference) {
    data.orderReference = input.orderReference;
  }
  if (input.eventCancelled && !row.eventCancelledAt) {
    data.eventCancelledAt = new Date().toISOString();
  }
  // The signed amount is only the order total on a paid transition, and only
  // when it is a real amount: a cancellation carrying 0 must not wipe it.
  if (
    input.state === "paid" &&
    typeof input.amountMinor === "number" &&
    Number.isSafeInteger(input.amountMinor) &&
    input.amountMinor > 0
  ) {
    data.amountMinor = input.amountMinor;
  }
  return data;
}

/** Take back the share of a refund that arrived before there was an award. */
async function reversePreAwardRefund(
  payload: BasePayload,
  order: TicketOrder,
  awarded: number | null
): Promise<void> {
  if (!awarded || awarded <= 0) {
    return;
  }
  if ((order.refundedMinor ?? 0) <= 0) {
    return;
  }
  await reverseEventTicketPoints(payload, {
    ...order,
    // The row's real award, not a recalculation: a later paid transition can
    // raise the total, but the reversal can only take back what was paid.
    pointsAwarded: awarded,
    // The original refund id was not kept on the row; this deterministic ref
    // covers the cumulative pre-award refund once.
    refundId: "after-award",
  });
}

/** Award, then take back any refund that was recorded before the award. */
async function payOrder(
  payload: BasePayload,
  order: TicketOrder,
  reference: string,
  reversePreAward: boolean
): Promise<void> {
  const award = await awardEventTicketPoints(payload, order);
  // A skip (per-event cap, cancelled event, fully refunded, no user) leaves
  // `pointsAwarded` at 0, so the marker is what stops reconciliation retrying
  // it forever. A throw never reaches this line, leaving the row to be retried.
  await orderWrite(() =>
    payload.update({
      collection: "ticket-orders",
      id: order.id,
      data: { awardAttemptedAt: new Date().toISOString() },
    })
  );
  if (award === "skipped" || !reversePreAward) {
    return;
  }
  // Read back the real award: a duplicate may have reconciled a different
  // (earlier) amount than this event would pay.
  const fresh = await findOrderRow(payload, reference);
  await reversePreAwardRefund(payload, order, fresh?.pointsAwarded ?? null);
}

function orderLock(reference: string): string {
  return `ticket-order:${reference}`;
}

function rowLock(id: TicketOrder["id"]): string {
  return `ticket-order-row:${id}`;
}

/**
 * Run `task` on one order while no other writer in this process can touch it.
 * Null when the order is gone.
 *
 * Every Payload update, a conditional one included, reads the row and then
 * writes all of it back, so an overlapping write is undone. An order is locked
 * by its reference, but it only gets one with its first link; the row's own
 * lock covers it until then. Order: checkout lock, row lock, reference lock.
 */
async function withOrderRow<T>(
  payload: BasePayload,
  id: TicketOrder["id"],
  task: (row: TicketOrder) => Promise<T>
): Promise<T | null> {
  const read = () =>
    payload.findByID({
      collection: "ticket-orders",
      id,
      depth: 0,
      disableErrors: true,
    });

  return await withKeyedLock(rowLock(id), async () => {
    const row = await read();
    if (!row?.reference) {
      return row ? await task(row) : null;
    }
    return await withKeyedLock(orderLock(row.reference), async () => {
      const current = await read();
      return current ? await task(current) : null;
    });
  });
}

/**
 * Store the reference and first link Shows gave a new order. Nobody can find
 * the order by its reference until this write lands, so the row lock is enough.
 */
export async function recordCheckout(
  payload: BasePayload,
  id: TicketOrder["id"],
  checkout: ShowsCheckout
): Promise<void> {
  await withKeyedLock(rowLock(id), () =>
    orderWrite(() =>
      payload.update({
        collection: "ticket-orders",
        id,
        data: {
          reference: checkout.reference,
          checkoutUrl: checkout.checkoutUrl,
          checkoutExpiresAt: checkout.expiresAt,
        },
      })
    )
  );
}

/** An unpaid order whose event was called off: it must not be paid for now. */
export function isCalledOff(
  order: Pick<TicketOrder, "state" | "eventCancelledAt">
): boolean {
  return order.state !== "paid" && Boolean(order.eventCancelledAt);
}

/**
 * Save a fresh link on an order that can still use one. `false` when the order
 * closed, or its event was called off, while Shows was answering; a paid order
 * may keep the new link.
 */
export async function storeCheckoutLink(
  payload: BasePayload,
  id: TicketOrder["id"],
  checkout: ShowsCheckout
): Promise<boolean> {
  const stored = await withOrderRow(payload, id, async (row) => {
    const open = row.state === "paid" || row.state === "pending";
    if (!open || isCalledOff(row)) {
      return false;
    }
    await orderWrite(() =>
      payload.update({
        collection: "ticket-orders",
        id,
        data: {
          checkoutUrl: checkout.checkoutUrl,
          checkoutExpiresAt: checkout.expiresAt,
        },
      })
    );
    return true;
  });
  return stored ?? false;
}

/**
 * Close a pending order Shows never gave a reference, so nobody can have paid
 * for it. `false`, and nothing written, for any other order.
 */
export async function closeUnsentOrder(
  payload: BasePayload,
  id: TicketOrder["id"],
  state: "expired" | "failed"
): Promise<boolean> {
  const closed = await withOrderRow(payload, id, async (row) => {
    if (row.reference || row.state !== "pending") {
      return false;
    }
    await orderWrite(() =>
      payload.update({
        collection: "ticket-orders",
        id,
        data: { state },
      })
    );
    return true;
  });
  return closed ?? false;
}

/** Update one row only while it is still in `state`; `false` when it moved on. */
async function updateWhile(
  payload: BasePayload,
  id: TicketOrder["id"],
  state: "pending" | "expired",
  data: Partial<TicketOrder>
): Promise<boolean> {
  const { docs, errors } = await orderWrite(() =>
    payload.update({
      collection: "ticket-orders",
      where: { and: [{ id: { equals: id } }, { state: { equals: state } }] },
      data,
    })
  );
  // A bulk update reports a refused write instead of throwing it.
  const [error] = errors;
  if (error) {
    throw orderWriteError(error);
  }
  return docs.length > 0;
}

/**
 * Record that Shows still reports a purchase as unfinished.
 *
 * We can call an order expired before Shows does, so an expired row goes back
 * to pending here. That is the only state this writes: every other state is
 * terminal as far as a pending report goes, and is left untouched. The lock is
 * the one `applyOrderState` takes, so a payment cannot land halfway through.
 */
export async function recordPendingOrder(
  payload: BasePayload,
  input: PendingOrderInput
): Promise<"applied" | "ignored" | "failed"> {
  return await withKeyedLock(orderLock(input.reference), async () => {
    const row = await findOrderRow(payload, input.reference);
    if (!row) {
      return "failed";
    }

    const data: Partial<TicketOrder> = {
      paymentStage: input.paymentStage,
      lastSyncedAt: new Date().toISOString(),
      ...(input.purchaseExpiresAt
        ? { purchaseExpiresAt: input.purchaseExpiresAt }
        : {}),
      ...(input.orderReference ? { orderReference: input.orderReference } : {}),
    };

    if (row.state === "expired") {
      const reopened = await updateWhile(payload, row.id, "expired", {
        ...data,
        state: "pending",
      });
      return reopened ? "applied" : "ignored";
    }
    await updateWhile(payload, row.id, "pending", data);
    return "ignored";
  });
}

/**
 * Mark an unpaid order's event as called off without touching its state: only
 * Shows can say whether it was paid, and an expired order can still turn out
 * to be. `false` when the order already moved on from `state`.
 */
export async function stampUnpaidEventCancelled(
  payload: BasePayload,
  order: Pick<TicketOrder, "id">,
  state: "pending" | "expired"
): Promise<boolean> {
  const stamped = await withOrderRow(payload, order.id, () =>
    updateWhile(payload, order.id, state, {
      eventCancelledAt: new Date().toISOString(),
    })
  );
  return stamped ?? false;
}

/**
 * Whether Shows' answer may be older than the payment now on the row. The lock
 * covers the write, not the Shows read or row check before it.
 */
function refuseStaleAnswer(
  row: TicketOrder,
  input: OrderStateInput
): "ignored" | "unconfirmed" | null {
  // Only an unpaid order can expire.
  if (input.state === "expired") {
    return row.state === "pending" || row.state === "expired"
      ? null
      : "ignored";
  }
  // A paid order really can be cancelled, so the caller has to ask again.
  // Cancelling the event is not a read and needs no second opinion.
  if (input.state === "cancelled" && row.state === "paid") {
    return input.eventCancelled || input.cancellationConfirmed
      ? null
      : "unconfirmed";
  }
  return null;
}

/** Read under the lock, so of two settlers only one sees the order waiting. */
function reportPaid(
  before: TicketOrder["state"],
  order: TicketOrder,
  onPaid?: OnOrderPaid
): void {
  if (
    (before === "pending" || before === "expired") &&
    order.state === "paid"
  ) {
    onPaid?.(order);
  }
}

/** All decisions for one row; kept apart so the lock body stays readable. */
async function applyRow(
  payload: BasePayload,
  row: TicketOrder,
  input: OrderStateInput,
  refundAggregate: boolean,
  onPaid?: OnOrderPaid
): Promise<Exclude<ApplyOrderResult, "failed">> {
  // Taken before any write, so the transition is judged on what was read.
  const previousState = row.state;
  const storedVersion = refundAggregate ? row.refundVersion : row.orderVersion;
  if (
    !refundAggregate &&
    input.orderVersion !== undefined &&
    storedVersion &&
    !isNewer(input.orderVersion, storedVersion)
  ) {
    return "ignored";
  }

  const refusal = refuseStaleAnswer(row, input);
  if (refusal) {
    return refusal;
  }

  // The signed order amount beats the shelf price the row was created with.
  const amountMinor = input.amountMinor ?? row.amountMinor ?? 0;
  const storedRefunded = row.refundedMinor ?? 0;
  const nextRefunded = Math.max(storedRefunded, input.refundedMinor ?? 0);
  // A paid event that reports its own refund must not pay and then take the
  // points straight back, and a fully refunded order must not read as paid.
  const fullyRefunded =
    nextRefunded > 0 && amountMinor > 0 && nextRefunded >= amountMinor;
  const nextState = nextStateFor(row, input, fullyRefunded);
  const order = { ...row, amountMinor, refundedMinor: nextRefunded };

  const hasRefund =
    input.refundId !== undefined || input.refundedMinor !== undefined;
  const refundRef =
    input.refundId === undefined
      ? null
      : `shows:refund:${input.reference}:${input.refundId}`;
  const duplicateRefund = refundRef
    ? await hasActivity(payload, refundRef)
    : false;

  if (input.state === "paid") {
    await payOrder(payload, order, input.reference, !hasRefund);
  }
  if (hasRefund) {
    // The award above may have just paid this row; reverse against the stored
    // award, not the pre-award snapshot.
    const fresh = await findOrderRow(payload, input.reference);
    await reverseEventTicketPoints(payload, {
      ...order,
      pointsAwarded: fresh?.pointsAwarded ?? order.pointsAwarded,
      refundedMinor: nextRefunded,
      refundId: input.refundId,
    });
  }

  const refundChanged = nextRefunded !== storedRefunded;
  const orderChanged =
    row.state !== nextState ||
    (input.orderVersion !== undefined && input.orderVersion !== storedVersion);
  if (duplicateRefund && !(refundChanged || orderChanged)) {
    return "ignored";
  }

  await orderWrite(() =>
    payload.update({
      collection: "ticket-orders",
      id: row.id,
      data: orderPatch(row, input, refundAggregate, nextState, nextRefunded),
    })
  );
  reportPaid(previousState, { ...order, state: nextState }, onPaid);
  return "applied";
}

/**
 * Apply one Shows event to its order row, then run the points it implies.
 *
 * An unknown reference is `failed` so the handler can ask for a retry; an
 * order event no newer than what is stored is `ignored`. Refunds are not
 * version-gated: each refund aggregate starts at version 1, so the refund id
 * is the dedupe key and `refundedMinor` only ever moves forward. The row is
 * written after the side effect, so a crash between the two is replayed rather
 * than skipped.
 */
export async function applyOrderState(
  payload: BasePayload,
  input: OrderStateInput,
  onPaid?: OnOrderPaid
): Promise<ApplyOrderResult> {
  // Only a refund aggregate is not version-gated: each refund starts at
  // version 1. A paid transition that carries a refund total is still ordered.
  const refundAggregate = input.state === "refunded";

  // A version we cannot parse is treated as absent rather than failed: asking
  // Shows to retry a delivery nothing can ever make valid never ends.
  const clean =
    input.orderVersion !== undefined && !isDecimal(input.orderVersion)
      ? { ...input, orderVersion: undefined }
      : input;

  return await withKeyedLock(orderLock(input.reference), async () => {
    const row = await findOrderRow(payload, input.reference);
    if (!row) {
      return "failed";
    }
    return await applyRow(payload, row, clean, refundAggregate, onPaid);
  });
}

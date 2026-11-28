import type { BasePayload } from "payload";

import { applyOrderState, type TicketOrderState } from "../ticketOrders";
import { getOrder, getPurchase } from "./client";
import type { ShowsConfig } from "./config";
import type { ShowsOrder } from "./types";

/**
 * Settle one ticket order from Shows' live state.
 *
 * Webhooks only say that something changed; they never carry an amount. The
 * purchase is the only source of state, and once Shows has committed an order
 * the order is the only source of money. `applyOrderState` stays the single
 * writer, so a webhook, a refresh and the reconcile job all agree and replay
 * without awarding twice.
 */
export type ShowsSettleResult = "applied" | "ignored" | "failed";

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The app states Shows can report; anything else is logged and left pending. */
function fromOrder(
  order: ShowsOrder,
  reference: string
): TicketOrderState | "pending" {
  switch (order.paymentState) {
    case "confirmed":
      return "paid";
    case "expired":
      return "expired";
    case "cancelled":
      return "cancelled";
    case "awaiting_payment":
    case "mismatch":
    case "manual_review":
      return "pending";
    default:
      console.warn("[events] Shows order has an unknown payment state", {
        reference,
        state: order.paymentState,
      });
      return "pending";
  }
}

function fromPurchase(
  state: string,
  reference: string
): TicketOrderState | "pending" {
  switch (state) {
    case "expired":
      return "expired";
    case "cancelled":
      return "cancelled";
    case "awaiting_buyer":
    case "awaiting_checkout":
    case "ready":
    case "quoted":
    case "payment_pending":
    case "confirmed":
    case "completed":
      return "pending";
    default:
      console.warn("[events] Shows purchase has an unknown state", {
        reference,
        state,
      });
      return "pending";
  }
}

/** Stamp a still-pending row so the 30-second refresh throttle rotates it. */
async function touchPending(
  payload: BasePayload,
  reference: string
): Promise<ShowsSettleResult> {
  const { docs } = await payload.find({
    collection: "ticket-orders",
    where: { reference: { equals: reference } },
    limit: 1,
    depth: 0,
  });
  const row = docs[0];
  if (!row) {
    console.warn("[events] Shows settle found no ticket order", { reference });
    return "failed";
  }

  await payload.update({
    collection: "ticket-orders",
    id: row.id,
    data: { lastSyncedAt: new Date().toISOString() },
  });
  return "ignored";
}

export async function settleFromShows(
  payload: BasePayload,
  config: ShowsConfig,
  purchaseRef: string
): Promise<ShowsSettleResult> {
  let purchase: Awaited<ReturnType<typeof getPurchase>>;
  try {
    purchase = await getPurchase(config, purchaseRef);
  } catch (error) {
    console.warn("[events] Shows purchase read failed", {
      reference: purchaseRef,
      error: message(error),
    });
    return "failed";
  }

  let order: ShowsOrder | null = null;
  if (purchase.orderReference) {
    try {
      order = await getOrder(config, purchase.orderReference);
    } catch (error) {
      console.warn("[events] Shows order read failed", {
        reference: purchaseRef,
        order: purchase.orderReference,
        error: message(error),
      });
      return "failed";
    }
  }

  const state = order
    ? fromOrder(order, purchaseRef)
    : fromPurchase(purchase.state, purchaseRef);

  if (state === "pending") {
    return await touchPending(payload, purchaseRef);
  }

  const refundedMinor = order?.refundedMinor ?? 0;
  return await applyOrderState(payload, {
    reference: purchaseRef,
    state,
    ...(order ? { orderReference: order.reference } : {}),
    ...(order && order.paymentState === "confirmed"
      ? { amountMinor: order.totalMinor }
      : {}),
    ...(refundedMinor > 0
      ? {
          refundedMinor,
          // Shows reports a cumulative total, not a refund id. Keying the
          // reversal on that total makes the first read reverse its share and
          // a later, larger total reverse only the delta.
          refundId: `reconcile:${purchaseRef}:${refundedMinor}`,
        }
      : {}),
  });
}

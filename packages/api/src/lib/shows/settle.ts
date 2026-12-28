import type { BasePayload } from "payload";

import { errorLabel } from "../errorLabel";
import {
  type ApplyOrderResult,
  applyOrderState,
  type OnOrderPaid,
  recordPendingOrder,
  type TicketOrderState,
} from "../ticketOrders";
import { getOrder, getPurchase } from "./client";
import type { ShowsConfig } from "./config";
import type { ShowsOrder, ShowsPurchase } from "./types";

/**
 * Settle one ticket order from Shows' live state.
 *
 * Webhooks only say that something changed; they never carry an amount. The
 * purchase is the only source of state, and once Shows has committed an order
 * the order is the only source of money. State is only ever written by the
 * ticket order state module, so a webhook, a refresh and the reconcile job all
 * agree and replay without awarding twice.
 */
export type ShowsSettleResult = "applied" | "ignored" | "failed";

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

const CHECKING_STATES: readonly string[] = [
  "payment_pending",
  "confirmed",
  "completed",
];

/**
 * Whether the buyer may already have paid. Shows commits an order once payment
 * starts, so an order reference alone is enough to stop asking them to pay.
 */
function paymentStage(purchase: ShowsPurchase): "unpaid" | "checking" {
  return purchase.orderReference || CHECKING_STATES.includes(purchase.state)
    ? "checking"
    : "unpaid";
}

type ShowsReport = {
  purchase: ShowsPurchase;
  order: ShowsOrder | null;
  state: TicketOrderState | "pending";
};

/** Read the purchase and any committed order, or null when a read fails. */
async function readReport(
  config: ShowsConfig,
  purchaseRef: string
): Promise<ShowsReport | null> {
  let purchase: ShowsPurchase;
  try {
    purchase = await getPurchase(config, purchaseRef);
  } catch (error) {
    console.warn("[events] Shows purchase read failed", {
      reference: purchaseRef,
      error: errorLabel(error),
    });
    return null;
  }

  let order: ShowsOrder | null = null;
  if (purchase.orderReference) {
    try {
      order = await getOrder(config, purchase.orderReference);
    } catch (error) {
      console.warn("[events] Shows order read failed", {
        reference: purchaseRef,
        order: purchase.orderReference,
        error: errorLabel(error),
      });
      return null;
    }
  }

  return {
    purchase,
    order,
    state: order
      ? fromOrder(order, purchaseRef)
      : fromPurchase(purchase.state, purchaseRef),
  };
}

async function applyReport(
  payload: BasePayload,
  purchaseRef: string,
  { purchase, order, state }: ShowsReport,
  secondRead: boolean,
  onPaid?: OnOrderPaid
): Promise<ApplyOrderResult> {
  if (state === "pending") {
    const recorded = await recordPendingOrder(payload, {
      reference: purchaseRef,
      paymentStage: paymentStage(purchase),
      purchaseExpiresAt: purchase.expiresAt,
      orderReference: purchase.orderReference,
    });
    if (recorded === "failed") {
      console.warn("[events] Shows settle found no ticket order", {
        reference: purchaseRef,
      });
    }
    return recorded;
  }

  const refundedMinor = order?.refundedMinor ?? 0;
  const input = {
    reference: purchaseRef,
    state,
    ...(secondRead ? { cancellationConfirmed: true as const } : {}),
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
  };
  return await applyOrderState(payload, input, onPaid);
}

export async function settleFromShows(
  payload: BasePayload,
  config: ShowsConfig,
  purchaseRef: string,
  onPaid?: OnOrderPaid
): Promise<ShowsSettleResult> {
  const first = await readReport(config, purchaseRef);
  if (!first) {
    return "failed";
  }
  const result = await applyReport(payload, purchaseRef, first, false, onPaid);
  if (result !== "unconfirmed") {
    return result;
  }

  // "Cancelled" met a paid row. The row was already paid when it was refused,
  // so a read that starts now is newer than the payment and can be trusted.
  const second = await readReport(config, purchaseRef);
  if (!second) {
    return "failed";
  }
  const confirmed = await applyReport(
    payload,
    purchaseRef,
    second,
    true,
    onPaid
  );
  return confirmed === "unconfirmed" ? "failed" : confirmed;
}

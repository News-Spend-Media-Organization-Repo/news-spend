import type { RouterOutputs } from "#/lib/orpc";
import { toInstant } from "#/utils/toInstant";
import { formatNaira } from "./EventRow";
import { formatEventDate } from "./eventDate";

export type Order = RouterOutputs["events"]["order"];

export type OrderAction =
  | "continuePayment"
  | "changeTickets"
  | "tryAgain"
  | "contactSupport"
  | "myTickets"
  | "receipt";

export type OrderView = {
  title: string;
  body: string | null;
  /** Not a ticket to get in with. The title always says why. */
  muted: boolean;
  primary: OrderAction;
  secondary: OrderAction | null;
};

/** The number to quote to support. Shows only gives one once payment starts. */
export function supportReference(
  order: Pick<Order, "orderReference" | "reference">
): string {
  return order.orderReference || order.reference;
}

/** A refund to the kobo: this is money owed back, so it is never rounded. */
export function refundAmount({ refundedMinor }: Order): string {
  const kobo = refundedMinor % 100;
  const naira = formatNaira(refundedMinor - kobo);
  return kobo === 0 ? naira : `${naira}.${String(kobo).padStart(2, "0")}`;
}

function refundNote(order: Order): string {
  return order.refundedMinor > 0 ? ` Refunded ${refundAmount(order)}.` : "";
}

/** Never offers a way to buy: the event is not happening. */
function eventCancelledView(order: Order): OrderView {
  const refunded = order.refundedMinor > 0;
  return {
    title: "Event cancelled",
    body: refunded
      ? `Refunded ${refundAmount(order)}.`
      : `If money left your account, contact us with reference ${supportReference(order)}.`,
    muted: true,
    primary: refunded ? "receipt" : "contactSupport",
    secondary: null,
  };
}

function refundedView(order: Order): OrderView {
  return {
    title:
      order.refundedMinor > 0 ? `Refunded ${refundAmount(order)}` : "Refunded",
    body: "These tickets are no longer valid.",
    muted: true,
    primary: "receipt",
    secondary: null,
  };
}

/** The buyer's own deadline, so on the phone's clock, not the event's. */
function payByTime(payBy: string | null): string | null {
  if (!payBy || toInstant(payBy).getTime() <= Date.now()) {
    return null;
  }
  return formatEventDate(payBy, null, "time");
}

function pendingView(order: Order): OrderView {
  // Only Shows can say nothing was paid; until it does, assume it might be.
  if (order.paymentStage !== "unpaid") {
    return {
      title: "Shows is checking your payment",
      body: `Bank transfers can take longer. If you've paid, please don't pay again. We'll notify you when it's confirmed. You can find this order in My tickets.${refundNote(order)}`,
      muted: true,
      primary: "myTickets",
      secondary: order.eventCancelled ? null : "continuePayment",
    };
  }

  // Nobody should be sent to pay for an event that is not happening.
  if (order.eventCancelled) {
    return eventCancelledView(order);
  }

  const time = payByTime(order.payBy);
  const notHeld = "Tickets aren't held for you until you pay.";
  const body = time ? `You can finish until ${time}. ${notHeld}` : notHeld;
  return {
    title: "Not paid yet",
    body: `${body}${refundNote(order)}`,
    muted: true,
    primary: "continuePayment",
    secondary: "changeTickets",
  };
}

/** What an order's ticket says, and what its buyer can do next. */
export function orderView(order: Order): OrderView {
  switch (order.state) {
    case "pending":
      return pendingView(order);
    case "paid":
      return {
        title: "Your tickets are confirmed",
        body:
          order.refundedMinor > 0 ? `${refundAmount(order)} refunded` : null,
        muted: false,
        primary: "receipt",
        secondary: null,
      };
    case "refunded":
      return refundedView(order);
    default:
      if (order.eventCancelled) {
        return eventCancelledView(order);
      }
      // Money came back, so it was paid: Shows can report a refunded order as
      // cancelled.
      if (order.refundedMinor > 0) {
        return refundedView(order);
      }
      return {
        title: "This order wasn't completed",
        body: `No tickets were issued. If money left your account, contact us with reference ${supportReference(order)} before trying again.`,
        muted: true,
        primary: "tryAgain",
        secondary: "contactSupport",
      };
  }
}

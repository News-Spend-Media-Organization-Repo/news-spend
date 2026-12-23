import type { TicketOrder } from "@news-spend-media/payload/types";
import type { BasePayload } from "payload";

import { createCheckout, ShowsApiError } from "../../lib/shows/client";
import type { ShowsConfig } from "../../lib/shows/config";
import { settleFromShows } from "../../lib/shows/settle";
import type {
  ShowsCheckout,
  ShowsCheckoutRequest,
  ShowsEvent,
  ShowsSession,
} from "../../lib/shows/types";
import {
  normalizeBookingPhone,
  splitBookingName,
} from "../../lib/ticketBooking";

/**
 * What the checkout and resume procedures share: the buyer's details, and the
 * rules that stop one buyer paying twice for the same tickets.
 */

/** A pending order is reused without asking Shows for this long. */
const ORDER_HOLD_MS = 15 * 60 * 1000;
const NAME_PARTS = /\s+/;

export type TicketLine = { type: string; quantity: number };
type StoredItem = TicketLine & { unitPriceMinor: number };
type Buyer = { name: string; email: string; phone?: string };

type SignedInUser = {
  id: string;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
};

/** `items` is a json column, so read it defensively rather than trusting it. */
export function readItems(value: TicketOrder["items"]): StoredItem[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const items: StoredItem[] = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null) {
      continue;
    }
    const { type, quantity, unitPriceMinor } = entry as {
      type?: unknown;
      quantity?: unknown;
      unitPriceMinor?: unknown;
    };
    if (typeof type !== "string" || typeof quantity !== "number") {
      continue;
    }
    items.push({
      type,
      quantity,
      unitPriceMinor: typeof unitPriceMinor === "number" ? unitPriceMinor : 0,
    });
  }
  return items;
}

function selectionKey(items: TicketLine[]): string {
  return JSON.stringify(
    [...items]
      .sort((left, right) => left.type.localeCompare(right.type))
      .map(({ type, quantity }) => ({ type, quantity }))
  );
}

function sameSelection(order: TicketOrder, selection: TicketLine[]): boolean {
  return selectionKey(readItems(order.items)) === selectionKey(selection);
}

/** The full name to book under, or null when it has no first or last name. */
function bookingName(value: string | null | undefined): string | null {
  const parts = splitBookingName(value ?? "");
  return parts ? `${parts.firstName} ${parts.lastName}` : null;
}

/**
 * The name and phone a booking can use without asking the buyer. Read from the
 * account rather than the session, whose cookie copy can be half an hour old
 * and would ask again for a phone that was just saved.
 */
export async function savedBookingDetails(
  payload: BasePayload,
  user: SignedInUser
): Promise<{ email: string; name: string | null; phone: string | null }> {
  const account = await payload.findByID({
    collection: "users",
    id: user.id,
    depth: 0,
    disableErrors: true,
  });

  let name = bookingName(account?.name ?? user.name);
  if (!name) {
    const { docs } = await payload.find({
      collection: "ticket-orders",
      where: { user: { equals: user.id } },
      sort: "-createdAt",
      limit: 1,
      depth: 0,
    });
    name = bookingName(docs[0]?.buyer?.name);
  }

  return {
    email: user.email ?? "",
    name,
    phone: normalizeBookingPhone(account?.phone ?? user.phone ?? ""),
  };
}

/**
 * Who to book for, or which detail is missing. Something the buyer typed is
 * refused when it is unusable rather than quietly replaced by a saved value.
 */
export async function resolveBuyer(
  payload: BasePayload,
  user: SignedInUser,
  booking: { name?: string; phone?: string } | undefined
): Promise<{ buyer: Required<Buyer>; newPhone: boolean } | "phone" | "name"> {
  const saved = await savedBookingDetails(payload, user);
  const typedName = booking?.name?.trim();
  const typedPhone = booking?.phone?.trim();

  const enteredPhone = typedPhone ? normalizeBookingPhone(typedPhone) : null;
  if (typedPhone && !enteredPhone) {
    return "phone";
  }
  const phone = saved.phone ?? enteredPhone;
  if (!phone) {
    return "phone";
  }

  const name = typedName ? bookingName(typedName) : saved.name;
  if (!name) {
    return "name";
  }
  return {
    buyer: { name, email: saved.email, phone },
    newPhone: saved.phone === null,
  };
}

/**
 * Keep the phone for next time, only on an account that has none. The order
 * already carries it, so a refused write must not cost the buyer the ticket.
 */
export async function saveAccountPhone(
  payload: BasePayload,
  userId: string,
  phone: string
): Promise<void> {
  try {
    const { errors } = await payload.update({
      collection: "users",
      where: {
        and: [
          { id: { equals: userId } },
          { or: [{ phone: { exists: false } }, { phone: { equals: "" } }] },
        ],
      },
      data: { phone },
    });
    // A bulk update reports a refused write instead of throwing it.
    const [error] = errors;
    if (error) {
      throw new Error(error.message);
    }
  } catch (error) {
    console.warn("[events] could not save the booking phone", {
      userId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * What the ticket shows about its event, kept on the order so it still renders
 * after the event is gone from Shows. The chosen date wins over the event.
 */
export function ticketDetails(event: ShowsEvent, session: ShowsSession) {
  const venue = session.location?.venue ?? event.location?.venue ?? null;
  // The event's address belongs to the event's venue; a date held somewhere
  // else must not send the buyer there.
  const eventAddress =
    venue === (event.location?.venue ?? null) ? event.location?.address : null;

  return {
    eventName: event.name,
    eventImageUrl: event.image_url ?? event.image_urls?.[0] ?? null,
    eventVenue: venue,
    eventAddress: session.location?.address ?? eventAddress ?? null,
    eventEndsAt: session.ends_at ?? event.ends_at ?? null,
    eventTimezone: session.timezone ?? null,
  };
}

/** Built from the stored row so a replay sends byte-for-byte the same body. */
function checkoutRequest(
  config: ShowsConfig,
  order: TicketOrder
): ShowsCheckoutRequest {
  const buyer = order.buyer ?? {};
  const [firstName = "", ...rest] = (buyer.name ?? "").trim().split(NAME_PARTS);

  return {
    origin: config.origin,
    return_url: config.returnUrl,
    customer: {
      reference: userIdOf(order),
      first_name: firstName,
      last_name: rest.join(" "),
      email: buyer.email ?? "",
      ...(buyer.phone ? { phone: buyer.phone } : {}),
    },
    items: readItems(order.items).map((item) => ({
      event: order.eventId ?? "",
      inventory: item.type,
      kind: "ticket" as const,
      quantity: item.quantity,
      seats: [],
      session: order.sessionId ?? "",
      session_revision: Number(order.sessionRevision),
    })),
  };
}

/** `user` is a depth-0 relationship, but a populated row would still name it. */
function userIdOf(order: TicketOrder): string {
  return typeof order.user === "string" ? order.user : (order.user?.id ?? "");
}

function isUnknownOutcome(error: unknown): boolean {
  return (
    error instanceof ShowsApiError && error.code === "product_outcome_unknown"
  );
}

/** A 5xx, timeout, or unknown outcome may have created a checkout upstream. */
export function isAmbiguousOutcome(error: unknown): boolean {
  return (
    isUnknownOutcome(error) ||
    (error instanceof ShowsApiError &&
      (error.status === 0 || error.status >= 500))
  );
}

/**
 * Ask Shows for the row's checkout, retrying an unknown outcome once with the
 * same key and body.
 */
export async function requestCheckout(
  config: ShowsConfig,
  order: TicketOrder
): Promise<ShowsCheckout> {
  const request = checkoutRequest(config, order);

  try {
    return await createCheckout(config, request, order.idempotencyKey);
  } catch (error) {
    if (!isUnknownOutcome(error)) {
      throw error;
    }
    // The same key and body make the second call the same checkout.
    return createCheckout(config, request, order.idempotencyKey);
  }
}

/** The link on the row, whether or not it still opens. */
function storedLink(order: TicketOrder): ShowsCheckout | null {
  if (!(order.reference && order.checkoutUrl && order.checkoutExpiresAt)) {
    return null;
  }
  return {
    reference: order.reference,
    checkoutUrl: order.checkoutUrl,
    expiresAt: order.checkoutExpiresAt,
  };
}

/** The link on the row while the buyer can still open it. */
function liveLink(order: TicketOrder, now: number): ShowsCheckout | null {
  const link = storedLink(order);
  return link && Date.parse(link.expiresAt) > now ? link : null;
}

function isPastHold(order: TicketOrder, now: number): boolean {
  const created = Date.parse(order.createdAt);
  return !Number.isFinite(created) || now - created >= ORDER_HOLD_MS;
}

type CheckoutChoice = {
  userId: string;
  eventId: string;
  sessionId: string;
  sessionRevision: string;
  selection: TicketLine[];
};

/**
 * Whether an unpaid order still fits the date as the buyer now sees it. One
 * being checked always does: the buyer may already have paid for it.
 */
function fitsRevision(order: TicketOrder, choice: CheckoutChoice): boolean {
  return (
    order.sessionRevision === choice.sessionRevision ||
    order.paymentStage === "checking"
  );
}

/** The link to reuse without asking Shows: recent, live and for this choice. */
function reusableLink(
  order: TicketOrder,
  choice: CheckoutChoice,
  now: number
): ShowsCheckout | null {
  return !isPastHold(order, now) && fitsRevision(order, choice)
    ? liveLink(order, now)
    : null;
}

/**
 * The stored checkout for this choice, if any, so a live URL is returned even
 * when Shows cannot be reached. The in-lock check stays authoritative.
 */
export async function findStoredCheckout(
  payload: BasePayload,
  choice: CheckoutChoice,
  now: number
): Promise<ShowsCheckout | null> {
  const found = await payload.find({
    collection: "ticket-orders",
    where: {
      and: [
        { user: { equals: choice.userId } },
        { eventId: { equals: choice.eventId } },
        { sessionId: { equals: choice.sessionId } },
        { state: { equals: "pending" } },
        { checkoutUrl: { exists: true } },
      ],
    },
    sort: "-createdAt",
    limit: 20,
    depth: 0,
  });

  for (const order of found.docs) {
    if (!sameSelection(order, choice.selection)) {
      continue;
    }
    const link = reusableLink(order, choice, now);
    if (link) {
      return link;
    }
  }

  return null;
}

/**
 * This buyer's pending orders for the date, after expiring the old ones that
 * never got a payment link. An order Shows knows about is left alone: it may
 * have been paid, and only Shows can say it expired.
 */
export async function reapExpiredOrders(
  payload: BasePayload,
  userId: string,
  sessionId: string,
  now: number
): Promise<TicketOrder[]> {
  const found = await payload.find({
    collection: "ticket-orders",
    where: {
      and: [
        { user: { equals: userId } },
        { sessionId: { equals: sessionId } },
        { state: { equals: "pending" } },
      ],
    },
    sort: "-createdAt",
    limit: 50,
    depth: 0,
  });

  const live: TicketOrder[] = [];
  for (const order of found.docs) {
    if (order.reference || !isPastHold(order, now)) {
      live.push(order);
      continue;
    }
    // Conditional: the row may have moved on since the read.
    await payload.update({
      collection: "ticket-orders",
      where: {
        and: [{ id: { equals: order.id } }, { state: { equals: "pending" } }],
      },
      data: { state: "expired" },
    });
  }

  return live;
}

/** A recent order whose first request to Shows had no clear answer. */
export function findUnansweredOrder(
  pending: TicketOrder[],
  choice: CheckoutChoice
): TicketOrder | undefined {
  return pending.find(
    (order) =>
      !order.reference &&
      order.sessionRevision === choice.sessionRevision &&
      sameSelection(order, choice.selection)
  );
}

/**
 * Save a fresh link on an order that can still use one. `false` when the order
 * closed while Shows was answering; a paid order may keep the new link.
 */
async function storeLink(
  payload: BasePayload,
  id: TicketOrder["id"],
  link: ShowsCheckout
): Promise<boolean> {
  const { docs, errors } = await payload.update({
    collection: "ticket-orders",
    where: {
      and: [{ id: { equals: id } }, { state: { in: ["pending", "paid"] } }],
    },
    data: { checkoutUrl: link.checkoutUrl, checkoutExpiresAt: link.expiresAt },
  });
  const [error] = errors;
  if (error) {
    throw new Error(`Ticket order link update failed: ${error.message}`);
  }
  return docs.length > 0;
}

/**
 * Get a fresh link for an order Shows already knows, by repeating its original
 * request. Null when the order closed meanwhile. Throws, and writes nothing,
 * when Shows refuses or answers with a different purchase.
 */
export async function renewLink(
  payload: BasePayload,
  config: ShowsConfig,
  order: TicketOrder
): Promise<ShowsCheckout | null> {
  const link = await requestCheckout(config, order);
  if (link.reference !== order.reference) {
    console.error("[events] Shows answered a replay with another purchase", {
      reference: order.reference,
      received: link.reference,
    });
    throw new ShowsApiError("Shows returned a different purchase", {
      status: 0,
      code: "purchase_mismatch",
    });
  }
  return (await storeLink(payload, order.id, link)) ? link : null;
}

/** The link to hand back for an order being reused; null when it just closed. */
async function linkForReuse(
  payload: BasePayload,
  config: ShowsConfig,
  order: TicketOrder,
  now: number
): Promise<ShowsCheckout | null> {
  const stored = storedLink(order);
  const mayBePaid = order.state === "paid" || order.paymentStage === "checking";
  if (stored && (mayBePaid || liveLink(order, now))) {
    return stored;
  }

  // Released apps open whatever link they are given, so replace a dead one.
  try {
    return await renewLink(payload, config, order);
  } catch (error) {
    if (!stored) {
      throw error;
    }
    console.warn("[events] could not renew a checkout link", {
      reference: order.reference,
      error: error instanceof Error ? error.message : String(error),
    });
    return stored;
  }
}

/**
 * The buyer's existing order for this choice, when starting another could
 * charge them twice. Null when a new order is safe.
 *
 * Shows is asked first unless the stored link is recent and live. When it
 * cannot be read the order is reused, because it may have been paid.
 */
export async function reuseOrder(
  payload: BasePayload,
  config: ShowsConfig,
  pending: TicketOrder[],
  choice: CheckoutChoice,
  now: number
): Promise<ShowsCheckout | null> {
  for (const order of pending) {
    if (!(order.reference && sameSelection(order, choice.selection))) {
      continue;
    }
    const link = reusableLink(order, choice, now);
    if (link) {
      return link;
    }

    const settled = await settleFromShows(payload, config, order.reference);
    // The result does not name the state, and a webhook may have written it.
    const fresh = await payload.findByID({
      collection: "ticket-orders",
      id: order.id,
      depth: 0,
      disableErrors: true,
    });
    const open =
      fresh?.state === "paid" ||
      (fresh?.state === "pending" &&
        (settled === "failed" || fitsRevision(fresh, choice)));
    if (!(fresh && open)) {
      continue;
    }

    const reused = await linkForReuse(payload, config, fresh, now);
    if (reused) {
      return reused;
    }
  }
  return null;
}

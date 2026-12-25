import type { TicketOrder } from "@news-spend-media/payload/types";
import * as Sentry from "@sentry/node";
import type { Where } from "payload";
import z from "zod";
import type { Context } from "../../context";
import { protectedNoGuestProcedure, publicProcedure } from "../../index";
import { orderWrite } from "../../lib/errorLabel";
import { withKeyedLock } from "../../lib/keyedLock";
import { createRateLimitMiddleware } from "../../lib/ratelimit";
import { cached } from "../../lib/shows/cache";
import {
  getEvent,
  getInventory,
  getSessions,
  listEvents,
  ShowsApiError,
} from "../../lib/shows/client";
import type { ShowsConfig } from "../../lib/shows/config";
import { settleFromShows } from "../../lib/shows/settle";
import type {
  ShowsCheckout,
  ShowsEvent,
  ShowsInventory,
  ShowsPrice,
  ShowsSession,
} from "../../lib/shows/types";
import {
  closeUnsentOrder,
  isCalledOff,
  pointsFor,
  RECHECK_WINDOW_MS,
  recordCheckout,
} from "../../lib/ticketOrders";
import {
  findStoredCheckout,
  findUnansweredOrder,
  isAmbiguousOutcome,
  type OrderCheckout,
  readItems,
  reapExpiredOrders,
  renewLink,
  requestCheckout,
  resolveBuyer,
  returnUrlFor,
  reuseOrder,
  saveAccountPhone,
  savedBookingDetails,
  type TicketLine,
  ticketDetails,
} from "./checkout";

/** v1 sells naira-only, and the list rarely changes enough to need fresher. */
const LIST_TTL_MS = 5 * 60 * 1000;
/** Availability moves, but 15 seconds still shields Shows from a retry loop. */
const INVENTORY_TTL_MS = 15 * 1000;
/** An order read asks Shows for its state no more often than this. */
const ORDER_REFRESH_MS = 30 * 1000;
/** A recent order is likely being paid right now, so it is asked about sooner. */
const YOUNG_ORDER_REFRESH_MS = 5 * 1000;
const YOUNG_ORDER_MS = 15 * 60 * 1000;
/** An event with no end time counts as over this long after it starts. */
const UNTIMED_EVENT_MS = 24 * 60 * 60 * 1000;
/** The most Shows returns. Its list is one page, with no way to ask for more. */
const MAX_LISTED_EVENTS = 100;
const ORDERS_PAGE_SIZE = 20;
const MAX_TICKETS_PER_TYPE = 4;
const MAX_TICKET_LINES = 10;
const CURRENCY = "NGN";

const NOT_FOUND_MESSAGE = "Event not found";
const ORDER_NOT_FOUND_MESSAGE = "Order not found";
const BAD_REQUEST_MESSAGE = "That event request is not valid";
const TOO_MANY_MESSAGE = "Too many requests";
const INSUFFICIENT_STOCK_MESSAGE = "Those tickets are no longer available";
const PHONE_REQUIRED_MESSAGE =
  "Add a phone number to your account to buy tickets.";
const NAME_REQUIRED_MESSAGE = "Add your first and last name to buy tickets.";
const ORDER_CLOSED_MESSAGE = "This order can no longer be continued.";
/** Fixed copy: a Shows message may echo the URL or the buyer's input. */
const UNAVAILABLE_MESSAGE = "Ticketing is temporarily unavailable";

const eventsRateLimit = createRateLimitMiddleware({
  name: "events-read",
  by: "ip",
  maxRequests: 60,
  window: 60_000,
});

/** Checkout taps are rare; the ceiling is per signed-in user. */
const checkoutRateLimit = createRateLimitMiddleware({
  name: "events-checkout",
  maxRequests: 20,
  window: 60_000,
});

/** The order screen polls about every five seconds, so 30 a minute is roomy. */
const orderRateLimit = createRateLimitMiddleware({
  name: "events-order",
  maxRequests: 30,
  window: 60_000,
});

const ordersRateLimit = createRateLimitMiddleware({
  name: "events-orders",
  maxRequests: 30,
  window: 60_000,
});

const eventsErrors = {
  SERVICE_UNAVAILABLE: {
    message: UNAVAILABLE_MESSAGE,
    status: 503,
  },
} as const;

const checkoutErrors = {
  ...eventsErrors,
  INSUFFICIENT_STOCK: {
    message: INSUFFICIENT_STOCK_MESSAGE,
    status: 409,
  },
} as const;

const eventId = z.string().trim().min(1).max(200);

const listInput = z.object({
  q: z.string().trim().min(1).max(120).nullish(),
  place: z.string().trim().min(1).max(120).nullish(),
  category: z.string().trim().min(1).max(80).nullish(),
  startsAfter: z.string().datetime().nullish(),
  startsBefore: z.string().datetime().nullish(),
  free: z.boolean().nullish(),
  onSale: z.boolean().nullish(),
  limit: z.number().int().min(1).max(MAX_LISTED_EVENTS).nullish(),
  // `nullish`, not `optional`: the app's persisted query cache stores an
  // infinite query's page param as JSON, where `undefined` becomes `null`,
  // and every later refetch sends that back. Rejecting it turned every
  // restored list into a 400.
  cursor: z.string().trim().min(1).max(200).nullish(),
});

const getInput = z.object({ id: eventId });

const inventoryInput = z.object({
  eventId,
  sessionId: eventId.optional(),
  revision: z.string().trim().min(1).max(200).optional(),
});

const checkoutInput = z.object({
  eventId,
  sessionId: eventId,
  sessionRevision: z.string().trim().min(1).max(200),
  tickets: z
    .array(
      z.object({
        type: z.string().trim().min(1).max(200),
        quantity: z.number().int().min(1).max(MAX_TICKETS_PER_TYPE),
      })
    )
    .min(1)
    .max(MAX_TICKET_LINES)
    .refine(
      (lines) => new Set(lines.map((line) => line.type)).size === lines.length,
      { message: "A ticket type may appear only once" }
    ),
  // Only what the account is missing. Checked in the handler, so the buyer is
  // told which detail to fix.
  booking: z
    .object({
      name: z.string().max(500).optional(),
      phone: z.string().max(100).optional(),
    })
    .optional(),
});

const orderInput = z.object({ reference: z.string().trim().min(1).max(200) });

const ordersInput = z.object({
  when: z.enum(["upcoming", "past"]),
  // `nullish` for the same persisted page param as `listInput.cursor`.
  page: z.number().int().min(1).nullish(),
});

type ErrorFactory = (options: { message: string }) => unknown;

type ShowsErrorFactories = {
  NOT_FOUND: ErrorFactory;
  BAD_REQUEST: ErrorFactory;
  TOO_MANY_REQUESTS: ErrorFactory;
  INTERNAL_SERVER_ERROR: ErrorFactory;
};

/** v1 is naira-only: an event priced otherwise is not browsable. */
function isNaira(currency: string | null | undefined): boolean {
  return currency == null || currency === CURRENCY;
}

/** Wire prices are decimal strings; the app speaks integer minor units. */
function minorOf(price: ShowsPrice | null | undefined): number | null {
  if (price?.minor == null || price.minor === "") {
    return null;
  }

  const minor = Number(price.minor);
  return Number.isFinite(minor) ? minor : null;
}

function mapEvent(event: ShowsEvent) {
  const fromPriceMinor = minorOf(event.price_from);
  const free = fromPriceMinor === 0;

  return {
    id: event.reference,
    title: event.name,
    description: event.description ?? null,
    venue: event.location?.venue ?? null,
    city: event.location?.city ?? null,
    category: event.category ?? null,
    imageUrl: event.image_url ?? event.image_urls?.[0] ?? null,
    startsAt: event.starts_at,
    endsAt: event.ends_at ?? null,
    currency: CURRENCY,
    fromPriceMinor,
    free,
    onSale: event.availability === "on_sale",
    pointsFrom: free ? 0 : pointsFor(fromPriceMinor ?? 0),
  };
}

function mapSession(session: ShowsSession, eventId: string) {
  return {
    id: session.reference,
    eventId,
    startsAt: session.starts_at,
    endsAt: session.ends_at ?? null,
    currency: CURRENCY,
    fromPriceMinor: null,
    revision: session.revision == null ? null : String(session.revision),
    timezone: session.timezone ?? null,
    salesOpen: session.sales_open !== false,
  };
}

function mapInventory(inventory: ShowsInventory, eventId: string) {
  // Add-ons share the inventory payload but are not saleable as tickets.
  const tiers = inventory.items
    .filter((item) => item.kind == null || item.kind === "ticket")
    .map((item) => {
      const available = item.available_quantity ?? null;

      return {
        id: item.reference,
        name: item.name ?? null,
        priceMinor: minorOf(item.price) ?? 0,
        available,
        soldOut: available === 0,
      };
    });
  const known = tiers.filter((tier) => tier.available != null);

  return {
    eventId: inventory.event ?? eventId,
    sessionId: inventory.session ?? null,
    currency:
      inventory.items.find((item) => item.price?.currency)?.price?.currency ??
      CURRENCY,
    updatedAt: inventory.checked_at ?? null,
    available: known.length
      ? known.reduce((sum, tier) => sum + (tier.available ?? 0), 0)
      : null,
    soldOut: tiers.length > 0 && tiers.every((tier) => tier.soldOut),
    tiers,
  };
}

type OrderState = NonNullable<TicketOrder["state"]>;

const ORDER_STATES: readonly string[] = [
  "pending",
  "paid",
  "expired",
  "cancelled",
  "refunded",
  "failed",
];

function isOrderState(value: unknown): value is OrderState {
  return typeof value === "string" && ORDER_STATES.includes(value);
}

/**
 * The app-facing checkout: the stored fields plus the URL the app watches.
 * `reused` means the buyer already had this order, so nothing new was started.
 */
function checkoutOutput(
  config: ShowsConfig,
  { order, link }: OrderCheckout,
  reused: boolean
) {
  return { ...link, returnUrl: returnUrlFor(config, order), reused };
}

/** Held by everything that starts or renews this buyer's checkout for a date. */
function checkoutLock(userId: string, sessionId: string): string {
  return `checkout:${userId}:${sessionId}`;
}

/**
 * Where a pending order's payment stands. Nothing stored means Shows has not
 * said, and "not paid" may only be claimed when it has.
 */
function pendingDetails(order: TicketOrder, state: OrderState) {
  if (state !== "pending") {
    return { paymentStage: null, payBy: null };
  }
  return {
    paymentStage: order.paymentStage ?? ("checking" as const),
    payBy: order.purchaseExpiresAt ?? null,
  };
}

function mapOrder(order: TicketOrder) {
  const state = isOrderState(order.state) ? order.state : "pending";

  return {
    reference: order.reference ?? "",
    orderReference: order.orderReference ?? null,
    state,
    ...pendingDetails(order, state),
    eventId: order.eventId ?? null,
    eventName: order.eventName ?? null,
    eventCancelled: Boolean(order.eventCancelledAt),
    venue: order.eventVenue ?? null,
    address: order.eventAddress ?? null,
    imageUrl: order.eventImageUrl ?? null,
    endsAt: order.eventEndsAt ?? null,
    timezone: order.eventTimezone ?? null,
    sessionId: order.sessionId ?? null,
    sessionAt: order.sessionAt ?? null,
    items: readItems(order.items),
    amountMinor: order.amountMinor ?? null,
    currency: order.currency ?? CURRENCY,
    refundedMinor: order.refundedMinor ?? 0,
    pointsAwarded: order.pointsAwarded ?? 0,
    pointsReversed: order.pointsReversed ?? 0,
    createdAt: order.createdAt,
    resumeCheckout: resumableCheckout(order, Date.now()),
  };
}

/**
 * One of the buyer's two ticket lists. Every order with a reference is in
 * exactly one. A comparison with a missing value matches nothing in SQL, so
 * each missing time or state is asked for by name.
 */
function ordersWhere(
  userId: string,
  when: "upcoming" | "past",
  now: number
): Where {
  const nowIso = new Date(now).toISOString();
  const untimedCutoff = new Date(now - UNTIMED_EVENT_MS).toISOString();
  const noEnd: Where = { eventEndsAt: { exists: false } };

  const listed: Where =
    when === "upcoming"
      ? {
          and: [
            {
              or: [
                { state: { in: ["pending", "paid"] } },
                // Read as pending, as `mapOrder` does.
                { state: { exists: false } },
              ],
            },
            {
              or: [
                { eventEndsAt: { greater_than: nowIso } },
                {
                  and: [noEnd, { sessionAt: { greater_than: untimedCutoff } }],
                },
                // No times at all: never hide a ticket for missing data.
                { and: [noEnd, { sessionAt: { exists: false } }] },
              ],
            },
            // Not called off while unpaid: that one can no longer be paid. One
            // being checked, or never reported on, may have been paid.
            {
              or: [
                { eventCancelledAt: { exists: false } },
                { state: { equals: "paid" } },
                { paymentStage: { not_equals: "unpaid" } },
              ],
            },
          ],
        }
      : {
          or: [
            { state: { in: ["expired", "cancelled", "refunded", "failed"] } },
            { eventEndsAt: { less_than_equal: nowIso } },
            {
              and: [noEnd, { sessionAt: { less_than_equal: untimedCutoff } }],
            },
            {
              and: [
                {
                  or: [
                    { state: { equals: "pending" } },
                    { state: { exists: false } },
                  ],
                },
                { eventCancelledAt: { exists: true } },
                { paymentStage: { equals: "unpaid" } },
              ],
            },
          ],
        };

  return {
    and: [
      { user: { equals: userId } },
      // `not_equals` alone would let a missing reference through.
      { reference: { exists: true, not_equals: "" } },
      listed,
    ],
  };
}

/** Whether an order read should ask Shows rather than answer from the row. */
function isDueForRefresh(order: TicketOrder, now: number): boolean {
  const age = now - Date.parse(order.createdAt);
  // A bank transfer can land after the order was called expired.
  const open =
    order.state === "pending" ||
    (order.state === "expired" && age < RECHECK_WINDOW_MS);
  if (!open) {
    return false;
  }
  const lastSynced = order.lastSyncedAt
    ? Date.parse(order.lastSyncedAt)
    : Number.NaN;
  const spacing =
    age < YOUNG_ORDER_MS ? YOUNG_ORDER_REFRESH_MS : ORDER_REFRESH_MS;
  const since = now - lastSynced;
  // A time in the future (clock skew, a bad write) must not block the read.
  return !(since >= 0 && since < spacing);
}

/** One order by reference, only when it belongs to this buyer. */
async function findOwnOrder(
  payload: Context["payload"],
  userId: string,
  reference: string
): Promise<TicketOrder | null> {
  const { docs } = await payload.find({
    collection: "ticket-orders",
    where: {
      and: [{ reference: { equals: reference } }, { user: { equals: userId } }],
    },
    limit: 1,
    depth: 0,
  });
  return docs[0] ?? null;
}

/**
 * The buyer's own hosted checkout while it can still be finished: a pending
 * order whose stored link has not expired. Shows resumes the same purchase
 * from it, so a buyer who closed the page early is not stuck waiting.
 */
function resumableCheckout(
  order: TicketOrder,
  now: number
): { url: string; expiresAt: string } | null {
  if (order.state !== "pending" || !order.checkoutUrl || isCalledOff(order)) {
    return null;
  }
  const expires = order.checkoutExpiresAt
    ? Date.parse(order.checkoutExpiresAt)
    : Number.NaN;
  if (!Number.isFinite(expires) || expires <= now) {
    return null;
  }
  return {
    url: order.checkoutUrl,
    expiresAt: order.checkoutExpiresAt as string,
  };
}

/**
 * Shows can still list tickets for something it no longer sells, such as an
 * event that was called off.
 */
function isOffSale(event: ShowsEvent, session: ShowsSession): boolean {
  return event.availability === "not_on_sale" || session.sales_open === false;
}

/**
 * Price a selection against live inventory, or null when a line cannot be
 * fulfilled as asked.
 */
type AppInventory = ReturnType<typeof mapInventory>;

function priceSelection(
  inventory: AppInventory,
  selection: TicketLine[]
): {
  tiers: Map<string, AppInventory["tiers"][number]>;
  amountMinor: number;
} | null {
  const tiers = new Map(
    inventory.tiers.map((tier) => [tier.id, tier] as const)
  );
  let amountMinor = 0;

  for (const line of selection) {
    const tier = tiers.get(line.type);
    if (
      !tier ||
      tier.soldOut ||
      (tier.available != null && tier.available < line.quantity)
    ) {
      return null;
    }
    amountMinor += tier.priceMinor * line.quantity;
  }

  return { tiers, amountMinor };
}

function showsErrorFor(
  error: unknown
): { factory: keyof ShowsErrorFactories; message: string } | null {
  if (!(error instanceof ShowsApiError)) {
    return null;
  }

  if (error.status === 404) {
    return { factory: "NOT_FOUND", message: NOT_FOUND_MESSAGE };
  }
  if (error.status === 422 || error.code === "invalid_input") {
    return { factory: "BAD_REQUEST", message: BAD_REQUEST_MESSAGE };
  }
  if (error.status === 429) {
    return { factory: "TOO_MANY_REQUESTS", message: TOO_MANY_MESSAGE };
  }
  return { factory: "INTERNAL_SERVER_ERROR", message: UNAVAILABLE_MESSAGE };
}

function throwShowsError(error: unknown, errors: ShowsErrorFactories): never {
  const failure = showsErrorFor(error);

  if (!failure) {
    throw error;
  }

  throw errors[failure.factory]({ message: failure.message });
}

async function withShowsErrors<T>(
  load: () => Promise<T>,
  errors: ShowsErrorFactories
): Promise<T> {
  try {
    return await load();
  } catch (error) {
    throwShowsError(error, errors);
  }
}

/** A full list may be missing events, and Shows does not say so. */
async function loadEvents(
  config: ShowsConfig,
  query: Parameters<typeof listEvents>[1]
) {
  const page = await listEvents(config, query);
  if (page.items.length >= MAX_LISTED_EVENTS) {
    Sentry.captureMessage(
      "Shows returned its maximum number of events, so some may be missing",
      "warning"
    );
  }
  return page;
}

export type ListedEvent = ReturnType<typeof mapEvent>;

/** One page of events in the app's own shape, held for a few minutes. */
export async function listedEvents(
  config: ShowsConfig,
  query: z.output<typeof listInput>
): Promise<{ data: ListedEvent[]; nextCursor: string | null }> {
  const page = await cached(
    `events:list:${JSON.stringify(query)}`,
    LIST_TTL_MS,
    Date.now,
    () => loadEvents(config, { ...query, limit: query.limit ?? 20 })
  );
  return {
    data: page.items.filter((event) => isNaira(event.currency)).map(mapEvent),
    nextCursor: page.nextCursor,
  };
}

const list = publicProcedure
  .use(eventsRateLimit)
  .errors(eventsErrors)
  .input(listInput)
  .handler(async ({ input, context, errors }) => {
    const config = context.shows;
    if (!config) {
      throw errors.SERVICE_UNAVAILABLE({ message: UNAVAILABLE_MESSAGE });
    }

    return await withShowsErrors(() => listedEvents(config, input), errors);
  });

const get = publicProcedure
  .use(eventsRateLimit)
  .errors(eventsErrors)
  .input(getInput)
  .handler(async ({ input, context, errors }) => {
    const config = context.shows;
    if (!config) {
      throw errors.SERVICE_UNAVAILABLE({ message: UNAVAILABLE_MESSAGE });
    }

    const [event, sessions] = await withShowsErrors(
      () =>
        Promise.all([
          getEvent(config, input.id),
          getSessions(config, input.id),
        ]),
      errors
    );

    if (!isNaira(event.currency)) {
      throw errors.NOT_FOUND({ message: NOT_FOUND_MESSAGE });
    }

    return {
      ...mapEvent(event),
      sessions: sessions.items.map((session) => mapSession(session, input.id)),
    };
  });

const inventory = publicProcedure
  .use(eventsRateLimit)
  .errors(eventsErrors)
  .input(inventoryInput)
  .handler(async ({ input, context, errors }) => {
    const config = context.shows;
    if (!config) {
      throw errors.SERVICE_UNAVAILABLE({ message: UNAVAILABLE_MESSAGE });
    }

    const result = await withShowsErrors(
      () =>
        cached(
          `events:inventory:${JSON.stringify(input)}`,
          INVENTORY_TTL_MS,
          Date.now,
          () =>
            getInventory(config, input.eventId, input.sessionId, input.revision)
        ),
      errors
    );

    const mapped = mapInventory(result, input.eventId);
    if (!isNaira(mapped.currency)) {
      throw errors.NOT_FOUND({ message: NOT_FOUND_MESSAGE });
    }

    return mapped;
  });

const checkout = protectedNoGuestProcedure
  .use(checkoutRateLimit)
  .errors(checkoutErrors)
  .input(checkoutInput)
  .handler(async ({ input, context, errors }) => {
    const config = context.shows;
    if (!config) {
      throw errors.SERVICE_UNAVAILABLE({ message: UNAVAILABLE_MESSAGE });
    }

    const selection: TicketLine[] = input.tickets
      .map((ticket) => ({ type: ticket.type, quantity: ticket.quantity }))
      .sort((left, right) => left.type.localeCompare(right.type));

    const userId = context.user.id;
    const choice = {
      userId,
      eventId: input.eventId,
      sessionId: input.sessionId,
      sessionRevision: input.sessionRevision,
      selection,
    };

    const early = await findStoredCheckout(context.payload, choice, Date.now());
    if (early) {
      return checkoutOutput(config, early, true);
    }

    // Shows rejects a checkout without these; say so before any Shows call
    // rather than inventing a placeholder the buyer does not own.
    const resolved = await resolveBuyer(
      context.payload,
      context.user,
      input.booking
    );
    if (resolved === "phone") {
      throw errors.BAD_REQUEST({ message: PHONE_REQUIRED_MESSAGE });
    }
    if (resolved === "name") {
      throw errors.BAD_REQUEST({ message: NAME_REQUIRED_MESSAGE });
    }
    const { buyer, newPhone } = resolved;
    if (newPhone) {
      await saveAccountPhone(context.payload, userId, buyer.phone);
    }

    return withKeyedLock(checkoutLock(userId, input.sessionId), async () => {
      // shortcut: the keyed lock is per process, so two instances can still
      // both insert — upgrade to a partial unique index if that shows up in
      // production.
      const now = Date.now();
      const pending = await reapExpiredOrders(
        context.payload,
        userId,
        input.sessionId,
        now
      );

      // Before stock and dates are checked: the buyer's own order may be what
      // is holding the last tickets.
      const reused = await withShowsErrors(
        () => reuseOrder(context.payload, config, pending, choice, now),
        errors
      );
      if (reused) {
        return checkoutOutput(config, reused, true);
      }

      const [available, event, sessions] = await withShowsErrors(
        () =>
          Promise.all([
            getInventory(
              config,
              input.eventId,
              input.sessionId,
              input.sessionRevision
            ),
            getEvent(config, input.eventId),
            getSessions(config, input.eventId),
          ]),
        errors
      );

      const session = sessions.items.find(
        (candidate) => candidate.reference === input.sessionId
      );
      if (!session) {
        throw errors.NOT_FOUND({ message: NOT_FOUND_MESSAGE });
      }

      const inventory = mapInventory(available, input.eventId);
      if (!isNaira(inventory.currency)) {
        throw errors.NOT_FOUND({ message: NOT_FOUND_MESSAGE });
      }

      const priced = isOffSale(event, session)
        ? null
        : priceSelection(inventory, selection);
      if (!priced) {
        throw errors.INSUFFICIENT_STOCK({
          message: INSUFFICIENT_STOCK_MESSAGE,
        });
      }
      const { tiers, amountMinor } = priced;

      const order =
        findUnansweredOrder(pending, choice) ??
        (await orderWrite(() =>
          context.payload.create({
            collection: "ticket-orders",
            data: {
              user: userId,
              clientRef: crypto.randomUUID(),
              idempotencyKey: crypto.randomUUID(),
              state: "pending",
              eventId: input.eventId,
              ...ticketDetails(event, session, sessions.items.length),
              sessionId: input.sessionId,
              sessionRevision: input.sessionRevision,
              sessionAt: session.starts_at,
              items: selection.map((line) => ({
                type: line.type,
                name: tiers.get(line.type)?.name ?? null,
                quantity: line.quantity,
                // ShowsCheckout carries no amount, so the row records the shelf
                // price until the purchase itself confirms what was charged.
                unitPriceMinor: tiers.get(line.type)?.priceMinor ?? 0,
              })),
              amountMinor,
              currency: CURRENCY,
              buyer,
              checkoutOrigin: config.origin,
              checkoutReturnUrl: config.returnUrl,
            },
          })
        ));

      let shown: ShowsCheckout;
      try {
        shown = await requestCheckout(config, order);
      } catch (error) {
        // This row has no reference yet. A 4xx means no checkout exists
        // upstream; anything else may have made one, so the row stays pending
        // for a replay with the same key.
        if (!isAmbiguousOutcome(error)) {
          await closeUnsentOrder(context.payload, order.id, "failed");
        }
        if (
          error instanceof ShowsApiError &&
          error.code === "insufficient_stock"
        ) {
          throw errors.INSUFFICIENT_STOCK({
            message: INSUFFICIENT_STOCK_MESSAGE,
          });
        }
        throwShowsError(error, errors);
      }

      await recordCheckout(context.payload, order.id, shown);

      return checkoutOutput(config, { order, link: shown }, false);
    });
  });

/** Which booking details the app still has to ask this buyer for. */
const bookingDetails = protectedNoGuestProcedure
  .use(orderRateLimit)
  .handler(async ({ context }) => {
    const { email, name, phone } = await savedBookingDetails(
      context.payload,
      context.user
    );
    return {
      email,
      name,
      needsName: name === null,
      needsPhone: phone === null,
    };
  });

/** A fresh Shows link for the buyer's own order. Never starts another order. */
const resume = protectedNoGuestProcedure
  .use(checkoutRateLimit)
  .errors(eventsErrors)
  .input(orderInput)
  .handler(async ({ input, context, errors }) => {
    const config = context.shows;
    if (!config) {
      throw errors.SERVICE_UNAVAILABLE({ message: UNAVAILABLE_MESSAGE });
    }

    const found = await findOwnOrder(
      context.payload,
      context.user.id,
      input.reference
    );
    if (!found) {
      throw errors.NOT_FOUND({ message: ORDER_NOT_FOUND_MESSAGE });
    }

    return withKeyedLock(
      checkoutLock(context.user.id, found.sessionId ?? ""),
      async () => {
        // Read again: a checkout that held the lock may have closed it.
        const row = await findOwnOrder(
          context.payload,
          context.user.id,
          input.reference
        );
        const open = row?.state === "pending" || row?.state === "paid";
        if (!(row && open) || isCalledOff(row)) {
          throw errors.BAD_REQUEST({ message: ORDER_CLOSED_MESSAGE });
        }

        const link = await withShowsErrors(
          () => renewLink(context.payload, config, row),
          errors
        );
        if (!link) {
          throw errors.BAD_REQUEST({ message: ORDER_CLOSED_MESSAGE });
        }
        return link;
      }
    );
  });

const order = protectedNoGuestProcedure
  .use(orderRateLimit)
  .errors(eventsErrors)
  .input(orderInput)
  .handler(async ({ input, context, errors }) => {
    const config = context.shows;
    if (!config) {
      throw errors.SERVICE_UNAVAILABLE({ message: UNAVAILABLE_MESSAGE });
    }

    const row = await findOwnOrder(
      context.payload,
      context.user.id,
      input.reference
    );
    if (!row) {
      throw errors.NOT_FOUND({ message: ORDER_NOT_FOUND_MESSAGE });
    }

    if (!isDueForRefresh(row, Date.now())) {
      return mapOrder(row);
    }

    // The read must survive a Shows outage; settle logs the failure and the
    // next poll retries.
    const result = await settleFromShows(
      context.payload,
      config,
      input.reference
    );
    if (result === "failed") {
      return mapOrder(row);
    }

    const updated = await context.payload.findByID({
      collection: "ticket-orders",
      id: row.id,
      depth: 0,
      disableErrors: true,
    });
    return mapOrder(updated ?? row);
  });

/** The buyer's tickets, from our own rows: it works when Shows is down. */
const orders = protectedNoGuestProcedure
  .use(ordersRateLimit)
  .input(ordersInput)
  .handler(async ({ input, context }) => {
    // Soonest first by start, so an order with no start sorts last (Postgres
    // puts nulls last ascending). `id` keeps pages stable between equal dates.
    const sort =
      input.when === "upcoming"
        ? ["sessionAt", "eventEndsAt", "id"]
        : ["-createdAt", "-id"];
    const found = await context.payload.find({
      collection: "ticket-orders",
      where: ordersWhere(context.user.id, input.when, Date.now()),
      sort,
      limit: ORDERS_PAGE_SIZE,
      page: input.page ?? 1,
      depth: 0,
    });
    const docs: TicketOrder[] = found.docs;

    return {
      // No payment links in bulk: only the order screen hands one out.
      data: docs.map((doc) => ({ ...mapOrder(doc), resumeCheckout: null })),
      nextPage: found.nextPage ?? null,
    };
  });

export const eventsRouter = {
  list,
  get,
  inventory,
  bookingDetails,
  checkout,
  resume,
  order,
  orders,
};

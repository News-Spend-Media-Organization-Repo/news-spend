import { getPayload } from "@news-spend-media/payload";
import type { BasePayload, Where } from "payload";
import { errorLabel } from "../../lib/errorLabel";
import type { ShowsConfig } from "../../lib/shows/config";
import { showsConfigFromEnv } from "../../lib/shows/config";
import { settleFromShows } from "../../lib/shows/settle";
import { verifyShowsSignature } from "../../lib/shows/signature";
import {
  applyOrderState,
  stampUnpaidEventCancelled,
} from "../../lib/ticketOrders";
import { notifyTicketPaid } from "../../lib/ticketPaidNotice";

/** A webhook envelope is small; anything larger is not a Shows event. */
const MAX_BODY_BYTES = 1024 * 1024;
/** One slow read must not use up the whole delivery. */
const READ_TIMEOUT_MS = 5000;
/**
 * Shows waits 10 seconds for an answer. A delivery makes two reads, or four
 * when a cancellation has to be confirmed, and each may be retried, so all of
 * them share one budget that leaves a second for our own writes. Running out
 * is a failed read: the handler answers 503 and Shows delivers again.
 */
const READ_BUDGET_MS = 9000;

/**
 * The envelope Shows wraps every webhook event in.
 *
 * Only the fields the app acts on are typed; `aggregate` names the object the
 * event is about and the version used to order events.
 */
export type ShowsWebhookEnvelope = {
  id: string;
  type: string;
  schema_version: string;
  environment: string;
  project: string;
  occurred_at: string;
  aggregate: {
    type: string;
    reference: string;
    /** Decimal string, per the webhook docs. */
    version?: string;
  } | null;
  /** Event-specific body: the purchase reference and the reported state. */
  data: Record<string, unknown> | null;
};

/**
 * `failed` means "signed and ours, but not applied yet" — Shows could not be
 * read, for example. The handler asks Shows to retry that one; it is never
 * silently acknowledged.
 */
export type ShowsApplyResult = "applied" | "ignored" | "failed";

export type ShowsApplyEvent = (
  event: ShowsWebhookEnvelope
) => Promise<ShowsApplyResult> | ShowsApplyResult;

function nonEmpty(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Read the purchase and, if Shows committed one, the order — then let the one
 * settle function decide. The webhook never computes money from its own body:
 * it carries none.
 */
async function settlePurchase(
  payload: BasePayload,
  event: ShowsWebhookEnvelope,
  shows: ShowsConfig | null
): Promise<ShowsApplyResult> {
  const purchase = nonEmpty(event.data?.purchase);
  if (!purchase) {
    console.warn("[events] Shows webhook has no purchase reference", {
      id: event.id,
      type: event.type,
    });
    return "ignored";
  }

  const { docs } = await payload.find({
    collection: "ticket-orders",
    where: { reference: { equals: purchase } },
    limit: 1,
    depth: 0,
  });
  if (!docs[0]) {
    console.warn("[events] Shows webhook names an unknown purchase", {
      id: event.id,
      type: event.type,
      reference: purchase,
    });
    return "ignored";
  }

  if (!shows) {
    console.warn("[events] Shows webhook cannot read Shows", {
      id: event.id,
      type: event.type,
      reason: "no credential configured",
    });
    return "failed";
  }

  return await settleFromShows(payload, shows, purchase, (order) => {
    // Not awaited: Shows allows 10 seconds for the answer.
    notifyTicketPaid(payload, order);
  });
}

async function applyExpiry(
  payload: BasePayload,
  event: ShowsWebhookEnvelope
): Promise<ShowsApplyResult> {
  const purchase = nonEmpty(event.data?.purchase);
  if (!purchase) {
    return "ignored";
  }

  const { docs } = await payload.find({
    collection: "ticket-orders",
    where: { reference: { equals: purchase } },
    limit: 1,
    depth: 0,
  });
  // An order that already left pending cannot be expired afterwards.
  if (docs[0]?.state !== "pending") {
    return "ignored";
  }
  const result = await applyOrderState(payload, {
    reference: purchase,
    state: "expired",
  });
  // Only a cancellation can come back unconfirmed.
  return result === "unconfirmed" ? "ignored" : result;
}

/** Cancelling is a write per order, so one delivery gets a bounded budget. */
const CANCEL_BATCH = 100;
const CANCEL_LIMIT = 500;

async function applyCancellation(
  payload: BasePayload,
  event: ShowsWebhookEnvelope
): Promise<ShowsApplyResult> {
  // The event reference is in `data.event`; the aggregate names the same
  // event. Older synthetic payloads used `event_id`, so accept that too.
  const eventId =
    nonEmpty(event.data?.event) ??
    nonEmpty(event.data?.event_id) ??
    (event.aggregate?.type === "event" ? event.aggregate.reference : null);
  if (!eventId) {
    return "ignored";
  }

  // Pending and expired orders are included: either can still be paid after the
  // event is called off, and must not then read as a valid ticket.
  const uncancelled: Where = {
    and: [
      { eventId: { equals: eventId } },
      { state: { in: ["paid", "pending", "expired"] } },
      { eventCancelledAt: { exists: false } },
    ],
  };
  let applied = false;
  let processed = 0;

  while (processed < CANCEL_LIMIT) {
    // Page one each time: stamping a row takes it out of the filter, so the
    // next batch moves up rather than being skipped by a growing page number.
    const { docs: orders } = await payload.find({
      collection: "ticket-orders",
      where: uncancelled,
      limit: CANCEL_BATCH,
      page: 1,
      depth: 0,
    });

    let progressed = false;
    for (const row of orders) {
      processed += 1;
      if (row.state === "pending" || row.state === "expired") {
        const stamped = await stampUnpaidEventCancelled(
          payload,
          row,
          row.state
        );
        applied ||= stamped;
        // Unstamped means its state changed since the read; the next query
        // finds it again in its new state.
        progressed = true;
        continue;
      }
      if (!row.reference) {
        continue;
      }
      const result = await applyOrderState(payload, {
        reference: row.reference,
        state: "cancelled",
        eventCancelled: true,
      });
      applied ||= result === "applied";
      progressed ||= result === "applied";
    }

    // Nothing in this batch could be cancelled (for example a paid row with no
    // reference); stop rather than querying the same rows for ever.
    if (!progressed) {
      break;
    }
  }

  if (processed >= CANCEL_LIMIT) {
    // A full budget means there is more to do than one delivery can hold.
    // Failing the event asks Shows to redeliver, and the next delivery resumes
    // from the rows not yet stamped instead of repeating this budget.
    const { totalDocs } = await payload.count({
      collection: "ticket-orders",
      where: uncancelled,
    });
    payload.logger.warn(
      `event cancellation paused after ${CANCEL_LIMIT} orders; ${totalDocs} still to update for ${eventId}`
    );
    return "failed";
  }

  // Points are deliberately untouched: Shows' refund event is the only thing
  // that takes money (and points) back.
  return applied ? "applied" : "ignored";
}

/**
 * Deliveries are not deduplicated by event id here: `applyOrderState` is
 * idempotent and keyed on the purchase reference, so a redelivery changes
 * nothing. The one exception is per-row writes, which is why cancellation is
 * budgeted rather than repeated forever.
 */
export async function applyEvent(
  event: ShowsWebhookEnvelope,
  injected?: BasePayload,
  shows: ShowsConfig | null = showsConfigFromEnv()
): Promise<ShowsApplyResult> {
  const payload = injected ?? (await getPayload());
  const config = shows
    ? {
        ...shows,
        timeoutMs: READ_TIMEOUT_MS,
        deadlineAt: Date.now() + READ_BUDGET_MS,
      }
    : null;

  switch (event.type) {
    case "order.transitioned":
    case "refund.updated":
      return await settlePurchase(payload, event, config);
    case "purchase.expired":
      return await applyExpiry(payload, event);
    case "event.cancelled":
      return await applyCancellation(payload, event);
    default:
      // Includes event.updated, inventory.sold_out, earnings.paid,
      // webhook.test and any newer event type.
      return "ignored";
  }
}

/**
 * Shows' ticketing webhook.
 *
 * Called by Shows, never by the app, and unauthenticated in the usual sense:
 * Shows holds no session with us, so the HMAC over the exact bytes it sent is
 * the ONLY thing between a forged request and a paid order or awarded points.
 * The body is read as text and verified before it is parsed; nothing is read
 * out of it before the signature passes.
 *
 * Status codes are a retry protocol: 2xx for anything already dealt with
 * (including a signed event we cannot act on), 401 only for a bad signature,
 * 405 for the wrong method, 413 for a body larger than a Shows event, and 503
 * when the secret is missing, the signature is genuine but stale, or Shows
 * cannot be read yet. A 5xx is only for a fault on our side.
 */
export async function showsWebhookHandler(
  req: Request,
  apply: ShowsApplyEvent = applyEvent
): Promise<Response> {
  const secret = process.env.SHOWS_WEBHOOK_SECRET?.trim();
  if (!secret) {
    // Nothing is configured, so nothing can be verified. Accepting it would be
    // pretending; 503 lets Shows retry once we are wired up.
    return json({ message: "Webhook is not configured" }, 503);
  }

  if (req.method !== "POST") {
    return json({ message: "Method not allowed" }, 405);
  }

  const declared = req.headers.get("content-length");
  if (declared !== null) {
    const length = Number(declared);
    if (!Number.isSafeInteger(length) || length > MAX_BODY_BYTES) {
      return json({ message: "Body too large" }, 413);
    }
  }

  const rawBody = await req.text();
  // The header can be absent or wrong, so the bytes that actually arrived are
  // the real limit. HMAC over an unbounded body would be free work for anyone.
  if (Buffer.byteLength(rawBody, "utf-8") > MAX_BODY_BYTES) {
    return json({ message: "Body too large" }, 413);
  }

  const verdict = verifyShowsSignature(
    rawBody,
    req.headers,
    secret,
    Math.floor(Date.now() / 1000)
  );

  if (verdict === "bad") {
    // The verifier logs which check failed; never the body or the signature.
    return json({ message: "Unauthorized" }, 401);
  }

  if (verdict === "stale") {
    // The signature is genuine but outside the window. Shows retries anything
    // that is not 2xx, so a 503 asks for a fresh delivery; a 401 would be
    // treated as permanent.
    console.warn("[events] Shows webhook rejected", {
      reason: "timestamp outside the accepted window",
    });
    return json({ message: "Stale signature" }, 503);
  }

  // Synthetic sends use sample references and must never move money.
  if (req.headers.get("shows-webhook-test")?.trim().toLowerCase() === "true") {
    console.info("[events] Shows webhook test");
    return json({ message: "Nothing to do", acknowledged: true }, 200);
  }

  const envelope = parseEnvelope(rawBody);
  if (!envelope) {
    // Signed, but not something we can act on. Acknowledged so Shows stops
    // retrying; the body is not logged because it may carry buyer details.
    console.warn("[events] Shows webhook ignored", {
      reason: "body is not a usable envelope",
    });
    return json({ message: "Nothing to do", acknowledged: true }, 200);
  }

  // Another environment's or another project's event must never move our
  // money, even signed. Only configured values are compared, so a partial
  // setup still works; a missing envelope value is a mismatch.
  const expectedEnvironment = process.env.SHOWS_ENV?.trim();
  const expectedProject = process.env.SHOWS_PROJECT_ID?.trim();
  if (
    (expectedEnvironment && envelope.environment !== expectedEnvironment) ||
    (expectedProject && envelope.project !== expectedProject)
  ) {
    // The received ids are not secret, and without them a misconfigured
    // SHOWS_PROJECT_ID silently drops every real event (28 Nov 2026: it held
    // an API key id, so every paid and expired webhook was ignored).
    console.warn("[events] Shows webhook ignored", {
      id: envelope.id,
      type: envelope.type,
      reason: "environment or project mismatch",
      received: {
        environment: envelope.environment,
        project: envelope.project,
      },
      expected: {
        environment: expectedEnvironment ?? null,
        project: expectedProject ?? null,
      },
    });
    return json({ message: "Ignored", acknowledged: true }, 200);
  }

  if (envelope.type === "webhook.test") {
    // The key-rotation probe: prove we verified it, do nothing else.
    console.info("[events] Shows webhook test", {
      id: envelope.id,
      type: envelope.type,
    });
    return json({ message: "Nothing to do", acknowledged: true }, 200);
  }

  try {
    const result = await apply(envelope);
    if (result === "failed") {
      console.warn("[events] Shows webhook deferred", {
        id: envelope.id,
        type: envelope.type,
      });
      return json({ message: "Could not process the webhook" }, 503);
    }
    console.info("[events] Shows webhook", {
      id: envelope.id,
      type: envelope.type,
    });
    return json({ message: "Processed", result }, 200);
  } catch (error) {
    // A real fault on our side: 5xx so Shows retries rather than dropping a
    // payment confirmation.
    console.error("[events] Shows webhook failed", {
      id: envelope.id,
      type: envelope.type,
      error: errorLabel(error),
    });
    return json({ message: "Could not process the webhook" }, 500);
  }
}

function parseData(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseAggregate(value: unknown): ShowsWebhookEnvelope["aggregate"] {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const record = value as Record<string, unknown>;
  const type = nonEmpty(record.type);
  const reference = nonEmpty(record.reference);
  if (!(type && reference)) {
    return null;
  }

  const version = nonEmpty(record.version);
  return version === null ? { type, reference } : { type, reference, version };
}

/**
 * Read a verified body. Every field is checked, never asserted: even a signed
 * body is JSON from the public internet. `id` and `type` are what make it
 * actionable; the rest is kept for the effects and may be absent in a newer
 * schema.
 */
function parseEnvelope(rawBody: string): ShowsWebhookEnvelope | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return null;
  }

  if (typeof parsed !== "object" || parsed === null) {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  const id = nonEmpty(record.id);
  const type = nonEmpty(record.type);
  if (!(id && type)) {
    return null;
  }

  return {
    id,
    type,
    schema_version: nonEmpty(record.schema_version) ?? "",
    environment: nonEmpty(record.environment) ?? "",
    project: nonEmpty(record.project) ?? "",
    occurred_at: nonEmpty(record.occurred_at) ?? "",
    aggregate: parseAggregate(record.aggregate),
    data: parseData(record.data),
  };
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

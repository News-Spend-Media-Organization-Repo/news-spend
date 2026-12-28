import { getPayload } from "@news-spend-media/payload";
import { Cron } from "croner";
import type { BasePayload, Where } from "payload";

import { errorLabel } from "../lib/errorLabel";
import type { ShowsConfig } from "../lib/shows/config";
import { showsConfigFromEnv } from "../lib/shows/config";
import { settleFromShows } from "../lib/shows/settle";
import { RECHECK_WINDOW_MS } from "../lib/ticketOrders";
import { notifyTicketPaid } from "../lib/ticketPaidNotice";

/**
 * Reconcile orders a webhook missed.
 *
 * The webhook is the primary source, but a lost delivery leaves a pending row
 * behind and a crash between storing `paid` and awarding points leaves the
 * points unpaid. An order we called expired can also still be paid, by a slow
 * bank transfer for example. All are picked up here: Shows is read through the
 * same `settleFromShows` the webhook and the order screen use, and the ticket
 * order state module remains the only state writer, so a replay is idempotent
 * and the award follows the same rules as a webhook.
 */

const STALE_AFTER_MS = 30 * 1000;
const DEFAULT_MAX_AGE_HOURS = RECHECK_WINDOW_MS / (60 * 60 * 1000);
const MAX_ROWS = 50;

export type ReconcileOptions = {
  now?: Date;
  maxAgeHours?: number;
  limit?: number;
  /** Injection seam, same as the events router's `context.shows`. */
  shows?: ShowsConfig | null;
};

/**
 * Paid rows whose award never landed: the webhook stored `paid` but crashed
 * before the points, or an earlier award attempt threw before stamping. These
 * are the money-recovery rows, so they get their own budget and cannot be
 * crowded out by abandoned checkouts that still read `pending`.
 */
async function findPaidRecovery(
  payload: BasePayload,
  now: Date,
  maxAgeHours: number,
  limit: number
) {
  if (limit <= 0) {
    return [];
  }

  const windowStart = new Date(
    now.getTime() - maxAgeHours * 60 * 60 * 1000
  ).toISOString();

  const { docs } = await payload.find({
    collection: "ticket-orders",
    where: {
      and: [
        { reference: { exists: true } },
        { createdAt: { greater_than: windowStart } },
        { state: { equals: "paid" } },
        { pointsAwarded: { equals: 0 } },
        { awardAttemptedAt: { exists: false } },
      ],
    },
    sort: "createdAt",
    limit,
    depth: 0,
  });

  return docs;
}

/**
 * Rows in `state` that are inside the window and due another look, the least
 * recently checked first.
 *
 * The job runs far less often than rows go stale, so every unfinished row is
 * due on every run. Oldest-created first would re-read the same rows each time
 * and never reach the rest. Rows never checked come before all others; that
 * takes two queries because Postgres sorts nulls last.
 */
async function findLeastRecentlyChecked(
  payload: BasePayload,
  state: "pending" | "expired",
  now: Date,
  maxAgeHours: number,
  limit: number
) {
  if (limit <= 0) {
    return [];
  }

  const staleBefore = new Date(now.getTime() - STALE_AFTER_MS).toISOString();
  const windowStart = new Date(
    now.getTime() - maxAgeHours * 60 * 60 * 1000
  ).toISOString();
  const inWindow: Where[] = [
    { reference: { exists: true } },
    { createdAt: { greater_than: windowStart } },
    { state: { equals: state } },
  ];

  const { docs: neverChecked } = await payload.find({
    collection: "ticket-orders",
    where: {
      and: [
        ...inWindow,
        { lastSyncedAt: { exists: false } },
        { createdAt: { less_than: staleBefore } },
      ],
    },
    sort: "createdAt",
    limit,
    depth: 0,
  });

  const remaining = limit - neverChecked.length;
  if (remaining <= 0) {
    return neverChecked;
  }

  const { docs: checked } = await payload.find({
    collection: "ticket-orders",
    where: {
      and: [
        ...inWindow,
        { lastSyncedAt: { exists: true } },
        { lastSyncedAt: { less_than: staleBefore } },
      ],
    },
    sort: "lastSyncedAt",
    limit: remaining,
    depth: 0,
  });

  return [...neverChecked, ...checked];
}

type RowOutcome = "changed" | "unchanged" | "failed";

/**
 * Reconcile one row. A successful read that leaves the row pending or expired
 * stamps `lastSyncedAt`, which sends it to the back of the queue in
 * `findLeastRecentlyChecked`. A failed read does not, so it is retried first.
 */
async function reconcileRow(
  payload: BasePayload,
  row: {
    id: string | number;
    reference?: string | null;
    state?: string | null;
  },
  shows: ShowsConfig
): Promise<RowOutcome> {
  const reference = row.reference;
  if (!reference) {
    return "unchanged";
  }

  // Captured before the write: settle may move the row on.
  const previousState = row.state;
  const outcome = await settleFromShows(payload, shows, reference, (order) => {
    // Not awaited: the next row must not wait on a push.
    notifyTicketPaid(payload, order);
  });
  if (outcome === "failed") {
    return "failed";
  }

  const fresh = await payload.findByID({
    collection: "ticket-orders",
    id: row.id,
    depth: 0,
    disableErrors: true,
  });
  return fresh && fresh.state !== previousState ? "changed" : "unchanged";
}

export async function reconcileTicketOrders(
  payload: BasePayload,
  options: ReconcileOptions = {}
): Promise<{ checked: number; changed: number; failed: number }> {
  const now = options.now ?? new Date();
  const maxAgeHours = options.maxAgeHours ?? DEFAULT_MAX_AGE_HOURS;
  const limit = Math.min(options.limit ?? MAX_ROWS, MAX_ROWS);
  const shows =
    options.shows === undefined ? showsConfigFromEnv() : options.shows;

  const result = { checked: 0, changed: 0, failed: 0 };
  if (!shows) {
    payload.logger.warn(
      "ticket order reconcile skipped: no Shows credential or base URL configured"
    );
    return result;
  }

  const paid = await findPaidRecovery(payload, now, maxAgeHours, limit);
  // Pending rows a webhook never reached.
  const pending = await findLeastRecentlyChecked(
    payload,
    "pending",
    now,
    maxAgeHours,
    limit - paid.length
  );
  // Rows we called expired that Shows may since have been paid for.
  const expired = await findLeastRecentlyChecked(
    payload,
    "expired",
    now,
    maxAgeHours,
    limit - paid.length - pending.length
  );
  // Money recovery first, the long shots last.
  const rows = [...paid, ...pending, ...expired];

  for (const row of rows) {
    result.checked += 1;
    try {
      const outcome = await reconcileRow(payload, row, shows);
      if (outcome === "changed") {
        result.changed += 1;
      } else if (outcome === "failed") {
        result.failed += 1;
      }
    } catch (error) {
      result.failed += 1;
      payload.logger.error(
        { error: errorLabel(error) },
        `ticket order reconcile failed for ${row.reference}`
      );
    }
  }

  return result;
}

export function startTicketOrderReconcileJob(): Cron {
  const expr = "*/15 * * * *";

  // see trending.ts: an unhandled rejection here exits the process
  const job = new Cron(
    expr,
    {
      catch: (error: unknown) =>
        console.error("ticket order reconcile job failed", errorLabel(error)),
    },
    async () => {
      try {
        // inside the try: getPayload() throws when Postgres is unreachable
        const payload = await getPayload();
        const result = await reconcileTicketOrders(payload);

        if (result.changed > 0 || result.failed > 0) {
          payload.logger.info(
            `ticket order reconcile: checked ${result.checked}, changed ${result.changed}, failed ${result.failed}`
          );
        }
      } catch (error) {
        console.error("ticket order reconcile job failed", errorLabel(error));
      }
    }
  );

  return job;
}

export default startTicketOrderReconcileJob;

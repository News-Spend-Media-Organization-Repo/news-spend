import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useState } from "react";
import { orpc } from "#/lib/orpc";
import { listedEvent, usePrefetchSessionInventory } from "./eventCache";
import { formatEventDate } from "./eventDate";
import {
  closedLabel,
  type EventSession,
  firstSession,
  sessionBookable,
} from "./eventSales";
import {
  fitToStock,
  initialQuantities,
  type Quantities,
  setQuantity,
  stockNotice,
  type TicketTier,
} from "./selection";

/** Prices saved longer ago than this wait for fresh ones before Pay. */
const PRICES_FRESH_MS = 60_000;

const NO_LONGER_AVAILABLE = "Those tickets are no longer available";

function weekdayOf(session: EventSession): string {
  return (
    formatEventDate(session.startsAt, session.timezone, "fullWeekday") ??
    "that date"
  );
}

function closedDateNotice(session: EventSession | undefined): string {
  const day = session ? weekdayOf(session) : "that date";
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} is no longer on sale`;
}

export type TicketChoiceParams = {
  id: string;
  sessionId?: string;
  quantities?: Quantities;
};

/**
 * The date and tickets being chosen, kept true to what is on sale. Something
 * that stops being available is emptied and explained, never swapped for
 * something else. The adjustments run while rendering, so no frame shows, and
 * no tap can send, a choice that does not match the prices on screen.
 */
export function useTicketChoice(params: TicketChoiceParams) {
  const eventId = params.id;
  const now = Date.now();
  const queryClient = useQueryClient();

  // `undefined` is a choice not made yet; `null` and `{}` are ones emptied.
  const [session, setSession] = useState<EventSession | null | undefined>();
  const [quantities, setQuantities] = useState(params.quantities);
  const [notice, setNotice] = useState<string | null>(null);
  /** Names seen on any date, for a type that a later date does not have. */
  const [names, setNames] = useState<Record<string, string>>({});
  /** The stock the quantities were last checked against. */
  const [checked, setChecked] = useState<TicketTier[] | null>(null);
  /** When checkout was refused for stock, until newer stock is in. */
  const [refusedAt, setRefusedAt] = useState<number | null>(null);

  const eventQuery = useQuery({
    ...orpc.events.get.queryOptions({ input: { id: eventId } }),
    placeholderData: () => listedEvent(queryClient, eventId),
  });
  const event = eventQuery.data;
  const sessions = eventQuery.isPlaceholderData ? undefined : event?.sessions;
  usePrefetchSessionInventory(eventId, sessions);

  // The date's own stock is only looked at once the date itself is settled.
  let dateChanged = false;
  if (sessions) {
    const wantedId = session === undefined ? params.sessionId : session?.id;
    const wanted = sessions.find(({ id }) => id === wantedId);
    const current = wanted && sessionBookable(wanted, now) ? wanted : undefined;

    if (wantedId && !current) {
      dateChanged = true;
      setSession(null);
      setNotice(closedDateNotice(wanted ?? session ?? undefined));
      setRefusedAt(null);
    } else if (current && current !== session) {
      // Also a newer revision of the same date.
      dateChanged = true;
      setSession(current);
    } else if (session === undefined && !wantedId) {
      const first = firstSession(sessions, now);
      if (first) {
        setSession(first);
      }
    }
  }

  const inventoryQuery = useQuery({
    ...orpc.events.inventory.queryOptions({
      input: {
        eventId,
        sessionId: session?.id,
        revision: session?.revision ?? undefined,
      },
    }),
    enabled: Boolean(sessions && session),
    placeholderData: keepPreviousData,
  });
  const outdated =
    now - inventoryQuery.dataUpdatedAt > PRICES_FRESH_MS &&
    (inventoryQuery.fetchStatus !== "idle" || inventoryQuery.isError);
  // The previous date's types stay on screen, dimmed, while this one loads;
  // only `tiers` (this date's, and recent) may be chosen from.
  const shownTiers = session ? inventoryQuery.data?.tiers : undefined;
  const tiers =
    sessions && !inventoryQuery.isPlaceholderData && !outdated
      ? shownTiers
      : undefined;

  if (dateChanged) {
    // Rendering again with the new date.
  } else if (tiers && session && tiers !== checked) {
    setChecked(tiers);
    const named = tiers.flatMap(({ id, name }) => (name ? [[id, name]] : []));
    setNames((seen) => ({ ...seen, ...Object.fromEntries(named) }));

    if (quantities === undefined) {
      const initial = initialQuantities(tiers);
      if (Object.keys(initial).length > 0) {
        setQuantities(initial);
      }
    } else {
      const fit = fitToStock(quantities, tiers);
      if (fit.removed.length > 0) {
        setQuantities(fit.quantities);
        setNotice(stockNotice(quantities, tiers, names, weekdayOf(session)));
        setRefusedAt(null);
      }
    }
  } else if (
    tiers &&
    refusedAt !== null &&
    !eventQuery.isFetching &&
    !inventoryQuery.isFetching &&
    !inventoryQuery.isError &&
    inventoryQuery.dataUpdatedAt >= refusedAt
  ) {
    // Newer stock still looks fine, but Shows said no: the server may have
    // answered from its short cache. Which type ran out is not known.
    setQuantities({});
    setNotice(NO_LONGER_AVAILABLE);
    setRefusedAt(null);
  }

  const failed =
    inventoryQuery.isError &&
    !inventoryQuery.isFetching &&
    (!tiers || refusedAt !== null);

  return {
    event,
    eventQuery,
    sessions,
    session: session ?? null,
    closed: event && sessions ? closedLabel(event, now) : null,
    quantities: quantities ?? {},
    notice,
    shownTiers,
    /** This date's own prices are in, and the quantities fit them. */
    settled: Boolean(tiers) && refusedAt === null,
    failed,
    retryPrices: () => inventoryQuery.refetch(),
    selectSession: (next: EventSession) => {
      setSession(next);
      setNotice(null);
      setRefusedAt(null);
    },
    changeQuantity: (tier: TicketTier, quantity: number) => {
      setQuantities((current) => setQuantity(current ?? {}, tier, quantity));
      setNotice(null);
    },
    recheckStock: () => {
      setRefusedAt(Date.now());
      eventQuery.refetch();
      inventoryQuery.refetch();
    },
  };
}

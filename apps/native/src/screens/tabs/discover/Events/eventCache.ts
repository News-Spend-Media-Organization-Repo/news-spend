import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { orpc, type RouterOutputs } from "#/lib/orpc";
import { flattenPages } from "#/utils/flattenPages";

type EventsPage = RouterOutputs["events"]["list"];
type EventDetail = RouterOutputs["events"]["get"];

/**
 * Dates past this many are left to load when picked; an event with dozens of
 * sessions should not spend the read rate limit on dates nobody opens.
 */
const PREFETCH_SESSIONS = 6;

/** The server's own cache time: asking again sooner gets the same answer. */
const PREFETCH_FRESH_MS = 15_000;

/**
 * The event as the list already knows it, so the detail screen can draw its
 * name, image, venue and date the moment it opens. Sessions are not part of
 * a list row, so they stay empty until the real detail arrives.
 */
export function listedEvent(
  queryClient: QueryClient,
  id: string
): EventDetail | undefined {
  const cached = queryClient.getQueriesData<InfiniteData<EventsPage>>({
    queryKey: orpc.events.list.key(),
  });

  for (const [, data] of cached) {
    const row = flattenPages(data?.pages, (page) => page.data).find(
      (event) => event.id === id
    );
    if (row) {
      return { ...row, sessions: [] };
    }
  }

  return;
}

type Session = { id: string; revision: string | null };

/**
 * Loads each date's prices in the background once the event is known, so
 * switching dates shows that date's tickets straight away instead of a load.
 */
export function usePrefetchSessionInventory(
  eventId: string,
  sessions: Session[] | undefined
) {
  const queryClient = useQueryClient();

  useEffect(() => {
    for (const session of (sessions ?? []).slice(0, PREFETCH_SESSIONS)) {
      queryClient.prefetchQuery({
        ...orpc.events.inventory.queryOptions({
          input: {
            eventId,
            sessionId: session.id,
            revision: session.revision ?? undefined,
          },
        }),
        staleTime: PREFETCH_FRESH_MS,
      });
    }
  }, [eventId, sessions, queryClient]);
}

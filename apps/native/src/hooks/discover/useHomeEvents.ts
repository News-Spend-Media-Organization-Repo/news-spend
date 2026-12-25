import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { orpc, type RouterOutputs } from "#/lib/orpc";
import { useEventsEnabled } from "#/state/feature-flags";
import { toInstant } from "#/utils/toInstant";

/** The server holds its list for as long. */
const STALE_TIME_MS = 5 * 60 * 1000;
const MAX_EVENTS = 8;

type Events = RouterOutputs["events"]["list"];

const NONE: Events["data"] = [];

/** Those still to come, soonest first. */
const upcoming = ({ data }: Events): Events["data"] =>
  data
    .filter(
      ({ startsAt, endsAt }) =>
        toInstant(endsAt ?? startsAt).getTime() > Date.now()
    )
    .sort(
      (a, b) =>
        toInstant(a.startsAt).getTime() - toInstant(b.startsAt).getTime()
    )
    .slice(0, MAX_EVENTS);

/** Events for Home's section: none, and no request, while events are off. */
export function useHomeEvents() {
  const enabled = useEventsEnabled();
  const { data, refetch } = useQuery(
    orpc.events.list.queryOptions({
      input: { limit: 20, onSale: true },
      enabled,
      staleTime: STALE_TIME_MS,
      select: upcoming,
    })
  );

  return {
    events: (enabled && data) || NONE,
    // refetch() runs even a disabled query.
    refetch: useCallback(() => {
      if (enabled) {
        refetch();
      }
    }, [enabled, refetch]),
  };
}

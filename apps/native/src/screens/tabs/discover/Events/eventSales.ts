import type { RouterOutputs } from "#/lib/orpc";
import { toInstant } from "#/utils/toInstant";

export type EventDetail = RouterOutputs["events"]["get"];
export type EventSession = EventDetail["sessions"][number];

/** An event with no end time counts as over this long after it starts. */
const UNTIMED_EVENT_MS = 24 * 60 * 60 * 1000;

type Timed = { startsAt: string; endsAt: string | null };

function hasEnded({ startsAt, endsAt }: Timed, now: number): boolean {
  const end = endsAt
    ? toInstant(endsAt).getTime()
    : toInstant(startsAt).getTime() + UNTIMED_EVENT_MS;
  return end <= now;
}

/** Whether a date can be booked. One already under way still can. */
export function sessionBookable(session: EventSession, now: number): boolean {
  return session.salesOpen && !hasEnded(session, now);
}

/** The date to start on: the first on sale, before any already under way. */
export function firstSession(
  sessions: EventSession[],
  now: number
): EventSession | undefined {
  const bookable = sessions.filter((session) => sessionBookable(session, now));
  return (
    bookable.find((session) => toInstant(session.startsAt).getTime() > now) ??
    bookable[0]
  );
}

/** Why an event cannot be booked at all, as the button says it. */
export function closedLabel(
  event: EventDetail,
  now: number
): "Ended" | "Sold out" | "Not on sale" | null {
  const { sessions } = event;
  // With several dates and no end time, the last date decides.
  const ended =
    event.endsAt || sessions.length === 0
      ? hasEnded(event, now)
      : sessions.every((session) => hasEnded(session, now));
  if (ended) {
    return "Ended";
  }
  if (!event.onSale) {
    return "Sold out";
  }
  return sessions.some((session) => sessionBookable(session, now))
    ? null
    : "Not on sale";
}

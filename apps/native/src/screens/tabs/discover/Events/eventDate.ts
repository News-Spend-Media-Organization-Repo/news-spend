import { format } from "date-fns/format";
import { toInstant } from "#/utils/toInstant";

export type EventDateStyle =
  | "card"
  | "long"
  | "time"
  | "weekday"
  | "fullWeekday"
  | "day";

/**
 * Each piece of a date, as a date-fns pattern for the phone's timezone and as
 * `Intl` options for a named one, which date-fns cannot do alone. Only
 * `format()` is used: Hermes has no `formatToParts` for dates on iOS.
 */
const PIECES = {
  weekday: ["EEE", { weekday: "short" }],
  fullWeekday: ["EEEE", { weekday: "long" }],
  day: ["d", { day: "numeric" }],
  month: ["MMM", { month: "short" }],
  fullMonth: ["MMMM", { month: "long" }],
  time: ["h:mm a", { hour: "numeric", minute: "2-digit", hour12: true }],
  year: ["yyyy", { year: "numeric" }],
  monthIndex: ["M", { month: "numeric" }],
  hour: ["H", { hour: "numeric", hourCycle: "h23" }],
} as const satisfies Record<string, [string, Intl.DateTimeFormatOptions]>;

type Piece = keyof typeof PIECES;
type ReadPiece = (piece: Piece) => string;

/** Newer platforms put a narrow no-break space before AM and PM. */
const SPACES = /\s+/g;

/** Building a formatter is slow on a phone, and a list needs the same few. */
const formatters = new Map<string, Intl.DateTimeFormat>();

function zonedFormatter(piece: Piece, timezone: string) {
  const key = `${timezone}|${piece}`;
  const known = formatters.get(key);
  if (known) {
    return known;
  }
  const formatter = new Intl.DateTimeFormat("en-US", {
    ...PIECES[piece][1],
    timeZone: timezone,
  });
  formatters.set(key, formatter);
  return formatter;
}

function arrange(style: EventDateStyle, read: ReadPiece): string {
  switch (style) {
    case "card":
      return `${read("weekday")} ${read("day")} ${read("month")}, ${read("time")}`;
    case "long":
      return `${read("fullWeekday")} ${read("day")} ${read("fullMonth")}, ${read("time")}`;
    case "day":
      return `${read("day")} ${read("month")}`;
    default:
      return read(style);
  }
}

/**
 * A date as the event's own clock shows it, or the phone's when `timezone` is
 * missing or unknown. `null` when `iso` is not a date.
 *
 * - `card`: "Fri 15 Jan, 7:00 PM"
 * - `long`: "Friday 15 January, 7:00 PM"
 * - `time`: "7:00 PM"
 * - `weekday`: "Fri"
 * - `fullWeekday`: "Friday"
 * - `day`: "15 Jan"
 */
export function formatEventDate(
  iso: string,
  timezone: string | null,
  style: EventDateStyle
): string | null {
  const date = toInstant(iso);
  if (!Number.isFinite(date.getTime())) {
    return null;
  }

  if (timezone) {
    try {
      return arrange(style, (piece) =>
        zonedFormatter(piece, timezone).format(date).replace(SPACES, " ")
      );
    } catch {
      // A timezone this phone does not know: use the phone's own below.
    }
  }

  return arrange(style, (piece) => format(date, PIECES[piece][0]));
}

const DAY_MS = 24 * 60 * 60 * 1000;
const LATE_END_HOUR = 6;

function readerFor(date: Date, timezone: string): ReadPiece {
  try {
    zonedFormatter("day", timezone);
  } catch {
    return (piece) => format(date, PIECES[piece][0]);
  }
  return (piece) =>
    zonedFormatter(piece, timezone).format(date).replace(SPACES, " ");
}

function dayOrdinal(read: ReadPiece): number {
  return Math.floor(
    Date.UTC(
      Number(read("year")),
      Number(read("monthIndex")) - 1,
      Number(read("day"))
    ) / DAY_MS
  );
}

/**
 * One date when the event ends that day or before 6 AM the next day, or the
 * days it spans, in the event's timezone. `null` when the start is invalid.
 */
export function formatEventSpan(
  startsAt: string,
  endsAt: string | null,
  timezone: string
): string | null {
  const start = toInstant(startsAt);
  if (!Number.isFinite(start.getTime())) {
    return null;
  }

  const startRead = readerFor(start, timezone);
  const single = arrange("card", startRead);
  if (!endsAt) {
    return single;
  }

  const end = toInstant(endsAt);
  if (!Number.isFinite(end.getTime())) {
    return single;
  }

  const endRead = readerFor(end, timezone);
  const startDay = dayOrdinal(startRead);
  const endDay = dayOrdinal(endRead);
  if (endDay <= startDay) {
    return single;
  }

  const earlyNextDay =
    endDay === startDay + 1 && Number(endRead("hour")) < LATE_END_HOUR;
  if (earlyNextDay) {
    return single;
  }

  const sameMonth =
    startRead("year") === endRead("year") &&
    startRead("month") === endRead("month");
  if (sameMonth) {
    return `${startRead("weekday")} ${startRead("day")} to ${endRead("weekday")} ${endRead("day")} ${endRead("month")}`;
  }
  return `${startRead("weekday")} ${startRead("day")} ${startRead("month")} to ${endRead("weekday")} ${endRead("day")} ${endRead("month")}`;
}

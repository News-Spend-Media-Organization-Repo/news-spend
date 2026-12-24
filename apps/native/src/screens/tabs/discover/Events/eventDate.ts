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

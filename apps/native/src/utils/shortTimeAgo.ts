import { toInstant } from "./toInstant";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const YEAR = 365 * DAY;

/** "now", "5m ago", "3h ago", "2d ago", "3w ago" or "1y ago". */
export function shortTimeAgo(
  value: string | Date | null | undefined,
  now = Date.now()
): string {
  const elapsed = value ? now - toInstant(value).getTime() : Number.NaN;
  if (!Number.isFinite(elapsed)) {
    return "";
  }
  if (elapsed < MINUTE) {
    return "now";
  }
  for (const [size, unit] of [
    [YEAR, "y"],
    [WEEK, "w"],
    [DAY, "d"],
    [HOUR, "h"],
  ] as const) {
    if (elapsed >= size) {
      return `${Math.floor(elapsed / size)}${unit} ago`;
    }
  }
  return `${Math.floor(elapsed / MINUTE)}m ago`;
}

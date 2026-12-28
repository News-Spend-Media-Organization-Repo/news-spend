import { toInstant } from "./toInstant";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const YEAR = 365 * DAY;

/** "now", "5m", "3h", "2d", "3w" or "1y". */
export function shortAge(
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
      return `${Math.floor(elapsed / size)}${unit}`;
    }
  }
  return `${Math.floor(elapsed / MINUTE)}m`;
}

/** The same in words: "now", "5m ago", "3h ago" or "2d ago". */
export function shortTimeAgo(
  value: string | Date | null | undefined,
  now = Date.now()
): string {
  const age = shortAge(value, now);
  return age && age !== "now" ? `${age} ago` : age;
}

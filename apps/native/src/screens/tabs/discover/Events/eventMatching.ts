import { toInstant } from "#/utils/toInstant";
import type { EventRowEvent } from "./EventRow";

export type When = "today" | "weekend" | "month";

export type EventFilterState = {
  q: string;
  when: When | null;
  city: string | null;
  category: string | null;
};

export const NO_FILTERS: EventFilterState = {
  q: "",
  when: null,
  city: null,
  category: null,
};

const WHEN_ORDER: readonly When[] = ["today", "weekend", "month"];
const WHITESPACE = /\s+/;
const COMBINING_MARKS = /[\u0300-\u036f]/g;
const LAGOS_OFFSET_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

type Range = { start: number; end: number };
type Span = { start: number; end: number };

/** Lagos is always UTC+1, so UTC fields shifted by an hour give its wall clock. */
function lagosMidnight(year: number, month: number, day: number): number {
  return Date.UTC(year, month, day) - LAGOS_OFFSET_MS;
}

function rangeFor(when: When, now: number): Range {
  const local = new Date(now + LAGOS_OFFSET_MS);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  const day = local.getUTCDate();

  if (when === "today") {
    return {
      start: lagosMidnight(year, month, day),
      end: lagosMidnight(year, month, day + 1),
    };
  }

  if (when === "month") {
    return {
      start: lagosMidnight(year, month, 1),
      end: lagosMidnight(year, month + 1, 1),
    };
  }

  const mondayIndex = (local.getUTCDay() + 6) % 7;
  const friday = lagosMidnight(year, month, day + (4 - mondayIndex));
  return { start: friday, end: friday + 3 * DAY_MS };
}

function spanOf(event: EventRowEvent): Span | null {
  const start = toInstant(event.startsAt).getTime();
  if (!Number.isFinite(start)) {
    return null;
  }

  if (!event.endsAt) {
    return { start, end: start };
  }

  const end = toInstant(event.endsAt).getTime();
  return { start, end: Number.isFinite(end) ? end : start };
}

function matchesWhen(event: EventRowEvent, when: When, now: number): boolean {
  const range = rangeFor(when, now);
  const span = spanOf(event);
  if (!span) {
    return false;
  }

  return span.start < range.end && span.end > range.start && span.end >= now;
}

/** Lower case without accents or tone marks, which few people type. */
function searchable(text: string): string {
  return text.normalize("NFD").replace(COMBINING_MARKS, "").toLowerCase();
}

function matchesQuery(event: EventRowEvent, query: string): boolean {
  const words = searchable(query).split(WHITESPACE).filter(Boolean);
  if (words.length === 0) {
    return true;
  }

  const haystack = [event.title, event.venue, event.city, event.description]
    .filter((value): value is string => Boolean(value))
    .map(searchable)
    .join("\n");

  return words.every((word) => haystack.includes(word));
}

function trimmed(value: string | null | undefined): string | null {
  const result = value?.trim();
  return result ? result : null;
}

function sameLabel(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

function matchesChoice(
  value: string | null | undefined,
  chosen: string | null
): boolean {
  const wanted = chosen?.trim();
  if (!wanted) {
    return true;
  }

  const offered = trimmed(value);
  return offered !== null && sameLabel(offered, wanted);
}

export function filterEvents(
  events: EventRowEvent[],
  state: EventFilterState,
  now: number
): EventRowEvent[] {
  return events.filter(
    (event) =>
      matchesQuery(event, state.q) &&
      (state.when === null || matchesWhen(event, state.when, now)) &&
      matchesChoice(event.city, state.city) &&
      matchesChoice(event.category, state.category)
  );
}

type Tally = Map<string, { name: string; count: number }>;

function addToTally(tally: Tally, value: string | null | undefined): void {
  const name = trimmed(value);
  if (!name) {
    return;
  }

  const key = name.toLowerCase();
  const current = tally.get(key);
  if (current) {
    current.count += 1;
  } else {
    tally.set(key, { name, count: 1 });
  }
}

function ranked(tally: Tally): string[] {
  if (tally.size < 2) {
    return [];
  }

  return [...tally.values()]
    .sort(
      (left, right) =>
        right.count - left.count || left.name.localeCompare(right.name)
    )
    .map((entry) => entry.name);
}

export function filterChoices(events: EventRowEvent[], now: number) {
  const cities: Tally = new Map();
  const categories: Tally = new Map();

  for (const event of events) {
    addToTally(cities, event.city);
    const category = trimmed(event.category);
    if (category && category.toLowerCase() !== "other") {
      addToTally(categories, category);
    }
  }

  return {
    when: WHEN_ORDER.filter((when) =>
      events.some((event) => matchesWhen(event, when, now))
    ),
    cities: ranked(cities),
    categories: ranked(categories),
  };
}

function stillOffered(
  chosen: string | null,
  offered: readonly string[]
): string | null {
  if (!chosen) {
    return null;
  }
  return offered.some((value) => sameLabel(value, chosen)) ? chosen : null;
}

export function dropMissingChoices(
  state: EventFilterState,
  choices: ReturnType<typeof filterChoices>
): EventFilterState {
  return {
    q: state.q,
    when:
      state.when !== null && choices.when.includes(state.when)
        ? state.when
        : null,
    city: stillOffered(state.city, choices.cities),
    category: stillOffered(state.category, choices.categories),
  };
}

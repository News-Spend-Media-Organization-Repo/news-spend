import type { EventRowEvent } from "../EventRow";
import {
  dropMissingChoices,
  type EventFilterState,
  filterChoices,
  filterEvents,
  NO_FILTERS,
} from "../eventMatching";

const LAGOS_OFFSET_MS = 60 * 60 * 1000;

/** A Lagos wall-clock date and time as an instant. Lagos is fixed UTC+1. */
function lagos(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0
): string {
  return new Date(
    Date.UTC(year, month - 1, day, hour, minute) - LAGOS_OFFSET_MS
  ).toISOString();
}

const WED_13_JAN_2027 = Date.parse(lagos(2027, 1, 13, 12));
const SUN_17_JAN_2027 = Date.parse(lagos(2027, 1, 17, 12));

function event(overrides: Partial<EventRowEvent> = {}): EventRowEvent {
  return {
    id: "evt-1",
    title: "Jazz Night",
    description: "Live saxophone",
    venue: "Eko Hotel",
    city: "Lagos",
    category: "Music",
    imageUrl: null,
    startsAt: lagos(2027, 1, 13, 19),
    endsAt: lagos(2027, 1, 13, 22),
    currency: "NGN",
    fromPriceMinor: 500_000,
    free: false,
    onSale: true,
    pointsFrom: 150,
    ...overrides,
  };
}

describe("filterEvents", () => {
  it("returns the same events in the same order with no filters", () => {
    const events = [
      event({ id: "a", title: "Alpha" }),
      event({ id: "b", title: "Beta" }),
      event({ id: "c", title: "Gamma" }),
    ];

    const result = filterEvents(events, NO_FILTERS, WED_13_JAN_2027);

    expect(result).toEqual(events);
    expect(result.map((item) => item.id)).toEqual(["a", "b", "c"]);
  });

  it("ignores case and extra spaces and matches title, venue, city or description", () => {
    const events = [
      event({ id: "jazz", title: "Jazz Night", city: "Lagos" }),
      event({
        id: "comedy",
        title: "Comedy Show",
        description: "Stand-up",
        venue: "Terra Kulture",
      }),
      event({
        id: "poetry",
        title: "Poetry Evening",
        description: "Spoken word",
        venue: "Freedom Park",
        city: "Abuja",
      }),
    ];

    expect(
      filterEvents(
        events,
        { ...NO_FILTERS, q: "  JAZZ   night " },
        WED_13_JAN_2027
      ).map((item) => item.id)
    ).toEqual(["jazz"]);
    expect(
      filterEvents(events, { ...NO_FILTERS, q: "TERRA" }, WED_13_JAN_2027).map(
        (item) => item.id
      )
    ).toEqual(["comedy"]);
    expect(
      filterEvents(events, { ...NO_FILTERS, q: "abuja" }, WED_13_JAN_2027).map(
        (item) => item.id
      )
    ).toEqual(["poetry"]);
    expect(
      filterEvents(events, { ...NO_FILTERS, q: "spokEN" }, WED_13_JAN_2027).map(
        (item) => item.id
      )
    ).toEqual(["poetry"]);
  });

  it("requires every search word to match somewhere", () => {
    const events = [
      event({
        id: "jazz-lagos",
        title: "Jazz Night",
        description: "Live saxophone",
        venue: "Eko Hotel",
        city: "Lagos",
      }),
      event({
        id: "jazz-abuja",
        title: "Jazz Night",
        description: "Live saxophone",
        venue: "Eko Hotel",
        city: "Abuja",
      }),
    ];

    expect(
      filterEvents(
        events,
        { ...NO_FILTERS, q: "jazz lagos" },
        WED_13_JAN_2027
      ).map((item) => item.id)
    ).toEqual(["jazz-lagos"]);
    expect(
      filterEvents(
        events,
        { ...NO_FILTERS, q: "jazz eko" },
        WED_13_JAN_2027
      ).map((item) => item.id)
    ).toEqual(["jazz-lagos", "jazz-abuja"]);
    expect(
      filterEvents(events, { ...NO_FILTERS, q: "jazz kano" }, WED_13_JAN_2027)
    ).toEqual([]);
  });

  it("treats punctuation and accents as plain text", () => {
    const events = [
      event({ id: "cafe", title: "Café Night", description: "Acoustic" }),
      event({ id: "live", title: "Live Music", description: "Band" }),
    ];

    expect(
      filterEvents(events, { ...NO_FILTERS, q: "[live]" }, WED_13_JAN_2027)
    ).toEqual([]);
    expect(
      filterEvents(events, { ...NO_FILTERS, q: ".*" }, WED_13_JAN_2027)
    ).toEqual([]);
    expect(
      filterEvents(events, { ...NO_FILTERS, q: "CAFÉ" }, WED_13_JAN_2027).map(
        (item) => item.id
      )
    ).toEqual(["cafe"]);
  });

  it("finds accented and tone-marked names typed without the marks", () => {
    const events = [
      event({ id: "cafe", title: "Café Night", venue: "Terra Kulture" }),
      event({ id: "eko", title: "Ọjọ́ Ẹ̀kọ́" }),
    ];
    const search = (q: string) =>
      filterEvents(events, { ...NO_FILTERS, q }, WED_13_JAN_2027).map(
        (item) => item.id
      );

    expect(search("cafe")).toEqual(["cafe"]);
    expect(search("ojo")).toEqual(["eko"]);
    expect(search("Ẹ̀kọ́")).toEqual(["eko"]);
  });

  it("matches today as the Lagos calendar day", () => {
    const events = [
      event({
        id: "today",
        startsAt: lagos(2027, 1, 13, 19),
        endsAt: lagos(2027, 1, 13, 22),
      }),
      event({
        id: "tomorrow",
        startsAt: lagos(2027, 1, 14, 0),
        endsAt: lagos(2027, 1, 14, 2),
      }),
      event({
        id: "ended-at-start",
        startsAt: lagos(2027, 1, 12, 19),
        endsAt: lagos(2027, 1, 13, 0),
      }),
      event({
        id: "yesterday",
        startsAt: lagos(2027, 1, 12, 19),
        endsAt: lagos(2027, 1, 12, 22),
      }),
    ];

    expect(
      filterEvents(
        events,
        { ...NO_FILTERS, when: "today" },
        WED_13_JAN_2027
      ).map((item) => item.id)
    ).toEqual(["today"]);
  });

  it("matches an event overlapping today even if it started earlier", () => {
    const festival = event({
      id: "festival",
      startsAt: lagos(2027, 1, 12, 19),
      endsAt: lagos(2027, 1, 16, 22),
    });

    expect(
      filterEvents(
        [festival],
        { ...NO_FILTERS, when: "today" },
        WED_13_JAN_2027
      ).map((item) => item.id)
    ).toEqual(["festival"]);
  });

  it("matches the coming weekend on a weekday", () => {
    const events = [
      event({
        id: "friday",
        startsAt: lagos(2027, 1, 15, 0),
        endsAt: lagos(2027, 1, 15, 2),
      }),
      event({
        id: "sunday",
        startsAt: lagos(2027, 1, 17, 19),
        endsAt: lagos(2027, 1, 17, 22),
      }),
      event({
        id: "ends-at-weekend-start",
        startsAt: lagos(2027, 1, 14, 20),
        endsAt: lagos(2027, 1, 15, 0),
      }),
      event({
        id: "starts-at-weekend-end",
        startsAt: lagos(2027, 1, 18, 0),
        endsAt: lagos(2027, 1, 18, 2),
      }),
      event({
        id: "next-weekend",
        startsAt: lagos(2027, 1, 23, 19),
        endsAt: lagos(2027, 1, 23, 22),
      }),
    ];

    expect(
      filterEvents(
        events,
        { ...NO_FILTERS, when: "weekend" },
        WED_13_JAN_2027
      ).map((item) => item.id)
    ).toEqual(["friday", "sunday"]);
  });

  it("keeps the weekend in progress on Sunday", () => {
    const events = [
      event({
        id: "sunday",
        startsAt: lagos(2027, 1, 17, 19),
        endsAt: lagos(2027, 1, 17, 22),
      }),
      event({
        id: "sunday-night",
        startsAt: lagos(2027, 1, 17, 21),
        endsAt: lagos(2027, 1, 17, 23, 59),
      }),
      event({
        id: "monday",
        startsAt: lagos(2027, 1, 18, 0),
        endsAt: lagos(2027, 1, 18, 2),
      }),
      event({
        id: "friday-past",
        startsAt: lagos(2027, 1, 15, 19),
        endsAt: lagos(2027, 1, 15, 22),
      }),
    ];

    expect(
      filterEvents(
        events,
        { ...NO_FILTERS, when: "weekend" },
        SUN_17_JAN_2027
      ).map((item) => item.id)
    ).toEqual(["sunday", "sunday-night"]);
  });

  it("matches the month to the first of the next month", () => {
    const events = [
      event({
        id: "end-of-month",
        startsAt: lagos(2027, 1, 31, 21),
        endsAt: lagos(2027, 1, 31, 23),
      }),
      event({
        id: "next-month",
        startsAt: lagos(2027, 2, 1, 0),
        endsAt: lagos(2027, 2, 1, 2),
      }),
      event({
        id: "earlier-this-month",
        startsAt: lagos(2027, 1, 2, 19),
        endsAt: lagos(2027, 1, 2, 22),
      }),
    ];

    expect(
      filterEvents(
        events,
        { ...NO_FILTERS, when: "month" },
        WED_13_JAN_2027
      ).map((item) => item.id)
    ).toEqual(["end-of-month"]);
  });

  it("never brings back an event that has already ended before now", () => {
    const events = [
      event({
        id: "ended-earlier-today",
        startsAt: lagos(2027, 1, 13, 8),
        endsAt: lagos(2027, 1, 13, 10),
      }),
      event({
        id: "no-end-and-started-earlier",
        startsAt: lagos(2027, 1, 13, 8),
        endsAt: null,
      }),
    ];

    expect(
      filterEvents(
        events,
        { ...NO_FILTERS, when: "today" },
        WED_13_JAN_2027
      ).map((item) => item.id)
    ).toEqual([]);
    expect(
      filterEvents(
        events,
        { ...NO_FILTERS, when: "weekend" },
        WED_13_JAN_2027
      ).map((item) => item.id)
    ).toEqual([]);
    expect(
      filterEvents(
        events,
        { ...NO_FILTERS, when: "month" },
        WED_13_JAN_2027
      ).map((item) => item.id)
    ).toEqual([]);
  });

  it("counts an event with no end time as its start only", () => {
    const events = [
      event({
        id: "later-today",
        startsAt: lagos(2027, 1, 13, 13),
        endsAt: null,
      }),
      event({
        id: "weekend-no-end",
        startsAt: lagos(2027, 1, 15, 19),
        endsAt: null,
      }),
      event({
        id: "at-weekend-end",
        startsAt: lagos(2027, 1, 18, 0),
        endsAt: null,
      }),
    ];

    expect(
      filterEvents(
        events,
        { ...NO_FILTERS, when: "today" },
        WED_13_JAN_2027
      ).map((item) => item.id)
    ).toEqual(["later-today"]);
    expect(
      filterEvents(
        events,
        { ...NO_FILTERS, when: "weekend" },
        WED_13_JAN_2027
      ).map((item) => item.id)
    ).toEqual(["weekend-no-end"]);
  });

  it("combines every filter", () => {
    const events = [
      event({
        id: "match",
        title: "Jazz Night",
        city: "Lagos",
        category: "Music",
        startsAt: lagos(2027, 1, 15, 19),
        endsAt: lagos(2027, 1, 15, 22),
      }),
      event({
        id: "wrong-city",
        title: "Jazz Night",
        city: "Abuja",
        category: "Music",
        startsAt: lagos(2027, 1, 15, 19),
        endsAt: lagos(2027, 1, 15, 22),
      }),
      event({
        id: "wrong-category",
        title: "Jazz Night",
        city: "Lagos",
        category: "Comedy",
        startsAt: lagos(2027, 1, 15, 19),
        endsAt: lagos(2027, 1, 15, 22),
      }),
      event({
        id: "wrong-date",
        title: "Jazz Night",
        city: "Lagos",
        category: "Music",
        startsAt: lagos(2027, 1, 20, 19),
        endsAt: lagos(2027, 1, 20, 22),
      }),
      event({
        id: "wrong-query",
        title: "Blues Night",
        city: "Lagos",
        category: "Music",
        startsAt: lagos(2027, 1, 15, 19),
        endsAt: lagos(2027, 1, 15, 22),
      }),
    ];
    const state: EventFilterState = {
      q: "jazz",
      when: "weekend",
      city: "Lagos",
      category: "Music",
    };

    expect(
      filterEvents(events, state, WED_13_JAN_2027).map((item) => item.id)
    ).toEqual(["match"]);
    expect(
      filterEvents(events, { ...state, city: " lagos " }, WED_13_JAN_2027).map(
        (item) => item.id
      )
    ).toEqual(["match"]);
  });
});

describe("filterChoices", () => {
  it("trims, dedupes ignoring case, and orders cities and categories", () => {
    const events = [
      event({ id: "1", city: "Lagos", category: "Music" }),
      event({ id: "2", city: " lagos ", category: " music " }),
      event({ id: "3", city: "Lagos", category: "Music" }),
      event({ id: "4", city: "Abuja", category: "Comedy" }),
      event({ id: "5", city: "Kano", category: "Comedy" }),
      event({ id: "6", city: "Abuja", category: "Arts" }),
      event({ id: "7", city: "Other", category: "Other" }),
      event({ id: "8", city: "Other", category: " other " }),
    ];

    expect(filterChoices(events, WED_13_JAN_2027)).toEqual({
      when: ["today", "month"],
      cities: ["Lagos", "Abuja", "Other", "Kano"],
      categories: ["Music", "Comedy", "Arts"],
    });
  });

  it("orders equally common names alphabetically", () => {
    const events = [
      event({ id: "1", city: "Kano", category: "Music" }),
      event({ id: "2", city: "Abuja", category: "Arts" }),
      event({ id: "3", city: "Lagos", category: "Arts" }),
      event({ id: "4", city: "Ibadan", category: "Music" }),
    ];

    const choices = filterChoices(events, WED_13_JAN_2027);

    expect(choices.cities).toEqual(["Abuja", "Ibadan", "Kano", "Lagos"]);
    expect(choices.categories).toEqual(["Arts", "Music"]);
  });

  it("omits a city or category list with fewer than two values", () => {
    const oneCity = [
      event({ id: "1", city: "Lagos", category: "Music" }),
      event({ id: "2", city: " lagos ", category: "Other" }),
    ];

    expect(filterChoices(oneCity, WED_13_JAN_2027)).toEqual({
      when: ["today", "month"],
      cities: [],
      categories: [],
    });
  });

  it("never offers Other as a category", () => {
    const events = [
      event({ id: "1", category: "Music" }),
      event({ id: "2", category: "Other" }),
      event({ id: "3", category: " other " }),
      event({ id: "4", category: null }),
    ];

    expect(filterChoices(events, WED_13_JAN_2027).categories).toEqual([]);
  });

  it("ignores missing or blank places and categories", () => {
    const events = [
      event({ id: "1", city: null, category: null }),
      event({ id: "2", city: "  ", category: "  " }),
      event({ id: "3", city: "Lagos", category: "Music" }),
      event({ id: "4", city: "Abuja", category: "Arts" }),
    ];

    const choices = filterChoices(events, WED_13_JAN_2027);

    expect(choices.cities).toEqual(["Abuja", "Lagos"]);
    expect(choices.categories).toEqual(["Arts", "Music"]);
  });

  it("lists only the date ranges that have an event", () => {
    const monthOnly = [
      event({
        id: "late-month",
        startsAt: lagos(2027, 1, 25, 19),
        endsAt: lagos(2027, 1, 25, 22),
      }),
    ];
    const weekendOnly = [
      event({
        id: "saturday",
        startsAt: lagos(2027, 1, 16, 19),
        endsAt: lagos(2027, 1, 16, 22),
      }),
    ];
    const ended = [
      event({
        id: "ended",
        startsAt: lagos(2027, 1, 13, 8),
        endsAt: lagos(2027, 1, 13, 10),
      }),
    ];

    expect(filterChoices(monthOnly, WED_13_JAN_2027).when).toEqual(["month"]);
    expect(filterChoices(weekendOnly, WED_13_JAN_2027).when).toEqual([
      "weekend",
      "month",
    ]);
    expect(filterChoices(ended, WED_13_JAN_2027).when).toEqual([]);
    expect(filterChoices([], WED_13_JAN_2027).when).toEqual([]);
  });
});

describe("dropMissingChoices", () => {
  const choices = {
    when: ["weekend", "month"] as const,
    cities: ["Lagos", "Abuja"],
    categories: ["Music", "Comedy"],
  };

  it("clears only values that are no longer offered", () => {
    const state: EventFilterState = {
      q: "jazz",
      when: "today",
      city: "Lagos",
      category: "Arts",
    };

    expect(
      dropMissingChoices(state, {
        when: [...choices.when],
        cities: choices.cities,
        categories: choices.categories,
      })
    ).toEqual({
      q: "jazz",
      when: null,
      city: "Lagos",
      category: null,
    });
  });

  it("keeps offered values and leaves q untouched", () => {
    const state: EventFilterState = {
      q: "  keep this  ",
      when: "weekend",
      city: "Abuja",
      category: "Music",
    };

    expect(
      dropMissingChoices(state, {
        when: [...choices.when],
        cities: choices.cities,
        categories: choices.categories,
      })
    ).toEqual(state);
  });

  it("clears every choice when no choices remain", () => {
    const state: EventFilterState = {
      q: "search",
      when: "month",
      city: "Lagos",
      category: "Music",
    };

    expect(
      dropMissingChoices(state, { when: [], cities: [], categories: [] })
    ).toEqual({
      q: "search",
      when: null,
      city: null,
      category: null,
    });
  });
});

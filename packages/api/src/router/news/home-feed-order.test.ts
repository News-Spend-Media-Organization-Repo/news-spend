import { describe, expect, it } from "bun:test";
import { resolveHomeFeed } from "@news-spend-media/payload/lib/appSettings";

import {
  type FeedContent,
  type FeedProgress,
  inTurn,
  orderHomeFeed,
  startOfFeed,
} from "./home-feed-order";

const WIDE = { height: 800, width: 1200 };
const SMALL = { height: 148, width: 270 };

const stories = (count: number, image: object = SMALL, from = 1) =>
  Array.from({ length: count }, (_, i) => ({
    id: `s${from + i}`,
    type: "article",
    image,
  })) as never as FeedContent["stories"];

const items = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `${prefix}${i + 1}`,
  })) as never as FeedContent["partnerAds"];

const EMPTY: FeedContent = {
  stories: [],
  events: [],
  books: [],
  partnerAds: [],
  promos: [],
};
const FULL: Omit<FeedContent, "stories"> = {
  events: [{ id: "e1" }] as never,
  books: items("b", 2),
  partnerAds: items("a", 3),
  promos: items("p", 2),
};

const settingsOf = (homeFeed: object = {}) =>
  resolveHomeFeed({ features: { events: true }, homeFeed });

/** Each row as one short word: a story's id, or the kind of row it is. */
const names = (rows: ReturnType<typeof orderHomeFeed>["rows"]) =>
  rows.map((row) => {
    if (!("_type" in row)) {
      return row.id;
    }
    return row._type === "ad" ? "ad" : (row._type as string);
  });

const arrange = (
  content: Partial<FeedContent>,
  homeFeed?: object,
  from: FeedProgress = startOfFeed("seed")
) => orderHomeFeed({ ...EMPTY, ...content }, settingsOf(homeFeed), from);

describe("orderHomeFeed", () => {
  it("puts everything in its usual place", () => {
    expect(names(arrange({ ...FULL, stories: stories(12) }).rows)).toEqual([
      "s1",
      "s2",
      "s3",
      "events",
      "s4",
      "s5",
      "ad",
      "s6",
      "relatedNews",
      "s7",
      "s8",
      "promotionMedia",
      "s9",
      "books",
      "s10",
      "s11",
      "ad",
      "s12",
    ]);
  });

  it("follows the places staff set", () => {
    const { rows } = arrange(
      { ...FULL, stories: stories(8) },
      {
        eventsAfter: 5,
        booksAfter: 2,
        showRelated: false,
        firstAdAfter: 7,
        storiesBetweenAds: 4,
      }
    );

    expect(names(rows)).toEqual([
      "s1",
      "s2",
      "books",
      "s3",
      "s4",
      "s5",
      "events",
      "s6",
      "s7",
      "ad",
      "s8",
    ]);
  });

  it("leaves out the sections staff turn off, and shows an ad for a promo", () => {
    const { rows } = arrange(
      { ...FULL, stories: stories(20) },
      {
        showEvents: false,
        showBooks: false,
        showRelated: false,
        showPromoVideos: false,
      }
    );

    expect(
      new Set(names(rows).filter((name) => !name.startsWith("s")))
    ).toEqual(new Set(["ad"]));
    expect(names(rows).filter((name) => name === "ad")).toHaveLength(9);
  });

  it("leaves out a section with nothing in it", () => {
    const { rows } = arrange({ stories: stories(10) }, { showRelated: false });

    expect(names(rows)).not.toContain("events");
    expect(names(rows)).not.toContain("books");
  });

  it("keeps two stories between sections put in the same place", () => {
    const { rows } = arrange(
      { ...FULL, stories: stories(7) },
      { eventsAfter: 2, relatedAfter: 2, booksAfter: 2, firstAdAfter: 20 }
    );

    expect(names(rows)).toEqual([
      "s1",
      "s2",
      "events",
      "s3",
      "s4",
      "relatedNews",
      "s5",
      "s6",
      "books",
      "s7",
    ]);
  });

  it("carries on from the last page as if there had been only one", () => {
    const whole = arrange({ ...FULL, stories: stories(30, WIDE) });
    const first = arrange({ ...FULL, stories: stories(10, WIDE) });
    const second = arrange(
      { ...FULL, stories: stories(20, WIDE, 11) },
      {},
      first.progress
    );

    expect([...first.rows, ...second.rows]).toEqual(whole.rows);
    expect([...first.bigIds, ...second.bigIds]).toEqual(whole.bigIds);
    expect(second.progress).toEqual(whole.progress);
  });

  it("gives every ad and promo a turn before one comes back", () => {
    const { rows } = arrange(
      { ...FULL, stories: stories(60) },
      { partnerAdShare: 100, showRelated: false }
    );
    const shown = (type: string) =>
      rows.flatMap((row) =>
        "payload" in row && "_type" in row && row._type === type
          ? [(row.payload as { id: string }).id]
          : []
      );

    expect(new Set(shown("ad").slice(0, 3)).size).toBe(3);
    expect(new Set(shown("ad").slice(3, 6)).size).toBe(3);
    expect(new Set(shown("promotionMedia").slice(0, 2)).size).toBe(2);
  });

  it("never uses the same id twice", () => {
    const { rows } = arrange({ ...FULL, stories: stories(80) });
    const ids = rows.map((row) => row.id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it("shares the ads between partners and Google as set", () => {
    const partnersOutOf100 = (partnerAdShare: number, ads = 3) => {
      const { rows } = arrange(
        { partnerAds: items("a", ads), stories: stories(202) },
        { partnerAdShare, showRelated: false }
      );
      const kinds = rows.flatMap((row) =>
        "_type" in row && row._type === "ad" ? [row.type] : []
      );
      expect(kinds).toHaveLength(100);
      return kinds.filter((kind) => kind === "inHouse").length;
    };

    expect(partnersOutOf100(65)).toBe(65);
    expect(partnersOutOf100(100)).toBe(100);
    expect(partnersOutOf100(0)).toBe(0);
    // Google takes every place when there is no partner ad to show.
    expect(partnersOutOf100(65, 0)).toBe(0);
  });

  it("makes every fourth story big, waiting for a photo that can take it", () => {
    const list = stories(10, WIDE);
    (list[3] as { image: object }).image = SMALL;
    (list[4] as { image: object }).image = { height: 1600, width: 1200 };

    expect(arrange({ stories: list }).bigIds).toEqual(["s6", "s10"]);
  });
});

describe("inTurn", () => {
  it("keeps the same order for the same seed", () => {
    const list = items("a", 8);

    expect(inTurn(list, "one")).toEqual(inTurn([...list].reverse(), "one"));
    expect(inTurn(list, "one")).not.toEqual(inTurn(list, "two"));
  });

  it("puts a heavier item first more often, and never shows a weight of 0", () => {
    const list = [
      { id: "light", weight: 1 },
      { id: "heavy", weight: 4 },
      { id: "off", weight: 0 },
    ];
    let heavyFirst = 0;
    for (let seed = 0; seed < 1000; seed += 1) {
      const order = inTurn(list, `seed-${seed}`);
      expect(order).toHaveLength(2);
      heavyFirst += order[0]?.id === "heavy" ? 1 : 0;
    }

    // Four times the weight should win about four times in five.
    expect(heavyFirst).toBeGreaterThan(740);
    expect(heavyFirst).toBeLessThan(860);
  });
});

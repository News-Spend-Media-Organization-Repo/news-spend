import { arrangeHomeFeed } from "../categories/feedOrder";

const WIDE = { height: 800, width: 1200 };
const SMALL = { height: 148, width: 270 };

const story = (id: string, image = SMALL) => ({ id, image, type: "article" });
const stories = (count: number, image = SMALL) =>
  Array.from({ length: count }, (_, i) => story(`s${i + 1}`, image));
const ad = (id: string) => ({ _type: "ad", id, type: "inHouse" });
const promo = (id: string) => ({ _type: "promotionMedia", id });
const related = (id: string) => ({ _type: "relatedNews", data: [], id });
const events = { _type: "events", data: [{}], id: "home-events" };
const books = { _type: "books", data: [{}], id: "home-books" };

type Options = Partial<Parameters<typeof arrangeHomeFeed>[1]>;

const arrange = (rows: unknown[], options: Options = {}) =>
  arrangeHomeFeed(rows, { trendingIds: new Set<string>(), ...options });

const ids = (rows: unknown[], options?: Options) =>
  arrange(rows, options).rows.map((row) => (row as { id: string }).id);

describe("arrangeHomeFeed", () => {
  it("leaves out the stories already in the carousel", () => {
    expect(ids(stories(3), { trendingIds: new Set(["s2"]) })).toEqual([
      "s1",
      "s3",
    ]);
  });

  it("ignores empty rows", () => {
    expect(ids([null, story("s1"), undefined])).toEqual(["s1"]);
  });

  it("shows three stories before the first ad", () => {
    expect(ids([ad("a1"), ...stories(4)])).toEqual([
      "s1",
      "s2",
      "s3",
      "a1",
      "s4",
    ]);
  });

  it("keeps at least two stories between ads, whichever kind they are", () => {
    const [s1, s2, s3, s4, s5, s6] = stories(6);

    expect(ids([s1, s2, s3, ad("a1"), s4, promo("p1"), s5, s6])).toEqual([
      "s1",
      "s2",
      "s3",
      "a1",
      "s4",
      "s5",
      "p1",
      "s6",
    ]);
  });

  it("never pays back missing stories as a run of ads", () => {
    expect(ids([ad("a1"), ad("a2"), ad("a3"), ...stories(8)])).toEqual([
      "s1",
      "s2",
      "s3",
      "a1",
      "s4",
      "s5",
      "s6",
      "s7",
      "s8",
    ]);
  });

  it("puts events after three stories and books after nine", () => {
    expect(ids(stories(10), { books, events })).toEqual([
      "s1",
      "s2",
      "s3",
      "home-events",
      "s4",
      "s5",
      "s6",
      "s7",
      "s8",
      "s9",
      "home-books",
      "s10",
    ]);
  });

  it("leaves out a section that has nothing in it", () => {
    expect(
      ids(stories(4), { events: { ...events, data: [] }, books: null })
    ).toEqual(["s1", "s2", "s3", "s4"]);
  });

  it("does not put an ad straight after a section", () => {
    expect(ids([ad("a1"), ...stories(6)], { events })).toEqual([
      "s1",
      "s2",
      "s3",
      "home-events",
      "s4",
      "s5",
      "a1",
      "s6",
    ]);
  });

  it("makes every fourth story big, waiting for a photo that can take it", () => {
    const rows = stories(10, WIDE);
    rows[3] = story("s4", SMALL);
    rows[4] = story("s5", { height: 1600, width: 1200 });

    expect([...arrange(rows).bigIds]).toEqual(["s6", "s10"]);
  });

  it("draws a line between plain rows, not beside a section or at the end", () => {
    const { lineIds } = arrange([...stories(4), related("r1"), story("s5")], {
      events,
    });

    expect([...lineIds]).toEqual(["s1", "s2"]);
  });

  it("never moves rows already placed when another page loads", () => {
    const pages = [1, 2, 3].flatMap((page) => [
      ad(`a${page}`),
      ...Array.from({ length: 8 }, (_, i) => story(`p${page}-${i}`, WIDE)),
      related(`r${page}`),
      promo(`c${page}`),
    ]);
    const all = arrange(pages, { books, events });

    for (let length = 1; length < pages.length; length += 1) {
      const some = arrange(pages.slice(0, length), { books, events });

      expect(all.rows.slice(0, some.rows.length)).toEqual(some.rows);
      expect([...all.bigIds].slice(0, some.bigIds.size)).toEqual([
        ...some.bigIds,
      ]);
    }
  });
});

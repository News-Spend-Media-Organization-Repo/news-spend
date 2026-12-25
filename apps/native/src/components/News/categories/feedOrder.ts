import type { Media } from "@news-spend-media/payload/types";

type FeedRow = {
  id?: string;
  _type?: string;
  type?: string;
  image?: string | Pick<Media, "height" | "width"> | null;
};

/** A row that is a section of its own: a strip on a grey band. */
export type BandRow<Kind extends string, Item> = {
  _type: Kind;
  id: string;
  data: Item[];
};

type Band = BandRow<string, unknown>;

/** Three stories come before anything else. */
const EVENTS_AFTER = 3;
const FIRST_AD_AFTER = 3;
/** Ads then keep at least this many stories between them. */
const AD_GAP = 2;
const BOOKS_AFTER = 9;
const BIG_EVERY = 4;

/** Below these a photo looks blurred, or loses most of itself, at full width. */
const BIG_MIN_WIDTH = 600;
const BIG_MIN_RATIO = 1.2;

const isAd = (row: FeedRow) =>
  row._type === "ad" || row._type === "promotionMedia";

const isStory = (row: FeedRow) =>
  row.type === "article" || row.type === "video";

const isSection = (row: FeedRow) =>
  row._type === "events" ||
  row._type === "books" ||
  row._type === "relatedNews";

function hasBigPhoto({ image }: FeedRow): boolean {
  if (!image || typeof image !== "object") {
    return false;
  }
  const { width, height } = image;
  return Boolean(
    width && height && width >= BIG_MIN_WIDTH && width / height >= BIG_MIN_RATIO
  );
}

export type HomeFeed<Row> = {
  rows: Row[];
  /** Stories shown with their photo across the screen. */
  bigIds: ReadonlySet<string>;
  /** Rows with a line under them. A section's own band separates it. */
  lineIds: ReadonlySet<string>;
};

/**
 * Turns the server's rows into Home's feed: leaves out the stories already in
 * the trending carousel, spaces the ads, picks the big stories and adds the
 * events and books sections.
 *
 * The server spaced its ads around stories that may have been left out, so an
 * ad that comes too soon waits for the next gap. Only one waits; a second is
 * dropped, or a run of missing stories would be paid back as a run of ads.
 *
 * Loading another page never changes the rows already placed.
 */
export function arrangeHomeFeed<Row, Section extends Band = never>(
  source: Row[],
  {
    trendingIds,
    events,
    books,
  }: {
    trendingIds: ReadonlySet<string>;
    events?: Section | null;
    books?: Section | null;
  }
): HomeFeed<Row | Section> {
  const rows: (Row | Section)[] = [];
  const bigIds = new Set<string>();
  let stories = 0;
  let sinceBig = 0;
  let sinceAd = AD_GAP - FIRST_AD_AFTER;
  let waitingAd: Row | undefined;

  const addSection = (section: Section | null | undefined) => {
    if (section?.data.length) {
      rows.push(section);
      sinceAd = 0;
    }
  };

  for (const item of source) {
    const row = item as FeedRow | null | undefined;
    if (!row) {
      continue;
    }

    if (isAd(row)) {
      waitingAd ??= item;
    } else if (isStory(row)) {
      if (row.id && trendingIds.has(row.id)) {
        continue;
      }
      rows.push(item);
      stories += 1;
      sinceBig += 1;
      sinceAd += 1;
      if (row.id && sinceBig >= BIG_EVERY && hasBigPhoto(row)) {
        bigIds.add(row.id);
        sinceBig = 0;
      }
      if (stories === EVENTS_AFTER) {
        addSection(events);
      }
      if (stories === BOOKS_AFTER) {
        addSection(books);
      }
    } else {
      rows.push(item);
      sinceAd = 0;
    }

    if (waitingAd && sinceAd >= AD_GAP) {
      rows.push(waitingAd);
      waitingAd = undefined;
      sinceAd = 0;
    }
  }

  const lineIds = new Set<string>();
  for (const [index, item] of rows.entries()) {
    const row = item as FeedRow;
    const next = rows[index + 1] as FeedRow | undefined;
    if (row.id && next && !isSection(row) && !isSection(next)) {
      lineIds.add(row.id);
    }
  }

  return { rows, bigIds, lineIds };
}

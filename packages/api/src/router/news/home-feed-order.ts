import type { HomeFeedSettings } from "@news-spend-media/payload/lib/appSettings";
import type { News, PartnerContent } from "@news-spend-media/payload/types";

import type { ListedEvent } from "../events";
import type { FeedItem, RelatedNewsItem } from "./content-builders";
import type { PublisherNewsItem } from "./publisher-feed";
import { hashSeed } from "./seeded-random";

export type EventsRow = {
  _type: "events";
  type: "events";
  id: string;
  data: ListedEvent[];
};

export type BooksRow = {
  _type: "books";
  type: "books";
  id: string;
  data: PartnerContent[];
};

export type PublisherNewsRow = {
  _type: "publisherNews";
  type: "publisherNews";
  id: string;
  data: PublisherNewsItem[];
};

export type HomeFeedRow = FeedItem | EventsRow | BooksRow | PublisherNewsRow;

/** Where the feed had got to, so the next page carries on from there. */
export type FeedProgress = {
  /** Decides which ads and promos come up, and in what order. */
  seed: string;
  stories: number;
  sinceAd: number;
  sinceBig: number;
  sinceSection: number;
  ads: number;
  partnerAds: number;
  promos: number;
  related: number;
  eventsDone: boolean;
  booksDone: boolean;
};

/** Far enough back that nothing before the first story holds a row up. */
const LONG_AGO = 99;

export const startOfFeed = (seed: string): FeedProgress => ({
  seed,
  stories: 0,
  sinceAd: LONG_AGO,
  sinceBig: 0,
  sinceSection: LONG_AGO,
  ads: 0,
  partnerAds: 0,
  promos: 0,
  related: 0,
  eventsDone: false,
  booksDone: false,
});

/** "People are also reading" comes back this many stories after the last one. */
export const RELATED_EVERY = 12;
/** Another section or an ad any sooner would run the two together. */
const STORIES_AFTER_SECTION = 2;
/** One ad place in this many goes to a promo video. */
const PROMO_EVERY = 3;
const BIG_EVERY = 4;

/** Below these a photo looks blurred, or loses most of itself, at full width. */
const BIG_MIN_WIDTH = 600;
const BIG_MIN_RATIO = 1.2;

function hasBigPhoto({ image }: News): boolean {
  if (!image || typeof image !== "object") {
    return false;
  }
  const { width, height } = image;
  return Boolean(
    width && height && width >= BIG_MIN_WIDTH && width / height >= BIG_MIN_RATIO
  );
}

/** Between 0 and 1, always the same for the same text. */
const fraction = (text: string) => (hashSeed(text) + 0.5) / 2 ** 32;

/**
 * The order partner items take their turns in. Items with a higher weight tend
 * to come first, so they are seen by more people; one with a weight of 0 is
 * never shown. The same seed always gives the same order, which is what lets
 * the next page carry on without repeating an item.
 */
export function inTurn<Item extends { id: string; weight?: number | null }>(
  items: Item[],
  seed: string
): Item[] {
  return items
    .map((item) => {
      const weight =
        typeof item.weight === "number" && Number.isFinite(item.weight)
          ? Math.max(0, item.weight)
          : 1;
      return {
        item,
        weight,
        turn: -Math.log(fraction(`${seed}:${item.id}`)) / weight,
      };
    })
    .filter(({ weight }) => weight > 0)
    .sort((a, b) => a.turn - b.turn)
    .map(({ item }) => item);
}

/** Whether ad number `index` is a partner's, spreading the share out evenly. */
const isPartnerTurn = (index: number, share: number, seed: string) => {
  const start = fraction(`${seed}:share`);
  const upTo = (count: number) => Math.floor(start + (count * share) / 100);
  return upTo(index + 1) > upTo(index);
};

export type FeedContent = {
  stories: News[];
  events: ListedEvent[];
  books: PartnerContent[];
  partnerAds: PartnerContent[];
  promos: PartnerContent[];
};

export type OrderedFeed = {
  rows: HomeFeedRow[];
  /** Stories shown with their photo across the screen. */
  bigIds: string[];
  progress: FeedProgress;
  /** Placed here empty. Only the caller knows which stories were met. */
  relatedRows: RelatedNewsItem[];
};

/**
 * Puts one page of Home's feed in order: the stories, with the sections, ads
 * and promos between them where the settings say.
 */
export function orderHomeFeed(
  content: FeedContent,
  settings: HomeFeedSettings,
  from: FeedProgress
): OrderedFeed {
  const now = { ...from };
  const rows: HomeFeedRow[] = [];
  const bigIds: string[] = [];
  const relatedRows: OrderedFeed["relatedRows"] = [];

  const partnerAds = inTurn(content.partnerAds, now.seed);
  const promos = settings.promoVideos ? inTurn(content.promos, now.seed) : [];

  /** The next section whose place has come, if there is one. */
  const nextSection = (): HomeFeedRow | undefined => {
    if (now.sinceSection < STORIES_AFTER_SECTION) {
      return;
    }
    const reached = (after: number | null) =>
      after !== null && now.stories >= after;

    if (!now.eventsDone && reached(settings.eventsAfter)) {
      now.eventsDone = true;
      if (content.events.length > 0) {
        return {
          _type: "events",
          type: "events",
          id: "home-events",
          data: content.events,
        };
      }
    }
    if (
      settings.relatedAfter !== null &&
      reached(settings.relatedAfter + now.related * RELATED_EVERY)
    ) {
      const row: RelatedNewsItem = {
        _type: "relatedNews",
        type: "relatedNews",
        id: `related-${now.related}`,
        data: [],
      };
      relatedRows.push(row);
      now.related += 1;
      return row;
    }
    if (!now.booksDone && reached(settings.booksAfter)) {
      now.booksDone = true;
      if (content.books.length > 0) {
        return {
          _type: "books",
          type: "books",
          id: "home-books",
          data: content.books,
        };
      }
    }
  };

  const nextAd = (): HomeFeedRow => {
    const place = now.ads + now.promos;
    const promo = promos[now.promos % promos.length];
    if (promo && place % PROMO_EVERY === 1) {
      now.promos += 1;
      return {
        _type: "promotionMedia",
        type: "adCarousel",
        id: `promo-${now.seed}-${now.promos}`,
        payload: promo,
      };
    }

    const turn = now.ads;
    now.ads += 1;
    const partnerAd = partnerAds[now.partnerAds % partnerAds.length];
    if (partnerAd && isPartnerTurn(turn, settings.partnerAdShare, now.seed)) {
      now.partnerAds += 1;
      return {
        _type: "ad",
        type: "inHouse",
        id: `inHouse-${now.seed}-${turn}`,
        payload: partnerAd,
      };
    }
    return {
      _type: "ad",
      type: "gAd",
      id: `gAd-${now.seed}-${turn}`,
      payload: { slot: "banner_1" },
    };
  };

  for (const story of content.stories) {
    rows.push(story);
    now.stories += 1;
    now.sinceAd += 1;
    now.sinceBig += 1;
    now.sinceSection += 1;

    if (now.sinceBig >= BIG_EVERY && hasBigPhoto(story)) {
      bigIds.push(story.id);
      now.sinceBig = 0;
    }

    const section = nextSection();
    if (section) {
      rows.push(section);
      now.sinceSection = 0;
    }

    if (
      now.stories >= settings.firstAdAfter &&
      now.sinceAd >= settings.storiesBetweenAds &&
      now.sinceSection >= STORIES_AFTER_SECTION
    ) {
      rows.push(nextAd());
      now.sinceAd = 0;
    }
  }

  return { rows, bigIds, progress: now, relatedRows };
}

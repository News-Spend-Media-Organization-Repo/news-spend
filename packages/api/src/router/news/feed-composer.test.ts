import { describe, expect, it } from "bun:test";

import { createFakePayload } from "../../test-utils";
import { type AdConfig, createAdManager } from "./ad-manager";
import { DEFAULT_FEED_CONFIG, FeedComposer } from "./feed-composer";

const PLACEMENT = "homepage-ads-banner";

const CONFIG: AdConfig = {
  inHouseAdProbability: 1,
  googleAdSlot: "banner_1",
  placements: [PLACEMENT],
  poolSize: 10,
};

const article = (id: string) => ({ id, title: id }) as never;

const promo = (id: string) => ({ id, type: "promo-media" }) as never;

/** The default rules, with every promo slot filled rather than 70% of them. */
const makeComposer = async () => {
  const payload = createFakePayload({
    collections: {
      "partner-content": [
        { id: "p1", title: "P1", status: "active", placements: [PLACEMENT] },
      ],
    },
  });
  return new FeedComposer({
    adManager: await createAdManager(payload as never, CONFIG),
    config: {
      rules: DEFAULT_FEED_CONFIG.rules.map((rule) => ({
        ...rule,
        probability: 1,
      })),
    },
  });
};

type Row = {
  _type?: string;
  payload?: { id: string };
  data?: { id: string }[];
};

describe("FeedComposer", () => {
  it("ends with the related stories, in the order given and with no ad among them", async () => {
    const composer = await makeComposer();
    const feed = composer.composeFeed({
      mainNews: Array.from({ length: 12 }, (_, i) => article(`n${i}`)),
      relatedNews: [article("r2"), article("r0"), article("r1")],
      promotionMedia: [],
      relatedSeed: "seed",
    });

    const last = feed.at(-1) as Row;
    expect(last._type).toBe("relatedNews");
    expect(last.data?.map((story) => story.id)).toEqual(["r2", "r0", "r1"]);
  });

  it("leaves the related row out when there is nothing to put in it", async () => {
    const composer = await makeComposer();
    const feed = composer.composeFeed({
      mainNews: [article("n0")],
      relatedNews: [],
      promotionMedia: [],
    });

    expect((feed as Row[]).some((row) => row._type === "relatedNews")).toBe(
      false
    );
  });

  it("never places the same promo twice on a page", async () => {
    const composer = await makeComposer();
    const mainNews = Array.from({ length: 21 }, (_, i) => article(`n${i}`));
    const promosIn = (promotionMedia: never[]) => {
      const feed = composer.composeFeed({
        mainNews,
        relatedNews: [],
        promotionMedia,
      }) as Row[];
      return feed.flatMap((row) =>
        row._type === "promotionMedia" ? [row.payload?.id] : []
      );
    };

    expect(promosIn([promo("a")])).toEqual(["a"]);
    expect(promosIn([promo("a"), promo("b")]).sort()).toEqual(["a", "b"]);
  });
});

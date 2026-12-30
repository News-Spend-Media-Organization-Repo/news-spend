/**
 * App-wide copy that staff can change without a release.
 *
 * Every value has a code-level default, so an unsaved global (or a failed read)
 * still gives people something sensible to share. The app carries the same
 * default as an offline fallback; keep the two in step.
 */

/**
 * The domain that sends installed users to the app and everyone else to the
 * store. newsspend.com/download does not exist.
 */
export const SHARE_URL = "https://link.newsspend.com";

/** Where the link goes in the message. Staff type this, so keep it short. */
export const SHARE_LINK_TOKEN = "{link}";

export const DEFAULT_SHARE_MESSAGE = `News Spend is giving out Scholarships, Free Data/Airtime, Electronic Gadgets, Gift Cards and Information to help users achieve their dreams. I thought you or someone you know may be interested. You can download the App here: ${SHARE_LINK_TOKEN} OR search NewsSpend on your device store.`;

export type AppSettingsDoc = {
  shareMessage?: string | null;
  features?: { events?: boolean | null } | null;
  homeFeed?: {
    showEvents?: boolean | null;
    eventsAfter?: number | null;
    showBooks?: boolean | null;
    booksAfter?: number | null;
    showRelated?: boolean | null;
    relatedAfter?: number | null;
    showPromoVideos?: boolean | null;
    firstAdAfter?: number | null;
    storiesBetweenAds?: number | null;
    partnerAdShare?: number | null;
  } | null;
} | null;

/** Parts of the app staff can turn on and off without a release. */
export type FeatureFlags = {
  /** The Events tab, event tickets, and My event tickets. */
  events: boolean;
};

/** Events are available by default unless staff explicitly turn them off. */
export function resolveFeatureFlags(
  doc: AppSettingsDoc | undefined
): FeatureFlags {
  return { events: doc?.features?.events !== false };
}

type Limits = { min: number; max: number; fallback: number };

/** The numbers staff can set for Home's feed, with what is used until they do. */
export const HOME_FEED_LIMITS = {
  eventsAfter: { min: 1, max: 30, fallback: 3 },
  booksAfter: { min: 1, max: 30, fallback: 9 },
  relatedAfter: { min: 1, max: 30, fallback: 6 },
  firstAdAfter: { min: 1, max: 20, fallback: 3 },
  // Never fewer than two, or the feed turns into ads.
  storiesBetweenAds: { min: 2, max: 20, fallback: 2 },
  partnerAdShare: { min: 0, max: 100, fallback: 65 },
} as const satisfies Record<string, Limits>;

export type HomeFeedSettings = {
  /** How many stories come before each section, or null when it is off. */
  eventsAfter: number | null;
  booksAfter: number | null;
  relatedAfter: number | null;
  promoVideos: boolean;
  firstAdAfter: number;
  storiesBetweenAds: number;
  /** Out of 100; Google fills the rest. */
  partnerAdShare: number;
};

/**
 * How Home's feed is put together. Everything is on, in its usual place, until
 * staff say otherwise. Events also need the feature itself to be on.
 */
export function resolveHomeFeed(
  doc: AppSettingsDoc | undefined
): HomeFeedSettings {
  const saved = doc?.homeFeed;
  const read = (name: keyof typeof HOME_FEED_LIMITS): number => {
    const { min, max, fallback } = HOME_FEED_LIMITS[name];
    const value = saved?.[name];
    return typeof value === "number" && Number.isFinite(value)
      ? Math.min(max, Math.max(min, Math.round(value)))
      : fallback;
  };

  return {
    eventsAfter:
      resolveFeatureFlags(doc).events && saved?.showEvents !== false
        ? read("eventsAfter")
        : null,
    booksAfter: saved?.showBooks === false ? null : read("booksAfter"),
    relatedAfter: saved?.showRelated === false ? null : read("relatedAfter"),
    promoVideos: saved?.showPromoVideos !== false,
    firstAdAfter: read("firstAdAfter"),
    storiesBetweenAds: read("storiesBetweenAds"),
    partnerAdShare: read("partnerAdShare"),
  };
}

/**
 * The text a person shares to invite a friend, with the link filled in.
 *
 * A blank message means "use the default". A message that forgets the link
 * token still gets the link, on the end, because an invitation with no way to
 * install the app is worse than one with the link in an awkward place.
 */
export function resolveShareMessage(doc: AppSettingsDoc | undefined): string {
  const template = doc?.shareMessage?.trim() || DEFAULT_SHARE_MESSAGE;

  return template.includes(SHARE_LINK_TOKEN)
    ? template.split(SHARE_LINK_TOKEN).join(SHARE_URL)
    : `${template} ${SHARE_URL}`;
}

import { ensureNativeAdLoaded } from "#/utils/ad-loader";

/**
 * How many rows past the last one on screen still get their ad requested.
 *
 * Under a screen: time enough for an ad to load at a reading pace, and near
 * enough that it will most likely be seen. It was 10, which asked for two ads
 * each time Home opened, for readers who had not scrolled at all.
 */
export const AD_LOOKAHEAD_ROWS = 3;

type Row = { _type?: string; type?: string; id?: string } | null | undefined;

/**
 * Starts loading the Google ad slots from the top of the feed down to
 * `AD_LOOKAHEAD_ROWS` rows past `lastVisibleIndex`. Slots beyond that load
 * when they get close, or when their row mounts. Safe to call repeatedly:
 * a slot already loaded or loading is a no-op.
 */
export const preloadAdsAhead = (
  tab: string,
  rows: readonly unknown[] | undefined,
  lastVisibleIndex: number
) => {
  if (!rows) {
    return;
  }
  const limit = Math.min(rows.length - 1, lastVisibleIndex + AD_LOOKAHEAD_ROWS);
  for (let index = 0; index <= limit; index++) {
    const row = rows[index] as Row;
    if (row?._type === "ad" && row.type === "gAd" && row.id) {
      ensureNativeAdLoaded(tab, row.id);
    }
  }
};

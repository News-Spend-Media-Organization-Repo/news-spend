import type { NativeAd } from "react-native-google-mobile-ads";

import {
  clearTabAdCache,
  getCachedAd,
  isCachedAdStale,
  isRepeatNearby,
  isSlotEmpty,
  markSlotEmpty,
  markTabAdsStale,
  registerAdSlots,
  setCachedAd,
} from "#/utils/ad-cache";

const fakeAd = () => ({ destroy: jest.fn() }) as unknown as NativeAd;

describe("ad cache slot keys", () => {
  beforeEach(() => {
    clearTabAdCache("latest");
    registerAdSlots("latest", []);
  });

  it("finds a loaded ad after the feed is rebuilt with new slot ids", () => {
    registerAdSlots("latest", ["gAd-a", "gAd-b"]);
    const ad = fakeAd();
    setCachedAd("latest", "gAd-a", ad);

    // The server composed the feed again: same slots, new random ids.
    registerAdSlots("latest", ["gAd-x", "gAd-y"]);

    expect(getCachedAd("latest", "gAd-x")).toBe(ad);
    expect(getCachedAd("latest", "gAd-y")).toBeNull();
  });

  it("keeps a stale ad showing until its replacement arrives", () => {
    jest.useFakeTimers();
    registerAdSlots("latest", ["gAd-a"]);
    const old = fakeAd();
    setCachedAd("latest", "gAd-a", old);

    markTabAdsStale("latest");

    expect(getCachedAd("latest", "gAd-a")).toBe(old);
    expect(isCachedAdStale("latest", "gAd-a")).toBe(true);

    const fresh = fakeAd();
    setCachedAd("latest", "gAd-a", fresh);

    expect(getCachedAd("latest", "gAd-a")).toBe(fresh);
    expect(isCachedAdStale("latest", "gAd-a")).toBe(false);
    // The old ad is released after the row has had time to repaint, not at once.
    expect(old.destroy as jest.Mock).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1000);
    expect(old.destroy as jest.Mock).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });

  it("calls an ad a repeat only when a slot close by holds the same one", () => {
    const named = (headline: string) =>
      ({ destroy: jest.fn(), headline }) as unknown as NativeAd;
    registerAdSlots("latest", ["a", "b", "c", "d"]);
    setCachedAd("latest", "a", named("Bedsheets"));

    expect(isRepeatNearby("latest", "c", named("Bedsheets"))).toBe(true);
    expect(isRepeatNearby("latest", "d", named("Bedsheets"))).toBe(false);
    expect(isRepeatNearby("latest", "b", named("Watches"))).toBe(false);
  });

  it("leaves an empty slot alone until the reader refreshes", () => {
    registerAdSlots("latest", ["a", "b"]);
    markSlotEmpty("latest", "a");

    expect(isSlotEmpty("latest", "a")).toBe(true);
    expect(isSlotEmpty("latest", "b")).toBe(false);

    markTabAdsStale("latest");
    expect(isSlotEmpty("latest", "a")).toBe(false);
  });
});

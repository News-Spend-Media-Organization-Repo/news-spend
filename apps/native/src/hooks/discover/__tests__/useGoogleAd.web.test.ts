import { renderHook } from "@testing-library/react-native";

import { useGoogleAd } from "#/hooks/discover/useGoogleAd.web";

// A web build that stubs the ads library returns null from its hooks, which
// is what crashed the Replit preview (NEWS-SPEND-MEDIA-G6).
jest.mock("react-native-google-mobile-ads", () => ({
  useRewardedInterstitialAd: () => null,
}));

describe("useGoogleAd on web", () => {
  it("reports an ad that never loads instead of crashing", async () => {
    const onRewarded = jest.fn();
    const onClosed = jest.fn();
    const { result } = await renderHook(() =>
      useGoogleAd({ onRewarded, onClosed })
    );

    expect(result.current.isLoaded).toBe(false);
    result.current.load();
    result.current.show();
    expect(onRewarded).not.toHaveBeenCalled();
    expect(onClosed).not.toHaveBeenCalled();
  });
});

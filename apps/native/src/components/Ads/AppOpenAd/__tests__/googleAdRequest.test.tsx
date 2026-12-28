import { act, render } from "@testing-library/react-native";

const mockCreateForAdRequest = jest.fn();

jest.mock("react-native-google-mobile-ads", () => ({
  NativeAd: {
    createForAdRequest: (...args: unknown[]) => mockCreateForAdRequest(...args),
  },
}));
jest.mock("#/lib/adsInit", () => ({
  initializeAdsWhenPermitted: () => Promise.resolve(),
}));
jest.mock("#/lib/adUnits", () => ({ adUnits: { native: "unit" } }));
jest.mock("#/lib/orpc", () => ({
  client: { partnerContent: { getOne: () => Promise.resolve(null) } },
}));
jest.mock("#/utils/adVideoCache", () => ({ preloadAdVideo: jest.fn() }));
jest.mock("#/utils/storage", () => ({
  storage: { getNumber: () => 0, set: jest.fn() },
}));
jest.mock("#/lib/icons", () => ({ CaretRightIcon: () => null }));
jest.mock("heroui-native/bottom-sheet", () => {
  const Pass = ({ children }: { children?: unknown }) => children;
  return {
    BottomSheet: Object.assign(Pass, {
      Content: Pass,
      Overlay: () => null,
      Portal: Pass,
    }),
  };
});
jest.mock("../../../heroui/button", () => {
  const Pass = () => null;
  return { Button: Object.assign(Pass, { Label: Pass }) };
});
jest.mock("../../../heroui/icon", () => ({ Icon: () => null }));
jest.mock("../CustomNewsOpenAd", () => () => null);
jest.mock("../NativeNewsOpenAd", () => () => null);

import { adManagerState, shouldShowNewsClickAd } from "#/state/adManager";
import { appOpenAdSheetState } from "#/state/appOpenAdState";
import AppOpenAd from "../index";

const settle = () => act(async () => {});

/** Opens stories until the next one is the seventh. */
const openStoriesUntilAdIsNext = async () => {
  await act(async () => {
    while (!adManagerState.newsClickAdIsNext) {
      shouldShowNewsClickAd();
    }
  });
};

describe("the Google ad before every seventh story", () => {
  beforeEach(async () => {
    mockCreateForAdRequest.mockReset();
    mockCreateForAdRequest.mockResolvedValue({ destroy: jest.fn() });
    if (adManagerState.newsClickAdIsNext) {
      shouldShowNewsClickAd();
    }
    appOpenAdSheetState.nativeAdReady = false;
    adManagerState.slots["news-click-ads"] = { data: null, status: "ready" };
  });

  it("is not asked for until the story it comes before is next", async () => {
    appOpenAdSheetState.adType = "native";
    await render(<AppOpenAd />);
    await settle();
    expect(mockCreateForAdRequest).not.toHaveBeenCalled();

    await openStoriesUntilAdIsNext();
    expect(mockCreateForAdRequest).toHaveBeenCalledTimes(1);
  });

  it("is not asked for when a partner's ad will be shown instead", async () => {
    appOpenAdSheetState.adType = "custom";
    await render(<AppOpenAd />);
    await openStoriesUntilAdIsNext();
    expect(mockCreateForAdRequest).not.toHaveBeenCalled();
  });

  it("stands in when there is no partner's ad", async () => {
    appOpenAdSheetState.adType = "custom";
    adManagerState.slots["news-click-ads"] = { data: null, status: "error" };
    await render(<AppOpenAd />);
    await openStoriesUntilAdIsNext();
    expect(mockCreateForAdRequest).toHaveBeenCalledTimes(1);
  });

  it("is not kept once it has been shown", async () => {
    appOpenAdSheetState.adType = "native";
    await render(<AppOpenAd />);
    await openStoriesUntilAdIsNext();
    expect(appOpenAdSheetState.nativeAdReady).toBe(true);

    await act(async () => {
      shouldShowNewsClickAd();
      appOpenAdSheetState.open("news-click-ads");
    });
    await act(async () => appOpenAdSheetState.close());
    expect(appOpenAdSheetState.nativeAdReady).toBe(false);
    expect(mockCreateForAdRequest).toHaveBeenCalledTimes(1);
  });
});

import { isExpectedAdFailure } from "../ad-loader";

jest.mock("@sentry/react-native", () => ({
  captureMessage: jest.fn(),
  addBreadcrumb: jest.fn(),
}));
jest.mock("react-native-google-mobile-ads", () => ({
  NativeAd: {},
  NativeAdChoicesPlacement: {},
}));
jest.mock("#/lib/adsInit", () => ({ initializeAdsWhenPermitted: jest.fn() }));
jest.mock("#/lib/adUnits", () => ({ adUnits: {} }));

describe("isExpectedAdFailure", () => {
  it("treats a device that cannot reach Google as expected (EA)", () => {
    expect(
      isExpectedAdFailure(
        'attempt 1: [googleMobileAds/internal-error] Error while connecting to ad server: Unable to resolve host "googleads.g.doubleclick.net": No address associated with hostname'
      )
    ).toBe(true);
  });

  it("keeps no-fill expected", () => {
    expect(
      isExpectedAdFailure("attempt 1: [googleMobileAds/no-fill] No ad to show.")
    ).toBe(true);
  });

  it("still reports timeouts, which are sampled as a signal", () => {
    expect(isExpectedAdFailure("attempt 1: ad request timed out")).toBe(false);
  });

  it("still reports unknown SDK errors", () => {
    expect(
      isExpectedAdFailure(
        "attempt 1: [googleMobileAds/invalid-request] Invalid ad unit"
      )
    ).toBe(false);
  });
});

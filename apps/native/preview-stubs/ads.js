// Expo Go preview only: no ads.
const generic = require("./generic");
const none = () => null;
const client = { initialize: async () => [], setRequestConfiguration: async () => {} };
const ad = () => ({ load() {}, show: async () => {}, loaded: false, addAdEventListener: () => () => {}, addAdEventsListener: () => () => {}, removeAllListeners() {}, destroy() {} });
const format = { createForAdRequest: ad };
const real = {
  __esModule: true,
  default: () => client,
  MobileAds: () => client,
  BannerAd: none, GAMBannerAd: none, NativeAdView: none, NativeAsset: none, NativeMediaView: none,
  InterstitialAd: format, RewardedAd: format, RewardedInterstitialAd: format, AppOpenAd: format,
  NativeAd: { createForAdRequest: () => Promise.reject(new Error("Ads are off in Expo Go")) },
  useForeground: () => {},
  useRewardedInterstitialAd: () => ({ isLoaded: false, isClosed: false, isEarnedReward: false, load() {}, show() {} }),
};
module.exports = new Proxy(real, { get: (t, k) => (k in t ? t[k] : generic[k]) });

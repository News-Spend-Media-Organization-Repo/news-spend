import { proxy } from "valtio";

import type { AdPlacement } from "./adManager";

type AppOpenAdSheetState = {
  isOpen: boolean;
  customAdReady?: boolean;
  nativeAdReady?: boolean;
  adType: "custom" | "native";
  placement: AdPlacement;
  onCloseCallback?: undefined | (() => void);
  open: (placement: AdPlacement, onCloseCallback?: () => void) => void;
  close: () => void;
};

/**
 * How often a partner's ad gets the sheet instead of Google's. It used to be
 * rolled twice at 0.4, which came to this.
 */
const PARTNER_SHARE = 0.64;

const pickAdType = () => (Math.random() < PARTNER_SHARE ? "custom" : "native");

export const appOpenAdSheetState = proxy<AppOpenAdSheetState>({
  isOpen: false,
  onCloseCallback: undefined,
  customAdReady: false,
  nativeAdReady: false,
  adType: pickAdType(),
  placement: "news-click-ads",
  open: (placement, onCloseCallback) => {
    appOpenAdSheetState.placement = placement;
    appOpenAdSheetState.isOpen = true;
    appOpenAdSheetState.onCloseCallback = onCloseCallback;
  },
  close: () => {
    appOpenAdSheetState.isOpen = false;
    appOpenAdSheetState.adType = pickAdType();
    appOpenAdSheetState.onCloseCallback?.();
    appOpenAdSheetState.onCloseCallback = undefined;
  },
});

export const setCustomAdReady = (ready: boolean) => {
  appOpenAdSheetState.customAdReady = ready;
};

export const setNativeAdReady = (ready: boolean) => {
  appOpenAdSheetState.nativeAdReady = ready;
};

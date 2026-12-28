import type { useGoogleAd as useNativeGoogleAd } from "./useGoogleAd";

const noop = () => {
  // The Google Mobile Ads SDK has no web version, so there is nothing to do.
};

const NEVER_LOADED = { isLoaded: false, show: noop, load: noop };

/**
 * Google ads do not exist on web, so this reports one that never loads and
 * leaves the ads library alone. `PartnerAdDialog` already shows the partner ad
 * when no Google ad is ready.
 */
export const useGoogleAd: typeof useNativeGoogleAd = () => NEVER_LOADED;

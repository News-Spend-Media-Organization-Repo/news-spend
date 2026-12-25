import { memo, useEffect, useState } from "react";
import { View } from "react-native";
import {
  type NativeAd,
  NativeAdView,
  NativeAsset,
  NativeAssetType,
  NativeMediaView,
} from "react-native-google-mobile-ads";
import { getCachedAd, isCachedAdStale } from "#/utils/ad-cache";
import { ensureNativeAdLoaded } from "#/utils/ad-loader";
import { SCREENSHOT_MODE } from "#/utils/screenshotMode";
import { Image } from "../heroui/image";
import { Text } from "../heroui/text";
import { AD_BUTTON, AdBadge } from "./adParts";
import {
  AD_MEDIA_SIZE,
  AD_PHOTO_SIZE,
  AdPlaceholder,
  ASSET_INSET,
} from "./adSlot";
import NewsItemFallbackAd from "./NewsItemFallbackAd";

export type NewsItemGoogleAdProp = {
  index: number;
  item: any;
  tab?: string;
  fromFallback?: boolean;
};

/**
 * Google allows a picture to lose a tenth of its width to cropping, no more,
 * so only one close to square may fill a square frame.
 */
const isSquare = (ad: NativeAd) =>
  Math.abs((ad.mediaContent?.aspectRatio || 1) - 1) <= 0.1;

/**
 * What stands where a story has its photo.
 *
 * Google measures a picture as it is drawn, and its checker reports any under
 * 120 on a side. A square one passes just over that. A wide one would be 64
 * tall in the same frame, so its ad shows the advertiser's icon and leaves the
 * picture out, which Google allows. With no icon either, the words take the
 * full width.
 */
function AdPhoto({ ad }: { ad: NativeAd }) {
  if (isSquare(ad)) {
    return (
      // Android rounds only the box around Google's view, not the view.
      <View className="overflow-hidden rounded-xl">
        <NativeMediaView
          resizeMode="cover"
          style={{
            aspectRatio: 1,
            height: AD_MEDIA_SIZE,
            width: AD_MEDIA_SIZE,
          }}
        />
      </View>
    );
  }

  if (!ad.icon?.url) {
    return null;
  }

  return (
    <View
      className="items-center justify-center rounded-xl bg-[#F3F6F8]"
      style={{ height: AD_PHOTO_SIZE, width: AD_PHOTO_SIZE }}
    >
      <NativeAsset assetType={NativeAssetType.ICON}>
        <Image
          contentFit="contain"
          source={{ uri: ad.icon.url }}
          style={{ borderRadius: 8, height: 72, width: 72 }}
        />
      </NativeAsset>
    </View>
  );
}

const NewsItemGoogleAds = memo(({ item, tab }: NewsItemGoogleAdProp) => {
  /**
   * The ad is read from the cache by the slot's id on every render, rather
   * than copied into state when the cell is activated.
   *
   * With `recycleItems` one cell is reused for many ad slots, and the item
   * prop changes underneath it. Ad-as-state meant the first frame after a
   * recycle still painted the PREVIOUS slot's ad (the same ad showing twice,
   * briefly, then flipping), followed by a placeholder frame while the effect
   * caught up, then the real ad: the flash. Reading by id means the cell is
   * correct on the very render that receives the new item.
   */
  const slotId: string = item.id;

  // The ad a load settled with, kept with its slot. It is state (not just a
  // cache re-read) so React Compiler, which memoizes on a call's arguments,
  // cannot hold on to a pre-load null once the load finishes.
  const [loaded, setLoaded] = useState<{ id: string; ad: NativeAd } | null>(
    null
  );
  const nativeAd =
    getCachedAd(tab, slotId) ?? (loaded?.id === slotId ? loaded.ad : null);
  const [failedSlotId, setFailedSlotId] = useState<string | null>(null);
  // Height of the content row, remembered with the slot it was measured for so
  // it can never carry over to the next ad this cell is recycled into.
  // Measured on the row, NOT on the NativeAdView: a view pinned to its own
  // measurement can never report that its content has grown, so anything that
  // lays out later (a wrapped line, a late font, an asset arriving) spills
  // outside the ad view, which is the validator's "assets outside native ad
  // view". The row is never pinned, so it keeps reporting what it needs.
  const [content, setContent] = useState<{ id: string; height: number } | null>(
    null
  );
  const contentHeight = content?.id === slotId ? content.height : 0;

  useEffect(() => {
    // A stale ad is still on screen; carry on to fetch its replacement.
    if (getCachedAd(tab, slotId) && !isCachedAdStale(tab, slotId)) {
      return;
    }
    // A load for this slot — the feed's eager preload, or this one — may
    // already be in flight; ensureNativeAdLoaded joins it rather than
    // starting another.
    let cancelled = false;
    ensureNativeAdLoaded(tab, slotId).then((ad) => {
      // The cell was recycled to another slot, or went away, in the meantime.
      if (cancelled) {
        return;
      }
      if (ad) {
        setLoaded({ id: slotId, ad });
      } else {
        setFailedSlotId(slotId);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [tab, slotId]);

  // Google has nothing for this slot. Give it to a partner ad rather than
  // leaving a hole; if there is no partner ad either, it takes up no space.
  if (!nativeAd && failedSlotId === slotId) {
    return <NewsItemFallbackAd slotId={slotId} />;
  }

  if (!nativeAd) {
    return <AdPlaceholder />;
  }

  return (
    <NativeAdView
      nativeAd={nativeAd}
      style={{
        // Always at least the content plus its inset, rounded UP to a whole
        // number. AdMob's validator measures containment against the ad
        // view's resolved frame, and a fractional height (auto-sized from
        // fractional text metrics) can read as a hair short of the children.
        // An integer floor at or above the content removes the question,
        // and unlike a pinned height it follows the content up and down.
        minHeight: contentHeight + ASSET_INSET * 2,
        width: "100%",
      }}
    >
      <View style={{ padding: ASSET_INSET }} testID="native-ad-inset">
        {/* The same row as a story: photo, title, and a line at the foot. */}
        <View
          className="min-h-26 flex-row gap-3.5"
          onLayout={(e) => {
            const height = Math.ceil(e.nativeEvent.layout.height);
            setContent((prev) =>
              prev?.id === slotId && prev.height === height
                ? prev
                : { id: slotId, height }
            );
          }}
          testID="native-ad-content"
        >
          <AdPhoto ad={nativeAd} />

          <View className="flex-1 justify-between gap-1">
            <View className="flex-row items-center gap-2 pr-5">
              <AdBadge />
              {nativeAd.icon &&
              Math.abs((nativeAd.mediaContent?.aspectRatio || 1) - 1) <= 0.1 ? (
                <NativeAsset assetType={NativeAssetType.ICON}>
                  <Image
                    contentFit="contain"
                    source={{ uri: nativeAd.icon.url }}
                    style={{ borderRadius: 4, height: 20, width: 20 }}
                  />
                </NativeAsset>
              ) : null}
              {nativeAd.advertiser ? (
                <NativeAsset assetType={NativeAssetType.ADVERTISER}>
                  <Text
                    className="shrink text-[#5C5C66] text-[13px]"
                    numberOfLines={1}
                  >
                    {nativeAd.advertiser}
                  </Text>
                </NativeAsset>
              ) : nativeAd.store ? (
                <NativeAsset assetType={NativeAssetType.STORE}>
                  <Text
                    className="shrink text-[#5C5C66] text-[13px]"
                    numberOfLines={1}
                  >
                    {nativeAd.store}
                  </Text>
                </NativeAsset>
              ) : null}
            </View>

            <NativeAsset assetType={NativeAssetType.HEADLINE}>
              <Text
                className="font-semibold text-[15px]/[20px]"
                numberOfLines={2}
              >
                {nativeAd.headline}
              </Text>
            </NativeAsset>

            <NativeAsset assetType={NativeAssetType.CALL_TO_ACTION}>
              <Text className={`${AD_BUTTON} self-end`} numberOfLines={1}>
                {nativeAd.callToAction}
              </Text>
            </NativeAsset>
          </View>
        </View>
      </View>
    </NativeAdView>
  );
});

NewsItemGoogleAds.displayName = "NewsItemGoogleAds";

function NewsItemGoogleAdsGated(props: NewsItemGoogleAdProp) {
  if (SCREENSHOT_MODE) {
    return null;
  }
  return <NewsItemGoogleAds {...props} />;
}

export default NewsItemGoogleAdsGated;

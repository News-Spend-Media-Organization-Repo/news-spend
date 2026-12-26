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
 * Across a narrow phone's 328 points, a picture wider than this would be drawn
 * under the 120 Google asks for.
 */
const WIDEST = 2.6;

/**
 * How an ad's picture is laid out.
 *
 * Google lets a picture lose a tenth of its width to cropping, no more, and
 * its checker reports any drawn under 120 on a side. So a square one stands
 * where a story has its photo, a wide one is shown whole, as a big story has
 * its photo, and a tall one, which would tower over the stories, is left out.
 * Google allows an ad with no picture.
 */
const pictureOf = (ad: NativeAd): "square" | "wide" | "none" => {
  const ratio = ad.mediaContent?.aspectRatio || 1;
  if (Math.abs(ratio - 1) <= 0.1) {
    return "square";
  }
  return ratio > 1 && ratio <= WIDEST ? "wide" : "none";
};

function AdPicture({ ratio }: { ratio: number }) {
  return (
    // Android rounds only the box around Google's view, not the view.
    <View className="shrink-0 overflow-hidden rounded-xl">
      <NativeMediaView
        resizeMode="cover"
        style={{
          aspectRatio: ratio,
          height: AD_MEDIA_SIZE,
          width: AD_MEDIA_SIZE * ratio,
        }}
      />
    </View>
  );
}

/** Stands in for a picture that is left out, when the advertiser has a logo. */
function AdLogo({ url }: { url: string }) {
  return (
    <View
      className="items-center justify-center rounded-xl bg-[#F3F6F8]"
      style={{ height: AD_PHOTO_SIZE, width: AD_PHOTO_SIZE }}
    >
      <NativeAsset assetType={NativeAssetType.ICON}>
        <Image
          contentFit="contain"
          source={{ uri: url }}
          style={{ borderRadius: 8, height: 72, width: 72 }}
        />
      </NativeAsset>
    </View>
  );
}

/** The badge, the logo beside a picture, and who is advertising. */
function AdFrom({
  ad,
  clearOfMark = true,
}: {
  ad: NativeAd;
  clearOfMark?: boolean;
}) {
  const name = ad.advertiser || ad.store;
  return (
    // At the top of an ad, the row stops short of Google's mark in the corner.
    <View
      className={`flex-row items-center gap-2 ${clearOfMark ? "pr-5" : ""}`}
    >
      <AdBadge />
      {pictureOf(ad) !== "none" && ad.icon?.url ? (
        <NativeAsset assetType={NativeAssetType.ICON}>
          <Image
            contentFit="contain"
            source={{ uri: ad.icon.url }}
            style={{ borderRadius: 4, height: 20, width: 20 }}
          />
        </NativeAsset>
      ) : null}
      {name ? (
        <NativeAsset
          assetType={
            ad.advertiser ? NativeAssetType.ADVERTISER : NativeAssetType.STORE
          }
        >
          <Text className="shrink text-[#5C5C66] text-[13px]" numberOfLines={1}>
            {name}
          </Text>
        </NativeAsset>
      ) : null}
    </View>
  );
}

function AdHeadline({ ad }: { ad: NativeAd }) {
  return (
    <NativeAsset assetType={NativeAssetType.HEADLINE}>
      <Text className="font-semibold text-[15px]/[20px]" numberOfLines={2}>
        {ad.headline}
      </Text>
    </NativeAsset>
  );
}

function AdAction({ ad }: { ad: NativeAd }) {
  return (
    <NativeAsset assetType={NativeAssetType.CALL_TO_ACTION}>
      {/* Google wants the button's words whole, so a long one may wrap. */}
      <Text className={`${AD_BUTTON} shrink-0 self-end`} numberOfLines={2}>
        {ad.callToAction}
      </Text>
    </NativeAsset>
  );
}

/** The last line of an ad, laid out as a story's: who it is from, then a pill. */
function AdFoot({ ad }: { ad: NativeAd }) {
  return (
    <View className="flex-row items-center gap-2">
      <View className="flex-1">
        <AdFrom ad={ad} clearOfMark={false} />
      </View>
      <AdAction ad={ad} />
    </View>
  );
}

/** A wide picture, whole and across the screen, as a big story has its photo. */
function WideAd({ ad }: { ad: NativeAd }) {
  return (
    <View className="gap-2">
      {/* Android rounds only the box around Google's view, not the view. */}
      <View className="mb-0.5 overflow-hidden rounded-xl">
        <NativeMediaView
          resizeMode="cover"
          style={{ aspectRatio: ad.mediaContent?.aspectRatio, width: "100%" }}
        />
      </View>
      <NativeAsset assetType={NativeAssetType.HEADLINE}>
        <Text className="font-bold text-[18px]/[24px]" numberOfLines={3}>
          {ad.headline}
        </Text>
      </NativeAsset>
      <AdFoot ad={ad} />
    </View>
  );
}

/** The same row as a story: photo, title, and a line at the foot. */
function RowAd({ ad }: { ad: NativeAd }) {
  const square = pictureOf(ad) === "square";
  return (
    <View className="flex-row gap-3.5">
      {square ? <AdPicture ratio={1} /> : null}
      {!square && ad.icon?.url ? <AdLogo url={ad.icon.url} /> : null}
      <View className="flex-1 justify-between gap-1.5">
        <AdFrom ad={ad} />
        <AdHeadline ad={ad} />
        <AdAction ad={ad} />
      </View>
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
        <View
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
          {pictureOf(nativeAd) === "wide" ? (
            <WideAd ad={nativeAd} />
          ) : (
            <RowAd ad={nativeAd} />
          )}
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

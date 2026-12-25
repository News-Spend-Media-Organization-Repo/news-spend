import type { PartnerContent } from "@news-spend-media/payload/types";
import { memo, useCallback, useMemo } from "react";
import { Pressable, View } from "react-native";

import { usePartnerClick } from "#/hooks/usePartnerClick";
import { getImageData } from "#/utils/getImageData";
import { getCtaLabel } from "#/utils/index";
import { SCREENSHOT_MODE } from "#/utils/screenshotMode";
import { Text } from "../heroui/text";
import { SizedImage } from "../SizedImage";
import { AD_BUTTON, AdHeading } from "./adParts";

function NewsItemAds({
  item,
  index,
  fromFallback,
}: {
  item: {
    _type: string;
    id: string;
    payload: PartnerContent;
  };
  index?: number;
  fromFallback?: boolean;
}) {
  const imageData = useMemo(
    () => getImageData(item?.payload?.media, "thumbnail"),
    [item?.payload?.media]
  );
  const { url, fallbackUrl, blurhash } = imageData;

  const partnerContent = item.payload;
  const { handleClick } = usePartnerClick();

  /**
   * "homepage-ads-banner" is where every item reaching this component was
   * requested: the server-composed feed draws its in-house ads from it
   * (news/ad-manager.ts) and NewsItemFallbackAd queries it directly.
   *
   * Routed through usePartnerClick rather than opening the URL directly. A
   * CPA partner's click has to be recorded and its clickId appended before
   * the link opens, or the postback lands with nothing to attribute it to.
   * The hook also decides in-app browser vs leaving for the store.
   */
  const onPress = useCallback(
    () => handleClick(partnerContent, "homepage-ads-banner"),
    [handleClick, partnerContent]
  );

  // Memoize partner name to prevent recalculation
  const partnerName = useMemo(
    () =>
      typeof partnerContent?.partner === "string"
        ? partnerContent.partner
        : partnerContent?.partner?.companyName,
    [partnerContent?.partner]
  );

  // Memoize CTA label
  const ctaLabel = useMemo(
    () => getCtaLabel(partnerContent?.cta),
    [partnerContent?.cta]
  );

  return (
    <Pressable
      accessibilityRole="button"
      className="flex-row gap-3.5"
      onPress={onPress}
    >
      <SizedImage
        className="size-26 rounded-xl"
        contentFit="cover"
        fallbackSource={fallbackUrl}
        placeholder={{
          blurhash,
        }}
        placeholderContentFit="cover"
        recyclingKey={item.id}
        source={url}
      />
      <View className="flex-1 gap-1">
        <AdHeading advertiser={partnerName} />
        <Text className="font-semibold text-[15px]/[20px]" numberOfLines={2}>
          {partnerContent.title}
        </Text>
        {partnerContent.condition ? (
          <Text className="text-[#5C5C66]" numberOfLines={3}>
            {partnerContent.condition}
          </Text>
        ) : null}
        <Text className={`${AD_BUTTON} mt-1 self-end`} numberOfLines={1}>
          {ctaLabel}
        </Text>
      </View>
    </Pressable>
  );
}

const MemoNewsItemAds = memo(NewsItemAds);

export default function NewsItemAdsGated(
  props: Parameters<typeof NewsItemAds>[0]
) {
  if (SCREENSHOT_MODE) {
    return null;
  }
  return <MemoNewsItemAds {...props} />;
}

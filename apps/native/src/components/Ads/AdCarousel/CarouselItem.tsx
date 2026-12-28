// biome-ignore lint/style/useFilenamingConvention: PascalCase matches existing convention

import type React from "react";
import { useMemo } from "react";
import type { ScrollViewProps } from "react-native";
import { View } from "react-native";
import { ScrollView } from "react-native-gesture-handler";
import { Image } from "#/components/heroui/image";
import { getImageData } from "#/utils/getImageData";
import type { AdCarouselRef, CarouselItemData } from "./types";
import VideoComponent from "./VideoComponent";

export const CustomScrollView = (props: ScrollViewProps) => (
  <ScrollView {...props} />
);

const CarouselItem = ({
  item,
  index,
  mainWidth,
  adCarouselRef,
}: {
  item: CarouselItemData;
  index: number;
  /** The first item's width. Its shape, 16:9, sets the height of them all. */
  mainWidth: number;
  adCarouselRef: React.RefObject<AdCarouselRef | null>;
}) => {
  const blk = item.layout?.[0];
  const isFirstItem = index === 0;

  const { url, blurhash } = useMemo(
    () =>
      getImageData(blk?.blockType === "promo-image" ? blk?.image : undefined),
    [blk]
  );

  const itemWidth = isFirstItem ? mainWidth : 120;

  return (
    <View
      className="overflow-hidden rounded-xl"
      style={{
        width: itemWidth,
        height: (mainWidth * 9) / 16,
      }}
    >
      {blk?.blockType === "promo-video-source" ? (
        <VideoComponent
          adCarouselRef={adCarouselRef}
          item={blk}
          width={itemWidth}
        />
      ) : (
        <Image
          className="flex-1"
          contentFit="cover"
          placeholder={{ blurhash }}
          source={url}
          style={{ width: "100%" }}
        />
      )}
    </View>
  );
};

export default CarouselItem;

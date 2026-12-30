import type { News } from "@news-spend-media/payload/types";
import type { RefObject } from "react";
import type { LayoutChangeEvent } from "react-native";
import { View } from "react-native";
import { Text } from "../heroui/text";
import type { PublisherStory } from "./PublisherNewsSection";
import SpecialCoverage from "./SpecialCoverage";
import TrendingNews from "./TrendingNews";
import { FEED_PADDING_TOP, type TrendingVisibility } from "./trendingCarousel";

export default function HomeListHeader({
  news,
  publisherStories = [],
  specialCoverage = [],
  trendingVisibility,
}: {
  news: News[];
  publisherStories?: PublisherStory[];
  specialCoverage: News[];
  trendingVisibility?: RefObject<TrendingVisibility>;
}) {
  const onTrendingLayout = (event: LayoutChangeEvent) => {
    const { y, height } = event.nativeEvent.layout;
    if (trendingVisibility?.current) {
      trendingVisibility.current.top = y + FEED_PADDING_TOP;
      trendingVisibility.current.bottom = y + height + FEED_PADDING_TOP;
    }
  };

  return (
    <View className="gap-5">
      <View className="gap-3" onLayout={onTrendingLayout}>
        <Text accessibilityRole="header" className="px-4 font-bold text-lg">
          Trending News
        </Text>
        <TrendingNews
          news={news}
          publisherStories={publisherStories}
          visibilityRef={trendingVisibility}
        />
      </View>

      <SpecialCoverage specialCoverage={specialCoverage} />
      <Text accessibilityRole="header" className="px-4 font-bold text-lg">
        Latest News
      </Text>
    </View>
  );
}

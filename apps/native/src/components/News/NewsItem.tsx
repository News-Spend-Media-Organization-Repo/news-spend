import type { News } from "@news-spend-media/payload/types";
import { memo } from "react";
import { Pressable, View } from "react-native";
import { getImageData } from "#/utils/getImageData";
import { Text } from "../heroui/text";
import { SizedImage } from "../SizedImage";
import { StoryFoot, storyLabel } from "./StoryFoot";
import { useOpenStory } from "./useOpenStory";

function NewsItem({
  news,
  latest,
  onOpen,
}: {
  news: News;
  /** In a list that mixes categories, so the row names its own. */
  latest?: boolean;
  /** Called when the row is tapped, before the article or ad opens. */
  onOpen?: () => void;
}) {
  const { url, fallbackUrl, blurhash } = getImageData(news.image, "thumbnail");
  const openStory = useOpenStory();

  return (
    <Pressable
      accessibilityLabel={storyLabel(news)}
      accessibilityRole="button"
      onPress={() => {
        onOpen?.();
        openStory(news, latest);
      }}
    >
      <View className="flex-row gap-3.5">
        <SizedImage
          className="size-26 rounded-xl"
          contentFit="cover"
          fallbackSource={fallbackUrl}
          placeholder={{ blurhash }}
          placeholderContentFit="cover"
          recyclingKey={news.id}
          source={url}
        />
        <View className="flex-1 justify-between gap-1">
          <Text
            accessible={false}
            className="font-semibold text-[15px]/[20px]"
            numberOfLines={4}
          >
            {news.title}
          </Text>
          <StoryFoot showCategory={latest === true} story={news} />
        </View>
      </View>
    </Pressable>
  );
}

/**
 * Memoised: the feed re-renders on every page append, viewability change and
 * refetch, and `recycleItems` limits how many cells exist but not how often
 * each one re-renders.
 */
export default memo(NewsItem);

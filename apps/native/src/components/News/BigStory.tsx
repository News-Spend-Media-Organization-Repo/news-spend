import type { News } from "@news-spend-media/payload/types";
import { memo } from "react";
import { Pressable } from "react-native";
import { getImageData } from "#/utils/getImageData";
import { Text } from "../heroui/text";
import { SizedImage } from "../SizedImage";
import { StoryFoot, storyLabel } from "./StoryFoot";
import { useOpenStory } from "./useOpenStory";

/** News photos keep faces above the middle, so a wide crop looks higher up. */
export const ABOVE_CENTRE = { left: "50%", top: "25%" } as const;

/** Every few stories, one with its photo across the screen. */
function BigStory({ news }: { news: News }) {
  const { url, fallbackUrl, blurhash } = getImageData(news.image, "mobile");
  const openStory = useOpenStory();

  return (
    <Pressable
      accessibilityLabel={storyLabel(news)}
      accessibilityRole="button"
      className="gap-2"
      onPress={() => openStory(news, true)}
    >
      <SizedImage
        className="mb-0.5 w-full rounded-xl"
        contentFit="cover"
        contentPosition={ABOVE_CENTRE}
        fallbackSource={fallbackUrl}
        placeholder={{ blurhash }}
        placeholderContentFit="cover"
        recyclingKey={news.id}
        source={url}
        style={{ aspectRatio: 358 / 196 }}
      />
      <Text
        accessible={false}
        className="font-bold text-[18px]/[24px]"
        numberOfLines={4}
      >
        {news.title}
      </Text>
      <StoryFoot story={news} />
    </Pressable>
  );
}

export default memo(BigStory);

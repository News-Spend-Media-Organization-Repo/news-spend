import {
  LegendList,
  type LegendListRenderItemProps,
} from "@legendapp/list/react-native";
import type { News } from "@news-spend-media/payload/types";
import { memo, useCallback, useMemo } from "react";
import {
  Pressable,
  type ScrollViewProps,
  useWindowDimensions,
} from "react-native";
import { ScrollView } from "react-native-gesture-handler";
import {
  RELATED_ITEM_GAP,
  RELATED_ITEM_WIDTH_RATIO,
} from "#/hooks/news/relatedImpressions";
import { getImageData } from "#/utils/getImageData";
import { Text } from "../heroui/text";
import { SizedImage } from "../SizedImage";
import { StoryFoot, storyLabel } from "./StoryFoot";
import { useOpenStory } from "./useOpenStory";

const TITLE_LINES = 4;
const TITLE_LINE_HEIGHT = 20;

const CustomScrollView = (props: ScrollViewProps) => <ScrollView {...props} />;

const RelatedItem = memo(({ item }: { item: News }) => {
  const { width, fontScale } = useWindowDimensions();
  const { url, fallbackUrl, blurhash } = getImageData(item.image, "mobile");
  const openStory = useOpenStory();

  return (
    <Pressable
      accessibilityLabel={storyLabel(item)}
      accessibilityRole="button"
      className="gap-2"
      onPress={() => openStory(item)}
      style={{ width: width * RELATED_ITEM_WIDTH_RATIO }}
    >
      <SizedImage
        className="w-full rounded-xl"
        contentFit="cover"
        fallbackSource={fallbackUrl}
        placeholder={{ blurhash }}
        placeholderContentFit="cover"
        recyclingKey={item.id}
        source={url}
        style={{ height: width * 0.32 }}
      />
      <Text
        accessible={false}
        className="font-semibold text-[15px]/[20px]"
        numberOfLines={TITLE_LINES}
        // The same height for every title keeps the points in one line across.
        style={{ minHeight: TITLE_LINES * TITLE_LINE_HEIGHT * fontScale }}
      >
        {item.title}
      </Text>
      <StoryFoot showTime={false} story={item} />
    </Pressable>
  );
});

const keyExtractor = (item: News) => item.id;

function RelatedNews({ news }: { news: News[] | undefined }) {
  // A feed saved by an older version can still hold an ad in this row.
  const stories = useMemo(
    () => news?.filter((item) => item.type === "article") ?? [],
    [news]
  );

  const renderItem = useCallback(
    ({ item }: LegendListRenderItemProps<News>) => <RelatedItem item={item} />,
    []
  );

  if (stories.length === 0) {
    return null;
  }

  return (
    <>
      <Text
        accessibilityRole="header"
        className="px-4 pt-2 pb-3 font-bold text-lg"
      >
        People are also reading
      </Text>
      <LegendList
        contentContainerStyle={{
          gap: RELATED_ITEM_GAP,
          paddingHorizontal: 16,
        }}
        data={stories}
        horizontal
        keyExtractor={keyExtractor}
        recycleItems
        renderItem={renderItem}
        renderScrollComponent={CustomScrollView}
        showsHorizontalScrollIndicator={false}
      />
    </>
  );
}

export default memo(RelatedNews);

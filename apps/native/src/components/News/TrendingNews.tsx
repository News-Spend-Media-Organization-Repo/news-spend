import {
  LegendList,
  type LegendListRef,
  type LegendListRenderItemProps,
} from "@legendapp/list/react-native";
import type { News } from "@news-spend-media/payload/types";
import { useIsFocused } from "@react-navigation/native";
import type { RefObject } from "react";
import { useCallback, useEffect, useRef } from "react";
import {
  Dimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  type ScrollViewProps,
  useWindowDimensions,
  View,
} from "react-native";
import { ScrollView } from "react-native-gesture-handler";
import { useImpressionViewability } from "#/hooks/news/useImpressionViewability";
import { useMovesByItself } from "#/hooks/useMovesByItself";
import { getImageData } from "#/utils/getImageData";
import { Text } from "../heroui/text";
import { SizedImage } from "../SizedImage";
import { ABOVE_CENTRE } from "./BigStory";
import { StoryFoot, storyLabel } from "./StoryFoot";
import {
  nextTrendingIndex,
  TRENDING_AUTO_ADVANCE_MS,
  type TrendingDirection,
  type TrendingVisibility,
} from "./trendingCarousel";
import { useOpenStory } from "./useOpenStory";

export { nextTrendingIndex } from "./trendingCarousel";

const EDGE = 16;
const GAP = 10;
const PHOTO_HEIGHT = 168;
/** Two lines of title and the line under them, at the usual text size. */
const TEXT_HEIGHT = 100;
const TITLE_HEIGHT = 44;
const ITEM_WIDTH = Dimensions.get("window").width * 0.87;
const FULL_SIZE = ITEM_WIDTH + GAP;

const CustomScrollView = (props: ScrollViewProps) => <ScrollView {...props} />;

export default function TrendingNews({
  news,
  visibilityRef,
}: {
  news: News[];
  visibilityRef?: RefObject<TrendingVisibility>;
}) {
  const listRef = useRef<LegendListRef | null>(null);
  const focused = useIsFocused();
  const movesByItself = useMovesByItself();
  const { fontScale } = useWindowDimensions();
  const height = PHOTO_HEIGHT + Math.ceil(TEXT_HEIGHT * Math.max(1, fontScale));
  const indexRef = useRef(0);
  const directionRef = useRef<TrendingDirection>(1);
  const draggingRef = useRef(false);
  // Restarts the auto-advance countdown; set by the effect below.
  const restartAutoAdvanceRef = useRef<() => void>(() => {
    // Replaced once the interval effect mounts.
  });
  const count = news.length;
  const viewabilityConfigCallbackPairs =
    useImpressionViewability("HomeTrending");
  const renderItem = useCallback(
    ({ item }: LegendListRenderItemProps<News>) => (
      <TrendingNewsItem height={height} item={item} />
    ),
    [height]
  );

  useEffect(() => {
    if (!(focused && movesByItself) || count <= 1) {
      return;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    const scheduleNext = () => {
      // Cancel the pending tick first: a manual swipe calls this to restart
      // the countdown, and leaving the old timeout alive would double it.
      if (timer) {
        clearTimeout(timer);
      }
      timer = setTimeout(() => {
        // Never advance while hidden: the impression hook counts any card that
        // becomes visible, even one the reader has not scrolled to. Nor while
        // the reader is dragging.
        if (draggingRef.current || visibilityRef?.current?.visible === false) {
          scheduleNext();
          return;
        }
        const next = nextTrendingIndex(
          indexRef.current,
          count,
          directionRef.current
        );
        indexRef.current = next.index;
        directionRef.current = next.direction;
        listRef.current?.scrollToOffset({
          offset: next.index * FULL_SIZE,
          animated: true,
        });
        scheduleNext();
      }, TRENDING_AUTO_ADVANCE_MS);
    };

    scheduleNext();
    restartAutoAdvanceRef.current = scheduleNext;

    return () => {
      if (timer) {
        clearTimeout(timer);
      }
      restartAutoAdvanceRef.current = () => {
        // Unmounted: nothing left to restart.
      };
    };
  }, [focused, movesByItself, count, visibilityRef]);

  const onScrollBeginDrag = useCallback(() => {
    draggingRef.current = true;
  }, []);
  const onScrollEndDrag = useCallback(() => {
    draggingRef.current = false;
    // A manual swipe restarts the countdown, so the carousel waits a full
    // cycle before moving itself instead of finishing a nearly-due one.
    restartAutoAdvanceRef.current();
  }, []);
  const onMomentumScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const index = Math.round(event.nativeEvent.contentOffset.x / FULL_SIZE);
      indexRef.current = Math.max(0, Math.min(index, count - 1));
    },
    [count]
  );

  return (
    <LegendList
      contentContainerStyle={{ gap: GAP, paddingHorizontal: EDGE }}
      data={news}
      decelerationRate="fast"
      estimatedItemSize={ITEM_WIDTH}
      horizontal
      keyExtractor={(item, index) => `${item.id}-${index}`}
      onMomentumScrollEnd={onMomentumScrollEnd}
      onScrollBeginDrag={onScrollBeginDrag}
      onScrollEndDrag={onScrollEndDrag}
      pagingEnabled
      recycleItems
      ref={listRef}
      renderItem={renderItem}
      renderScrollComponent={CustomScrollView}
      showsHorizontalScrollIndicator={false}
      snapToAlignment="start"
      snapToInterval={FULL_SIZE}
      style={{ height }}
      viewabilityConfigCallbackPairs={viewabilityConfigCallbackPairs}
    />
  );
}

const TrendingNewsItem = ({ item, height }: { item: News; height: number }) => {
  const { url, fallbackUrl, blurhash } = getImageData(item?.image, "mobile");
  const { fontScale } = useWindowDimensions();
  const openStory = useOpenStory();

  return (
    <Pressable
      accessibilityLabel={storyLabel(item)}
      accessibilityRole="button"
      className="overflow-hidden rounded-2xl bg-news-frame-bg"
      onPress={() => openStory(item)}
      style={{ height, width: ITEM_WIDTH }}
    >
      <SizedImage
        contentFit="cover"
        contentPosition={ABOVE_CENTRE}
        fallbackSource={fallbackUrl}
        placeholder={{ blurhash }}
        placeholderContentFit="cover"
        recyclingKey={item.id}
        source={url}
        style={{ height: PHOTO_HEIGHT, width: "100%" }}
      />
      <View className="flex-1 justify-between px-4 pt-3 pb-3.5">
        <Text
          accessible={false}
          className="font-bold text-[17px]/[22px] text-news-frame-fg"
          numberOfLines={2}
          style={{ minHeight: TITLE_HEIGHT * fontScale }}
        >
          {item.title}
        </Text>
        <StoryFoot onStoryFrame story={item} />
      </View>
    </Pressable>
  );
};

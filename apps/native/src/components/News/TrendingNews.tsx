import {
  LegendList,
  type LegendListRef,
  type LegendListRenderItemProps,
} from "@legendapp/list/react-native";
import type { News } from "@news-spend-media/payload/types";
import { useIsFocused, useNavigation } from "@react-navigation/native";
import type { RefObject } from "react";
import { useCallback, useEffect, useRef } from "react";
import {
  Dimensions,
  Image,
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
import { shortTimeAgo } from "#/utils/shortTimeAgo";
import { Text } from "../heroui/text";
import { SizedImage } from "../SizedImage";
import { ABOVE_CENTRE } from "./BigStory";
import type { PublisherStory } from "./PublisherNewsSection";
import { StoryFoot, storyLabel } from "./StoryFoot";
import {
  nextTrendingIndex,
  TRENDING_AUTO_ADVANCE_MS,
  TRENDING_PUBLISHER_STORY_COUNT,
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
const PUBLISHER_TEXT_HEIGHT = 148;
const TITLE_HEIGHT = 44;
const ITEM_WIDTH = Dimensions.get("window").width * 0.87;
const FULL_SIZE = ITEM_WIDTH + GAP;

const CustomScrollView = (props: ScrollViewProps) => <ScrollView {...props} />;
type TrendingItem = News | PublisherStory;

function publishedDate(value: string | null): string {
  if (!value) {
    return "";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
  }).format(date);
}

export default function TrendingNews({
  news,
  publisherStories = [],
  visibilityRef,
}: {
  news: News[];
  publisherStories?: PublisherStory[];
  visibilityRef?: RefObject<TrendingVisibility>;
}) {
  const listRef = useRef<LegendListRef | null>(null);
  const focused = useIsFocused();
  const movesByItself = useMovesByItself();
  const { fontScale } = useWindowDimensions();
  const stories: TrendingItem[] =
    news.length > 0
      ? news
      : publisherStories.slice(0, TRENDING_PUBLISHER_STORY_COUNT);
  const height =
    PHOTO_HEIGHT +
    Math.ceil(
      (news.length > 0 ? TEXT_HEIGHT : PUBLISHER_TEXT_HEIGHT) *
        Math.max(1, fontScale)
    );
  const indexRef = useRef(0);
  const directionRef = useRef<TrendingDirection>(1);
  const draggingRef = useRef(false);
  // Restarts the auto-advance countdown; set by the effect below.
  const restartAutoAdvanceRef = useRef<() => void>(() => {
    // Replaced once the interval effect mounts.
  });
  const count = stories.length;
  const viewabilityConfigCallbackPairs =
    useImpressionViewability("HomeTrending");
  const renderItem = useCallback(
    ({ item }: LegendListRenderItemProps<TrendingItem>) =>
      "source" in item ? (
        <PublisherTrendingNewsItem height={height} item={item} />
      ) : (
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

  if (count === 0) {
    return (
      <View
        className="mx-4 justify-center rounded-2xl bg-news-frame-bg px-5"
        style={{ height: PHOTO_HEIGHT + TEXT_HEIGHT }}
      >
        <Text className="font-semibold text-news-frame-fg">
          No current headlines are available. Check back shortly.
        </Text>
      </View>
    );
  }

  return (
    <LegendList
      contentContainerStyle={{ gap: GAP, paddingHorizontal: EDGE }}
      data={stories}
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
      // Publisher records use synthetic ids; only CMS UUIDs belong in news
      // impression analytics.
      viewabilityConfigCallbackPairs={
        news.length > 0 ? viewabilityConfigCallbackPairs : undefined
      }
    />
  );
}

const PublisherTrendingNewsItem = ({
  item,
  height,
}: {
  item: PublisherStory;
  height: number;
}) => {
  const navigation = useNavigation("NewsHome");
  const dateAndAge = [
    publishedDate(item.publishedAt),
    shortTimeAgo(item.publishedAt),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Pressable
      accessibilityLabel={`Open ${item.title} from ${item.source}`}
      accessibilityRole="button"
      className="overflow-hidden rounded-2xl bg-news-frame-bg"
      onPress={() =>
        navigation.navigate("InAppBrowser", {
          url: item.url,
          title: item.title,
          confirmOnLeave: false,
        })
      }
      style={{ height, width: ITEM_WIDTH }}
    >
      {item.imageUrl ? (
        <Image
          accessibilityLabel={`Image for ${item.title}`}
          resizeMode="cover"
          source={{ uri: item.imageUrl }}
          style={{ height: PHOTO_HEIGHT, width: "100%" }}
        />
      ) : (
        <View
          className="bg-s-75"
          style={{ height: PHOTO_HEIGHT, width: "100%" }}
        />
      )}
      <View className="flex-1 justify-between gap-2 px-4 pt-3 pb-3.5">
        <View className="gap-1.5">
          <View className="flex-row items-center justify-between gap-2">
            <Text
              className="shrink font-semibold text-[12px] text-news-frame-muted"
              numberOfLines={1}
            >
              {item.source}
            </Text>
            {dateAndAge ? (
              <Text
                className="shrink-0 text-[12px] text-news-frame-muted"
                numberOfLines={1}
              >
                {dateAndAge}
              </Text>
            ) : null}
          </View>
          <Text
            className="font-bold text-[17px]/[22px] text-news-frame-fg"
            numberOfLines={2}
          >
            {item.title}
          </Text>
          {item.summary ? (
            <Text
              className="text-[13px]/[18px] text-news-frame-muted"
              numberOfLines={2}
            >
              {item.summary}
            </Text>
          ) : null}
        </View>
        <Text className="font-semibold text-[12px] text-news-frame-muted">
          Read inside NewsSpend
        </Text>
      </View>
    </Pressable>
  );
};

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

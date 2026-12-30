import {
  LegendList,
  type LegendListRef,
  type LegendListRenderItemProps,
} from "@legendapp/list/react-native";
import type { News } from "@news-spend-media/payload/types";
import { useScrollToTop } from "@react-navigation/native";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Spinner } from "heroui-native/spinner";
import type { RefObject } from "react";
import { memo, useCallback, useEffect, useMemo, useRef } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { Dimensions, View } from "react-native";
import { subscribeKey } from "valtio/utils";
import type { AdCarouselRef } from "#/components/Ads/AdCarousel";
import AdCarousel from "#/components/Ads/AdCarousel";
import NewsItemAd from "#/components/Ads/NewsItemAd";
import NewsItemGoogleAds from "#/components/Ads/NewsItemGoogleAd";
import {
  NEWS_FEED_REFETCH_INTERVAL_MS,
  NEWS_FEED_STALE_TIME_MS,
} from "#/hooks/news/constants";
import { homeFeedInfiniteKey, homeFeedInput } from "#/hooks/news/feedKeys";
import { relatedArticlesSeenOnArrival } from "#/hooks/news/relatedImpressions";
import type { ImpressionToken } from "#/hooks/news/useImpressionViewability";
import { useNewsAnalytics } from "#/hooks/news/useNewsAnalytics";
import { usePartnerImpressionViewability } from "#/hooks/news/usePartnerImpressionViewability";
import { useRefetchOnReturn } from "#/hooks/news/useRefetchOnReturn";
import { useMarkInteractive } from "#/hooks/useMarkInteractive";
import { usePartnerEvents } from "#/hooks/usePartnerEvents";
import { useRefreshByUser } from "#/hooks/useRefreshByUser";
import { orpc, type RouterOutputs } from "#/lib/orpc";
import { queryClient } from "#/lib/tanstackQuery";
import { useEventsEnabled } from "#/state/feature-flags";
import { routeState, useTabBarHeight } from "#/state/route-state";
import { markTabAdsStale, registerAdSlots } from "#/utils/ad-cache";
import { preloadAdsAhead } from "#/utils/ad-preload";
import { PERSISTED_QUERY_MAX_AGE_MS } from "#/utils/clientPersister";
import { flattenPages } from "#/utils/flattenPages";
import { AdRow } from "../AdRow";
import BigStory from "../BigStory";
import BooksSection from "../BooksSection";
import { BOOKS_PLACEMENT, booksSeenOnArrival } from "../booksRow";
import EventsSection from "../EventsSection";
import { FeedMessage } from "../FeedMessage";
import HomeListHeader from "../HomeListHeader";
import HomeListSkeleton from "../HomeListSkeleton";
import NewsItem from "../NewsItem";
import PublisherNewsSection, {
  type PublisherStory,
} from "../PublisherNewsSection";
import RelatedNews from "../RelatedNews";
import {
  createTrendingVisibility,
  TRENDING_PUBLISHER_STORY_COUNT,
  type TrendingVisibility,
} from "../trendingCarousel";
import { rowsWithLine } from "./feedOrder";
import { buildLatestViewabilityPairs } from "./feedViewability";

type FeedPage = RouterOutputs["news"]["feed"];
type FeedItem = FeedPage["docs"][number];
type PublisherNewsRow = Extract<FeedItem, { _type: "publisherNews" }>;
type HomeFeed = {
  rows: FeedItem[];
  /** Stories shown with their photo across the screen. */
  bigIds: ReadonlySet<string>;
  /** Rows with a line under them. */
  lineIds: ReadonlySet<string>;
};

// Stable empty fallbacks. Inline `?? []` would mint a new identity every
// render and defeat MemoizedListHeader's memo.
const NO_STORIES: News[] = [];
const EMPTY_FEED: HomeFeed = {
  rows: [],
  bigIds: new Set(),
  lineIds: new Set(),
};

function publisherStoriesRemaining(
  stories: PublisherNewsRow["data"],
  usedAsTrending: boolean
) {
  return usedAsTrending
    ? stories.slice(TRENDING_PUBLISHER_STORY_COUNT)
    : stories;
}

const MemoizedListHeader = memo(
  ({
    news,
    publisherStories,
    specialCoverage,
    trendingVisibility,
  }: {
    news: News[];
    publisherStories: PublisherStory[];
    specialCoverage: News[];
    trendingVisibility: RefObject<TrendingVisibility>;
  }) => (
    <HomeListHeader
      news={news}
      publisherStories={publisherStories}
      specialCoverage={specialCoverage}
      trendingVisibility={trendingVisibility}
    />
  )
);

/**
 * Rough heights per row type, in px.
 *
 * The feed mixes rows whose heights differ by several multiples. Without an
 * estimate LegendList guesses one size for all of them, which is what produces
 * the scroll-position jumps and blank frames during a fast scroll. These do not
 * need to be exact, only in the right range.
 */
const STORY_HEIGHT = 133;
const ROW_HEIGHTS: Record<string, number> = {
  adCarousel: 350,
  bigStory: 330,
  books: 270,
  events: 205,
  gAd: 153,
  inHouse: 160,
  relatedNews: 345,
  publisherNews: 370,
};

const rowType = (item: FeedItem): string | undefined => {
  if (!item) {
    return;
  }
  return ("type" in item && item.type) || ("_type" in item && item._type) || "";
};

const Latest = memo(
  ({
    isActiveTab,
    ref,
  }: {
    isActiveTab: boolean;
    ref: RefObject<LegendListRef>;
  }) => {
    const mediaRefs = useRef<(AdCarouselRef | null)[]>([]);

    // `renderItem` is a plain callback handed to LegendList, not a component —
    // React Compiler's auto-memoization only reaches components and hooks, so
    // an inline ref callback written directly in renderItem gets a fresh
    // identity on every invocation, forcing React to detach/reattach the ref
    // on every re-render of that row instead of only on mount. These caches
    // keep one stable function per key across the list's lifetime.
    const mediaRefCallbacks = useRef<
      Map<number, (itemRef: AdCarouselRef | null) => void>
    >(new Map());
    const getMediaRefCallback = useCallback((index: number) => {
      let cb = mediaRefCallbacks.current.get(index);
      if (!cb) {
        cb = (itemRef) => {
          mediaRefs.current[index] = itemRef;
        };
        mediaRefCallbacks.current.set(index, cb);
      }
      return cb;
    }, []);

    const tabBarHeight = useTabBarHeight();
    const { trackImpression } = useNewsAnalytics();
    const { trackImpression: trackBookSeen } = usePartnerEvents();
    const trackImpressionRef = useRef(trackImpression);
    useEffect(() => {
      trackImpressionRef.current = trackImpression;
    }, [trackImpression]);

    // Stable ref to feed data for use inside onViewableItemsChanged without
    // needing to re-create the callback on every render.
    const feedRowsRef = useRef<FeedItem[]>([]);
    const previousTabName = useRef(routeState.tabName);
    useEffect(() => {
      const unsubscribe = subscribeKey(routeState, "tabName", (v) => {
        if (
          v !== previousTabName.current &&
          previousTabName.current === "latest"
        ) {
          for (const mediaRef of mediaRefs.current) {
            try {
              mediaRef?.pause();
            } catch {}
          }
        }
        previousTabName.current = v;
      });
      return unsubscribe;
    }, []);

    // Read at request time by `input` below, so only the specific fetch
    // triggered by pull-to-refresh carries it — passive refetches (tab
    // switch, app foreground, article-back) still hit the server's 90s
    // composed-feed cache instead of forcing a fresh ad on every return.
    const forceRefreshRef = useRef(false);

    const {
      data: news,
      dataUpdatedAt,
      fetchNextPage,
      fetchStatus,
      hasNextPage,
      isError,
      isFetching,
      isPending,
      refetch,
    } = useInfiniteQuery(
      orpc.news.feed.infiniteOptions({
        input: (cursor: string | undefined) =>
          homeFeedInput(cursor, forceRefreshRef.current),
        getNextPageParam: (lastPage) => lastPage?.nextCursor,
        initialPageParam: undefined,
        staleTime: NEWS_FEED_STALE_TIME_MS,
        // Kept as long as the persisted cache, so a feed that was on disk at
        // kill is still there for the splash-gated rehydrate to hand back.
        gcTime: PERSISTED_QUERY_MAX_AGE_MS,
        // Poll while the home feed is on screen. Without this the only
        // refresh triggers were app foreground and returning to the tab, so a
        // reader watching the screen never saw a newly published story land.
        refetchInterval: NEWS_FEED_REFETCH_INTERVAL_MS,
      })
    );

    const refetchFresh = useCallback(async () => {
      forceRefreshRef.current = true;
      try {
        await refetch();
      } finally {
        forceRefreshRef.current = false;
      }
    }, [refetch]);

    const eventsEnabled = useEventsEnabled();
    const feed = useMemo<HomeFeed>(() => {
      if (!news) {
        return EMPTY_FEED;
      }
      // The server leaves events out while they are off. A feed saved before
      // that has them still, and their screens are gone.
      const rows = flattenPages(news.pages, (page) => page.docs).filter(
        (row) => eventsEnabled || !("_type" in row && row._type === "events")
      );
      return {
        rows,
        bigIds: new Set(flattenPages(news.pages, (page) => page.bigIds)),
        lineIds: rowsWithLine(rows),
      };
    }, [news, eventsEnabled]);
    feedRowsRef.current = feed.rows;
    const cmsTrending = news?.pages[0]?.trending ?? NO_STORIES;
    const publisherNewsRow = feed.rows.find(
      (row): row is PublisherNewsRow =>
        "_type" in row && row._type === "publisherNews"
    );
    const publisherStories = publisherNewsRow?.data ?? [];
    const usesPublisherTrendingFallback = cmsTrending.length === 0;

    // Tell the ad cache which ids are this feed's ad slots, in order, so a
    // rebuilt feed (new ids) finds the ads it already loaded. Done in
    // render, before any slot mounts, because the slots read the cache as they
    // render; registering is idempotent.
    useMemo(() => {
      registerAdSlots(
        "latest",
        feed.rows.flatMap((item) =>
          item &&
          "_type" in item &&
          item._type === "ad" &&
          "type" in item &&
          item.type === "gAd" &&
          "id" in item &&
          item.id
            ? [item.id]
            : []
        )
      );
    }, [feed.rows]);

    // The first ads load as the page arrives; the rest as the reader nears them.
    const lastVisibleIndexRef = useRef(0);
    useEffect(() => {
      preloadAdsAhead("latest", feed.rows, lastVisibleIndexRef.current);
    }, [feed.rows]);

    // Pull-to-refresh is a deliberate user action, unlike the passive
    // refetches below — it always bypasses the server's composed-feed cache
    // and gets a genuinely fresh ad, not just whatever the last 90s window
    // happened to cache.
    const { isRefetchingByUser, refetchByUser } =
      useRefreshByUser(refetchFresh);

    // Fresh news on return — back from an article, bottom-tab switch, or
    // switching back to this category tab — but only once the 5min staleTime
    // has actually elapsed, so flicking between tabs stays cheap. A forced
    // refetch updates loaded pages in place — no scroll jump, unlike the
    // pull-to-refresh pagination reset below.
    useRefetchOnReturn({
      dataUpdatedAt,
      isActiveTab,
      refetch,
      staleTime: NEWS_FEED_STALE_TIME_MS,
    });

    // #region Callbacks
    const resetInfiniteQueryPagination = useCallback(() => {
      const qKey = homeFeedInfiniteKey();

      queryClient.setQueryData(qKey, (oldData) => {
        if (!oldData) {
          return;
        }

        return {
          pages: oldData.pages.slice(0, 1),
          pageParams: oldData.pageParams.slice(0, 1),
        };
      });
    }, []);

    const keyExtractor = useCallback(
      (item: FeedItem, index: number) =>
        // Never fall back to a shared constant key; with recycleItems, duplicate
        // keys make recycled cells bleed state between items.
        item?.id ?? `${item && "_type" in item ? item._type : "item"}-${index}`,
      []
    );

    const handleRefresh = useCallback(() => {
      resetInfiniteQueryPagination();
      refetchByUser();
      markTabAdsStale("latest");
      lastVisibleIndexRef.current = 0;
    }, [resetInfiniteQueryPagination, refetchByUser]);

    const onEndReached = useCallback(() => {
      if (hasNextPage && !isFetching) {
        fetchNextPage();
      }
    }, [hasNextPage, isFetching, fetchNextPage]);

    /**
     * Rough heights per row type, in px.
     *
     * The feed mixes article rows, full-width ad carousels, Google banners and
     * reward cards, whose heights differ by several multiples. Without an
     * estimate LegendList guesses one size for all of them, which is what
     * produces the scroll-position jumps and blank frames during a fast scroll.
     * These do not need to be exact — they need to be in the right range.
     */
    const getItemType = useCallback(
      (item: FeedItem) => {
        if (item && "id" in item && item.id && feed.bigIds.has(item.id)) {
          return "bigStory";
        }
        return rowType(item);
      },
      [feed.bigIds]
    );

    const getEstimatedItemSize = useCallback(
      (_index: number, item: FeedItem) =>
        ROW_HEIGHTS[getItemType(item) ?? ""] ?? STORY_HEIGHT,
      [getItemType]
    );

    const renderItem = useCallback(
      ({
        item,
        index,
        extraData,
      }: LegendListRenderItemProps<FeedItem> & {
        extraData?: HomeFeed;
      }) => {
        if (!item) {
          return null;
        }

        // These run to the edges of the screen; the rest keep the margin.
        if ("_type" in item && item._type === "events") {
          return <EventsSection events={item.data} />;
        }
        if ("_type" in item && item._type === "books") {
          return <BooksSection books={item.data} />;
        }
        if ("_type" in item && item._type === "publisherNews") {
          return (
            <PublisherNewsSection
              stories={publisherStoriesRemaining(
                item.data,
                usesPublisherTrendingFallback
              )}
            />
          );
        }

        const { bigIds, lineIds } = extraData ?? EMPTY_FEED;
        const line =
          item.id && lineIds.has(item.id) ? (
            <View className="mx-4 h-px bg-border" />
          ) : null;

        if ("type" in item && item.type === "article") {
          return (
            <>
              <View className="px-4 py-3.5">
                {bigIds.has(item.id) ? (
                  <BigStory news={item as News} />
                ) : (
                  <NewsItem latest news={item as News} />
                )}
              </View>
              {line}
            </>
          );
        }
        if ("_type" in item && item._type === "relatedNews") {
          return (
            <View className="py-3.5">
              <RelatedNews news={"data" in item ? item.data : undefined} />
              {line}
            </View>
          );
        }
        if ("type" in item && item.type === "adCarousel") {
          return (
            <>
              <View className="py-3.5">
                <AdCarousel
                  item={"payload" in item ? item.payload : undefined}
                  listRef={getMediaRefCallback(index)}
                />
              </View>
              {line}
            </>
          );
        }
        if ("_type" in item && item._type === "ad") {
          return (
            <AdRow line={line}>
              {"type" in item && item.type === "gAd" ? (
                <NewsItemGoogleAds index={index} item={item} tab="latest" />
              ) : (
                <NewsItemAd index={index} item={item} />
              )}
            </AdRow>
          );
        }
        return null;
      },
      [getMediaRefCallback, usesPublisherTrendingFallback]
    );

    const FooterItem = useCallback(
      () =>
        hasNextPage && isFetching ? (
          <View className="flex items-center justify-center py-4">
            <Spinner size="lg" />
          </View>
        ) : null,
      [hasNextPage, isFetching]
    );

    const onViewableItemsChanged = useRef(({ changed }) => {
      // Ads are requested a bounded distance ahead of what is on screen.
      for (const item of changed) {
        if (item.isViewable && item.index > lastVisibleIndexRef.current) {
          lastVisibleIndexRef.current = item.index;
        }
      }
      preloadAdsAhead(
        "latest",
        feedRowsRef.current,
        lastVisibleIndexRef.current
      );
      for (const item of changed) {
        if (item.item.type === "adCarousel") {
          const cell = mediaRefs?.current[item.index];
          if (!item.isViewable && cell) {
            cell?.pause();
          }
        }
      }
    });

    // Paired with IMPRESSION_VIEWABILITY_CONFIG, so `isViewable` here already
    // means 50%-for-a-second rather than merely on screen.
    const onImpressionItemsChanged = useRef(
      ({ changed }: { changed: ImpressionToken[] }) => {
        for (const item of changed) {
          if (!(item.isViewable && item.item)) {
            continue;
          }

          if (
            "type" in item.item &&
            (item.item.type === "article" || item.item.type === "video") &&
            item.item.id
          ) {
            trackImpressionRef.current(
              { id: item.item.id, slug: item.item.slug },
              item.index,
              "HomeFeed"
            );
          } else if (item.item._type === "relatedNews") {
            // Counted here, off the row's own visibility, rather than from the
            // horizontal list inside it. See relatedArticlesSeenOnArrival.
            for (const card of relatedArticlesSeenOnArrival(
              item.item.data,
              Dimensions.get("window").width
            )) {
              trackImpressionRef.current(
                { id: card.id, slug: card.slug },
                card.position,
                "HomeRelated"
              );
            }
          } else if (item.item._type === "books") {
            const books = booksSeenOnArrival(
              item.item.data,
              Dimensions.get("window").width
            );
            for (const [position, book] of books.entries()) {
              trackBookSeen(book.id, BOOKS_PLACEMENT, position);
            }
          }
        }
      }
    );

    const partnerImpressionPairs = usePartnerImpressionViewability();

    const viewabilityConfigCallbackPairs = useRef(
      buildLatestViewabilityPairs(
        onViewableItemsChanged.current,
        onImpressionItemsChanged.current,
        partnerImpressionPairs
      )
    );
    // #endregion
    useScrollToTop(ref);

    // A ref, not state: updated on every scroll frame without re-rendering.
    const trendingVisibility = useRef<TrendingVisibility>(
      createTrendingVisibility()
    );
    const onScroll = useCallback(
      (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        const { contentOffset, layoutMeasurement } = event.nativeEvent;
        const section = trendingVisibility.current;
        section.visible =
          contentOffset.y < section.bottom &&
          contentOffset.y + layoutMeasurement.height > section.top;
      },
      []
    );

    // Emits nav_tti for /Tab/Home/NewsHome once the feed has rendered.
    useMarkInteractive(!isPending);

    // A paused request (offline) never resolves, so it does not earn a
    // skeleton. The list says why it is empty, and can be pulled to refresh.
    if (isPending && fetchStatus === "fetching") {
      return <HomeListSkeleton />;
    }

    return (
      <LegendList
        contentContainerStyle={{
          paddingBottom: tabBarHeight + 20,
          paddingTop: 15,
        }}
        data={feed.rows}
        extraData={feed}
        getEstimatedItemSize={getEstimatedItemSize}
        getItemType={getItemType}
        keyExtractor={keyExtractor}
        ListEmptyComponent={<FeedMessage isError={isError} onRetry={refetch} />}
        ListFooterComponent={FooterItem}
        ListHeaderComponent={
          // With nothing loaded, the headings would stand over empty space.
          news ? (
            <MemoizedListHeader
              news={cmsTrending}
              publisherStories={publisherStories}
              /**
               * Always empty: Special Coverage is video news, and video is
               * switched off server-side — the News collection offers only
               * "article" and its beforeValidate hook refuses anything else, so
               * the `useAllNews({ type: "video" })` that used to feed this could
               * only ever return zero rows. It was an infinite query firing on
               * every mount of the home feed for a section that renders `null`
               * when empty. Switch video back on in the News collection and
               * restore that hook to bring the section back.
               */
              specialCoverage={NO_STORIES}
              trendingVisibility={trendingVisibility}
            />
          ) : null
        }
        onEndReached={onEndReached}
        onEndReachedThreshold={0.5}
        onRefresh={handleRefresh}
        onScroll={onScroll}
        recycleItems
        ref={ref}
        refreshing={isRefetchingByUser}
        renderItem={renderItem}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        viewabilityConfigCallbackPairs={viewabilityConfigCallbackPairs.current}
      />
    );
  }
);

export default Latest;

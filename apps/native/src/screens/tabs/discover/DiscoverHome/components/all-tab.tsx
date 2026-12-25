import {
  LegendList,
  type LegendListRef,
  type LegendListRenderItemProps,
} from "@legendapp/list/react-native";
import type { PartnerContent } from "@news-spend-media/payload/types";
import { useIsFocused, useNavigation } from "@react-navigation/native";
import { type QueryObserverResult, useQueries } from "@tanstack/react-query";
import { Card } from "heroui-native/card";
import { PressableFeedback } from "heroui-native/pressable-feedback";
import { Skeleton } from "heroui-native/skeleton";
import { cn } from "heroui-native/utils";
import { useCallback, useMemo, useRef } from "react";
import {
  ActivityIndicator,
  Platform,
  RefreshControl,
  type ScrollViewProps,
  View,
} from "react-native";
import { TabLegendList } from "react-native-collapsible-tab/legend-list";
import { ScrollView } from "react-native-gesture-handler";
import { useSnapshot } from "valtio";
import { Button } from "#/components/heroui/button";
import { Image } from "#/components/heroui/image";
import { Text } from "#/components/heroui/text";
import { GAMES, type Game } from "#/features/games/catalog";
import { openGame } from "#/features/games/openGame";
import { useEvents } from "#/hooks/discover/useEvents";
import { usePartnerClick } from "#/hooks/usePartnerClick";
import { trackDiscover } from "#/lib/discoverAnalyticsClient";
import { orpc, type RouterInputs } from "#/lib/orpc";
import { navigationRef } from "#/navigation/navigationUtils";
import { authState } from "#/state/auth";
import { useEventsEnabled } from "#/state/feature-flags";
import { useTabBarHeight } from "#/state/route-state";
import { getImageData } from "#/utils/getImageData";
import { EventRow, type EventRowEvent } from "../../Events/EventRow";
import { AppItem } from "./app-item";
import { GameItem } from "./game-item";
import {
  PullToRefreshIndicator,
  triggerRefreshHaptic,
} from "./pull-to-refresh-indicator";
import { StickySectionHeading } from "./sticky-section-heading";
import { useTabBarHeight as useTopTabsHeight } from "./tab-bar-height-context";

// ─── Types ──────────────────────────────────────────────────────────────────

type GameItemData = Pick<Game, "id" | "title" | "description" | "image">;

type SurveyItem = {
  href?: string;
  payout?: number;
  loi?: number;
  title?: string;
  [key: string]: unknown;
};

type SectionItem =
  | { type: "header"; title: string; onPress?: () => void }
  | { type: "section-loading" }
  | { type: "section-error"; onRetry: () => void }
  | { type: "empty"; message: string }
  | { type: "event"; data: EventRowEvent; onPress: () => void }
  | { type: "app"; data: PartnerContent; onPress: () => void; loading: boolean }
  | { type: "game"; data: GameItemData; onPress: () => void }
  | {
      type: "book";
      data: PartnerContent[];
      onPress: (item: PartnerContent) => void;
      loading: (id: string) => boolean;
    }
  | { type: "survey"; data: SurveyItem[] };

// ─── Query definitions ───────────────────────────────────────────────────────

/**
 * The key carries the signed-in user: these lists hide the offers this person
 * has completed and mark the ones they started, so the cached answer belongs to
 * them. Without it, signing in as someone else would show the previous
 * account's list until it refetched. The id is not sent to the server; it only
 * separates cache entries.
 */
type FilteredInput = RouterInputs["partnerContent"]["filtered"];

const appsInput: FilteredInput = {
  limit: 5,
  type: ["app"],
  placement: ["points-mall-apps"],
};

const booksInput: FilteredInput = {
  limit: 5,
  type: ["book"],
  placement: ["points-mall-books"],
};

const appsQuery = (userId: string | null) =>
  orpc.partnerContent.filtered.queryOptions({
    input: appsInput,
    queryKey: [
      ...orpc.partnerContent.filtered.queryKey({ input: appsInput }),
      { userId },
    ],
  });

const booksQuery = (userId: string | null) =>
  orpc.partnerContent.filtered.queryOptions({
    input: booksInput,
    queryKey: [
      ...orpc.partnerContent.filtered.queryKey({ input: booksInput }),
      { userId },
    ],
  });

export const ALL_OFFERS_DONE_MESSAGE =
  "You've completed all available offers. Check back later for new ones.";

const surveysSelect = (data: unknown) =>
  Array.isArray(data)
    ? [...data].sort(
        (a: any, b: any) => Number(b.payout ?? 0) - Number(a.payout ?? 0)
      )
    : data;

// ─── Combine helper ──────────────────────────────────────────────────────────

const combineAllTabResults = (results: QueryObserverResult[]) => ({
  appsData:
    (results[0].data as { docs: PartnerContent[] } | undefined)?.docs ?? [],
  appsPending: results[0].isPending,
  appsError: results[0].error,

  booksData:
    (results[1].data as { docs: PartnerContent[] } | undefined)?.docs ?? [],
  booksPending: results[1].isPending,
  booksError: results[1].error,

  surveysData: (results[2].data as SurveyItem[]) ?? [],
  surveysPending: results[2].isPending,
  surveysError: results[2].error,

  isRefetching: results.some((r) => r.isRefetching),
  refetchAll: () => results.forEach((r) => r.refetch()),
});

// ─── Section builder ─────────────────────────────────────────────────────────

type SectionState = { pending: boolean; error: unknown; dataLength: number };

function buildSection(
  items: SectionItem[],
  title: string,
  state: SectionState,
  onRetry: () => void,
  renderData: () => SectionItem | SectionItem[],
  hideWhenEmpty = false
): void {
  // An offers section with nothing left is dropped rather than shown as a
  // header over "No apps available"; loading and errors still show, since
  // neither says the section is empty.
  if (
    hideWhenEmpty &&
    !state.pending &&
    !state.error &&
    state.dataLength === 0
  ) {
    return;
  }

  items.push({ type: "header", title });

  if (state.pending && state.dataLength === 0) {
    items.push({ type: "section-loading" });
    return;
  }

  if (state.error) {
    items.push({ type: "section-error", onRetry });
    return;
  }

  if (state.dataLength === 0) {
    items.push({
      type: "empty",
      message: `No ${title.toLowerCase()} available`,
    });
    return;
  }

  const rendered = renderData();
  if (Array.isArray(rendered)) {
    items.push(...rendered);
  } else {
    items.push(rendered);
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** The few games shown on the All tab; the Games tab lists every one. */
const ALL_TAB_GAMES = GAMES.slice(0, 6);

const LIST_PADDING_TOP = 12;

const headerKey = (title: string) => `header-${title}`;

const CustomScrollView = (props: ScrollViewProps) => <ScrollView {...props} />;

const handleStartSurvey = (surveyUrl?: string) => {
  const { user } = authState;
  if (!user || user.isAnonymous || surveyUrl === "login-required") {
    navigationRef.navigate("SignIn", { redirect: "SurveyTab" });
    return;
  }
  if (surveyUrl) {
    trackDiscover({ event: "open", itemType: "survey", section: "all" });
    navigationRef.navigate("InAppBrowser" as any, { url: surveyUrl });
  }
};

// ─── Section Components ──────────────────────────────────────────────────────

function SectionHeader({
  title,
  onPress,
}: {
  title: string;
  onPress?: () => void;
}) {
  return (
    <View className="flex-row items-center justify-between bg-white px-3 py-2">
      <Text className="font-bold text-lg">{title}</Text>
      {onPress ? (
        <PressableFeedback hitSlop={8} onPress={onPress}>
          <Text className="font-medium text-p-500 text-sm">See all</Text>
        </PressableFeedback>
      ) : null}
    </View>
  );
}

function LoadingSkeleton() {
  return (
    <Skeleton>
      <View className="flex-row items-center gap-3 px-3 py-3">
        <View className="h-20 w-20 rounded-lg bg-gray-200" />
        <View className="flex-1 gap-2">
          <View className="h-4 w-3/4 rounded bg-gray-200" />
          <View className="h-3 w-1/2 rounded bg-gray-200" />
          <View className="h-5 w-16 self-end rounded-full bg-gray-200" />
        </View>
      </View>
    </Skeleton>
  );
}

function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <View className="items-center gap-2 px-3 py-4">
      <Text className="text-gray-50 text-sm">Failed to load</Text>
      <Button onPress={onRetry} size="sm" variant="ghost">
        <Button.Label>Retry</Button.Label>
      </Button>
    </View>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <View className="px-3 py-4">
      <Text className="text-gray-50 text-sm">{message}</Text>
    </View>
  );
}

// ─── BookItem ────────────────────────────────────────────────────────────────

const BookItem = ({
  item,
  onPress,
  loading,
}: {
  item: PartnerContent;
  onPress: () => void;
  loading?: boolean;
}) => {
  const { url } = getImageData(item.media);

  return (
    <PressableFeedback onPress={onPress}>
      <PressableFeedback.Scale>
        <View
          className={cn(
            "mr-4 mb-2 w-32.5 overflow-hidden",
            loading && "opacity-70"
          )}
        >
          <Image
            className="rounded-lg"
            contentFit="cover"
            placeholder={{
              blurhash: item.media?.blurhash,
            }}
            source={{ uri: url || "" }}
            style={{ aspectRatio: 0.7, width: "100%" }}
          />
          <View className="mt-2 flex-row items-center gap-2">
            <Text
              className="flex-1 font-semibold text-gray-50 text-sm italic"
              numberOfLines={2}
            >
              {item.condition}
            </Text>
            {loading ? <ActivityIndicator color="#666" size="small" /> : null}
          </View>
        </View>
      </PressableFeedback.Scale>
      <PressableFeedback.Ripple />
    </PressableFeedback>
  );
};

// ─── BooksSection ─────────────────────────────────────────────────────────────

const BooksSection = ({
  data,
  onPress,
  loading,
}: {
  data: PartnerContent[];
  onPress: (item: PartnerContent) => void;
  loading: (id: string) => boolean;
}) => (
  <View className="h-62.5 px-3">
    <LegendList
      data={data}
      estimatedItemSize={200}
      horizontal
      recycleItems={false}
      renderItem={({ item }) => (
        <BookItem
          item={item}
          loading={loading(item.id)}
          onPress={() => onPress(item)}
        />
      )}
      renderScrollComponent={CustomScrollView}
      showsHorizontalScrollIndicator={false}
    />
  </View>
);

// ─── SurveysSection ───────────────────────────────────────────────────────────

const SurveysSection = ({ data }: { data: SurveyItem[] }) => (
  <View className="flex-row flex-wrap justify-between gap-2 px-3">
    {data.map((item, index) => (
      <Card className="w-[48%] gap-4 rounded-lg p-3" key={`survey-${index}`}>
        <View className="gap-1">
          <Text className="font-bold text-xl">
            {Math.floor(item.payout ?? 0)} Points
          </Text>
          <Text className="text-xs">{item.loi ?? "?"} min</Text>
        </View>
        <Button onPress={() => handleStartSurvey(item.href)} size="sm">
          <Button.Label>Start Survey</Button.Label>
        </Button>
      </Card>
    ))}
  </View>
);

// ─── renderSectionContent ─────────────────────────────────────────────────────

function renderSectionContent(item: SectionItem) {
  switch (item.type) {
    case "event":
      return <EventRow compact event={item.data} onPress={item.onPress} />;
    case "app":
      return (
        <AppItem
          item={item.data}
          loading={item.loading}
          onPress={() => item.onPress()}
        />
      );
    case "game":
      return <GameItem item={item.data} onPress={() => item.onPress()} />;
    case "book":
      return (
        <BooksSection
          data={item.data}
          loading={(id) => item.loading(id)}
          onPress={(i) => item.onPress(i)}
        />
      );
    case "survey":
      return <SurveysSection data={item.data} />;
    default:
      return null;
  }
}

// ─── Main Component ───────────────────────────────────────────────────────────

export const AllTab = ({ onSeeAllEvents }: { onSeeAllEvents?: () => void }) => {
  const { user } = useSnapshot(authState);
  const userId = user?.id ?? null;
  const isFocused = useIsFocused();
  const navigation = useNavigation("DiscoverHome");
  const { handleClick, isLoading: isPartnerLoading } = usePartnerClick();
  const listRef = useRef<LegendListRef>(null);
  const tabBarHeight = useTabBarHeight();
  const topTabsHeight = useTopTabsHeight();

  const {
    appsData,
    appsPending,
    appsError,
    booksData,
    booksPending,
    booksError,
    surveysData,
    surveysPending,
    surveysError,
    isRefetching,
    refetchAll,
  } = useQueries({
    queries: [
      appsQuery(userId),
      booksQuery(userId),
      {
        ...orpc.survey.cpx.getSurveys.queryOptions({
          refetchInterval: user && isFocused ? 10 * 60 * 1000 : undefined, // every 15 minutes
          meta: { persist: false },
        }),
        select: surveysSelect,
      },
    ],
    combine: combineAllTabResults,
  });

  // Same walk-the-cursor query as the Events tab, so a page of foreign rows
  // cannot leave this section empty.
  const eventsEnabled = useEventsEnabled();
  const eventsQuery = useEvents();
  const eventsData = useMemo(
    () =>
      eventsQuery.data?.pages.flatMap((page) => page.data).slice(0, 3) ?? [],
    [eventsQuery.data]
  );
  const eventsPending = eventsQuery.isPending;
  const eventsError = eventsQuery.isError;

  const refreshAll = useCallback(() => {
    refetchAll();
    // refetch() runs even a disabled query.
    if (eventsEnabled) {
      eventsQuery.refetch();
    }
  }, [refetchAll, eventsEnabled, eventsQuery.refetch]);

  const sections: SectionItem[] = useMemo(() => {
    const items: SectionItem[] = [];

    if (
      eventsEnabled &&
      (eventsPending || eventsError || eventsData.length > 0)
    ) {
      items.push({
        type: "header",
        title: "Events near you",
        onPress: onSeeAllEvents,
      });

      if (eventsPending && eventsData.length === 0) {
        items.push({ type: "section-loading" });
      } else if (eventsError) {
        items.push({ type: "section-error", onRetry: refreshAll });
      } else {
        items.push(
          ...eventsData.map((event) => ({
            type: "event" as const,
            data: event,
            onPress: () => {
              trackDiscover({
                event: "open",
                itemType: "event",
                itemId: event.id,
                section: "all",
              });
              navigation.navigate("EventDetail", { id: event.id });
            },
          }))
        );
      }
    }

    // Surveys count as an offer here, so the message only appears once every
    // one of the three has finished loading, cleanly, with nothing in it.
    const settledEmpty = (s: SectionState) =>
      !(s.pending || s.error) && s.dataLength === 0;
    if (
      settledEmpty({
        pending: appsPending,
        error: appsError,
        dataLength: appsData.length,
      }) &&
      settledEmpty({
        pending: booksPending,
        error: booksError,
        dataLength: booksData.length,
      }) &&
      settledEmpty({
        pending: surveysPending,
        error: surveysError,
        dataLength: surveysData.length,
      })
    ) {
      items.push({ type: "empty", message: ALL_OFFERS_DONE_MESSAGE });
    }

    buildSection(
      items,
      "Apps",
      { pending: appsPending, error: appsError, dataLength: appsData.length },
      refetchAll,
      () =>
        appsData.map((app) => ({
          type: "app" as const,
          data: app,
          onPress: () => {
            trackDiscover({
              event: "open",
              itemType: "app",
              itemId: app.id,
              section: "all",
            });
            handleClick(app, "points-mall-apps");
          },
          loading: isPartnerLoading(app.id),
        })),
      true
    );

    buildSection(
      items,
      "Games",
      { pending: false, error: null, dataLength: ALL_TAB_GAMES.length },
      refetchAll,
      () =>
        ALL_TAB_GAMES.map((game) => ({
          type: "game" as const,
          data: game,
          onPress: () => openGame(game.namespace, "all"),
        }))
    );

    buildSection(
      items,
      "Books",
      {
        pending: booksPending,
        error: booksError,
        dataLength: booksData.length,
      },
      refetchAll,
      () => ({
        type: "book" as const,
        data: booksData,
        onPress: (book: PartnerContent) => {
          trackDiscover({
            event: "open",
            itemType: "book",
            itemId: book.id,
            section: "all",
          });
          handleClick(book, "points-mall-books");
        },
        loading: isPartnerLoading,
      }),
      true
    );

    buildSection(
      items,
      "Surveys",
      {
        pending: surveysPending,
        error: surveysError,
        dataLength: surveysData.length,
      },
      refetchAll,
      () => ({ type: "survey" as const, data: surveysData })
    );

    return items;
  }, [
    appsData,
    appsPending,
    appsError,
    booksData,
    booksPending,
    booksError,
    surveysData,
    surveysPending,
    surveysError,
    eventsEnabled,
    eventsData,
    eventsPending,
    eventsError,
    handleClick,
    isPartnerLoading,
    navigation,
    onSeeAllEvents,
    refetchAll,
    refreshAll,
  ]);

  const stickyHeaderIndices = useMemo(
    () =>
      sections
        .map((item, index) => (item.type === "header" ? index : null))
        .filter((i): i is number => i !== null),
    [sections]
  );

  const renderItem = useCallback(
    ({ item }: LegendListRenderItemProps<SectionItem>) => {
      switch (item.type) {
        case "header":
          return (
            <StickySectionHeading
              itemKey={headerKey(item.title)}
              listPaddingTop={LIST_PADDING_TOP}
              listRef={listRef}
            >
              <SectionHeader onPress={item.onPress} title={item.title} />
            </StickySectionHeading>
          );
        case "section-loading":
          return <LoadingSkeleton />;
        case "section-error":
          return <ErrorState onRetry={item.onRetry} />;
        case "empty":
          return <EmptyState message={item.message} />;
        default:
          return renderSectionContent(item);
      }
    },
    []
  );

  const keyExtractor = useCallback((item: SectionItem, index: number) => {
    switch (item.type) {
      case "header":
        return headerKey(item.title);
      case "app":
      case "game":
      case "event":
        return `${item.type}-${item.data.id}`;
      case "book":
      case "survey":
        return item.type;
      case "section-loading":
        return `loading-${index}`;
      case "section-error":
        return `error-${index}`;
      default:
        return `empty-${index}`;
    }
  }, []);

  // Headings pin below the tabs, not behind them.
  const stickyHeaderConfig = useMemo(
    () => ({ offset: topTabsHeight }),
    [topTabsHeight]
  );

  const refreshing = isRefetching || eventsQuery.isRefetching;

  const refreshControl = useMemo(
    () =>
      Platform.OS === "android" ? (
        <RefreshControl
          onRefresh={refreshAll}
          progressViewOffset={0}
          refreshing={refreshing}
        />
      ) : undefined,
    [refreshing, refreshAll]
  );

  return (
    <View className="flex-1">
      <TabLegendList
        contentContainerStyle={{
          paddingTop: LIST_PADDING_TOP,
          paddingBottom: 12 + tabBarHeight,
        }}
        data={sections}
        keyExtractor={keyExtractor}
        onScrollEndDrag={(e) => {
          if (Platform.OS === "ios") {
            const pull = -e.nativeEvent.contentOffset.y;
            if (pull >= 80) {
              triggerRefreshHaptic();
              refreshAll();
            }
          }
        }}
        recycleItems={false}
        ref={listRef}
        refreshControl={Platform.OS === "android" ? refreshControl : undefined}
        renderItem={renderItem}
        stickyHeaderConfig={stickyHeaderConfig}
        stickyHeaderIndices={stickyHeaderIndices}
      />
      <PullToRefreshIndicator refreshing={refreshing} />
    </View>
  );
};

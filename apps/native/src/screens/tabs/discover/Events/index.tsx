import type { LegendListRenderItemProps } from "@legendapp/list/react-native";
import { useNavigation } from "@react-navigation/native";
import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Platform, Pressable, View } from "react-native";
import { TabLegendList } from "react-native-collapsible-tab/legend-list";
import { Button } from "#/components/heroui/button";
import { Icon } from "#/components/heroui/icon";
import { Text } from "#/components/heroui/text";
import { useEvents } from "#/hooks/discover/useEvents";
import { useRefreshByUser } from "#/hooks/useRefreshByUser";
import { trackDiscover } from "#/lib/discoverAnalyticsClient";
import { TicketIcon } from "#/lib/icons";
import { useTabBarHeight } from "#/state/route-state";
import {
  PullToRefreshIndicator,
  triggerRefreshHaptic,
} from "../DiscoverHome/components/pull-to-refresh-indicator";
import { EventFilters } from "./EventFilters";
import { EventRow, type EventRowEvent } from "./EventRow";
import {
  dropMissingChoices,
  type EventFilterState,
  filterChoices,
  filterEvents,
  NO_FILTERS,
} from "./eventMatching";

type HeaderProps = {
  choices: ReturnType<typeof filterChoices>;
  filters: EventFilterState;
  onChange: (state: EventFilterState) => void;
  showFilters: boolean;
};

/** My tickets sits here, not in the Points Mall header, so it reads as events only. */
function Header({ choices, filters, onChange, showFilters }: HeaderProps) {
  const navigation = useNavigation("DiscoverHome");
  return (
    <View>
      {showFilters ? (
        <EventFilters choices={choices} onChange={onChange} state={filters} />
      ) : null}
      <View className="flex-row items-center justify-between py-1 pr-2 pl-4">
        <Text
          accessibilityRole="header"
          className="shrink font-semibold text-lg"
        >
          Upcoming events
        </Text>
        <Pressable
          accessibilityLabel="My tickets"
          accessibilityRole="button"
          className="min-h-11 flex-row items-center gap-1.5 px-2"
          onPress={() => navigation.navigate("MyTickets")}
        >
          <Icon name={TicketIcon} size={22} />
          <Text className="font-semibold text-base">My tickets</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function EventsScreen() {
  const navigation = useNavigation("DiscoverHome");
  const tabBarHeight = useTabBarHeight();
  const [filterState, setFilterState] = useState<EventFilterState>(NO_FILTERS);
  const {
    data,
    isPending,
    isError,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
    refetch,
  } = useEvents();
  const { isRefetchingByUser, refetchByUser } = useRefreshByUser(refetch);

  const events = useMemo(
    () => data?.pages.flatMap((page) => page.data) ?? [],
    [data]
  );

  const { choices, filters, visibleEvents } = useMemo(() => {
    const now = Date.now();
    const choices = filterChoices(events, now);
    const filters = dropMissingChoices(filterState, choices);
    return {
      choices,
      filters,
      visibleEvents: filterEvents(events, filters, now),
    };
  }, [events, filterState]);

  const openEvent = useCallback(
    (item: EventRowEvent) => {
      trackDiscover({
        event: "open",
        itemType: "event",
        itemId: item.id,
        section: "events",
      });
      navigation.navigate("EventDetail", { id: item.id });
    },
    [navigation]
  );

  const renderItem = useCallback(
    ({ item }: LegendListRenderItemProps<EventRowEvent>) => (
      <EventRow event={item} onPress={() => openEvent(item)} />
    ),
    [openEvent]
  );

  const keyExtractor = useCallback((item: EventRowEvent) => item.id, []);

  const emptyList = useCallback(() => {
    // A failed refresh keeps the events already loaded.
    if (isError && events.length === 0) {
      return (
        <View className="flex-1 items-center justify-center gap-2 py-16">
          <Text className="text-base">We couldn't load events</Text>
          <Text className="text-center text-muted text-sm">
            Check your connection and try again.
          </Text>
          <Button className="mt-2" onPress={() => refetch()}>
            <Button.Label>Retry</Button.Label>
          </Button>
        </View>
      );
    }

    if (events.length === 0) {
      return (
        <View className="flex-1 items-center justify-center gap-2 py-16">
          <Text className="text-base">No events near you</Text>
        </View>
      );
    }

    return (
      <View className="flex-1 items-center justify-center gap-2 py-16">
        <Text className="text-base">No events match</Text>
        <Button className="mt-2" onPress={() => setFilterState(NO_FILTERS)}>
          <Button.Label>Clear filters</Button.Label>
        </Button>
      </View>
    );
  }, [isError, refetch, events.length]);

  const footer = useCallback(
    () => (
      <View className="items-center py-4">
        {isFetchingNextPage ? <ActivityIndicator /> : null}
      </View>
    ),
    [isFetchingNextPage]
  );

  const onEndReached = useCallback(() => {
    if (!isFetchingNextPage && hasNextPage) {
      fetchNextPage();
    }
  }, [isFetchingNextPage, hasNextPage, fetchNextPage]);

  if (isPending) {
    return <ActivityIndicator />;
  }

  return (
    <View className="flex-1 bg-background">
      <TabLegendList
        contentContainerStyle={{ paddingBottom: tabBarHeight }}
        data={visibleEvents}
        estimatedItemSize={282}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        keyExtractor={keyExtractor}
        ListEmptyComponent={emptyList}
        ListFooterComponent={footer}
        ListHeaderComponent={
          <Header
            choices={choices}
            filters={filters}
            onChange={setFilterState}
            showFilters={events.length > 0}
          />
        }
        onEndReached={onEndReached}
        onEndReachedThreshold={0.5}
        onScrollEndDrag={(e) => {
          if (Platform.OS === "ios") {
            const pull = -e.nativeEvent.contentOffset.y;
            if (pull >= 80) {
              triggerRefreshHaptic();
              refetchByUser();
            }
          }
        }}
        recycleItems={false}
        renderItem={renderItem}
        {...(Platform.OS === "android"
          ? {
              onRefresh: refetchByUser,
              progressViewOffset: 0,
              refreshing: isRefetchingByUser,
            }
          : {})}
      />
      <PullToRefreshIndicator refreshing={isRefetchingByUser} />
    </View>
  );
}

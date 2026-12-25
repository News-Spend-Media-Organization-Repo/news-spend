import { useIsFocused, useNavigation } from "@react-navigation/native";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  View,
} from "react-native";
import { useSnapshot } from "valtio";
import { ScreenHeader } from "#/components";
import { Button } from "#/components/heroui/button";
import { Screen } from "#/components/heroui/screen";
import { Text } from "#/components/heroui/text";
import {
  flattenTicketOrders,
  type OrdersWhen,
  type TicketOrder,
  useTicketOrders,
} from "#/hooks/discover/useTicketOrders";
import { useRefreshByUser } from "#/hooks/useRefreshByUser";
import { authState } from "#/state/auth";
import { useTabBarHeight } from "#/state/route-state";
import { formatEventDate } from "./eventDate";
import { orderView } from "./orderView";
import { ticketsLabel } from "./selection";
import { TicketCard } from "./TicketCard";

function OrderRow({
  order,
  onPress,
}: {
  order: TicketOrder;
  onPress: () => void;
}) {
  const view = orderView(order);
  const title = order.eventName ?? "Ticket";
  const date = order.sessionAt
    ? formatEventDate(order.sessionAt, order.timezone, "card")
    : null;
  const day = order.sessionAt
    ? formatEventDate(order.sessionAt, order.timezone, "day")
    : null;
  const tickets = order.items.length > 0 ? ticketsLabel(order.items) : null;
  const status = view.muted ? view.title : null;
  const label = [title, date, tickets, status].filter(Boolean).join(", ");

  return (
    // One accessible row: the facts inside are read once, not card by card.
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={{ minHeight: 44 }}
    >
      <View
        accessibilityElementsHidden
        accessible={false}
        importantForAccessibility="no-hide-descendants"
      >
        <TicketCard
          date={date}
          day={day}
          imageUrl={order.imageUrl}
          {...(view.muted
            ? { muted: true, status: view.title }
            : { muted: false })}
          tickets={tickets}
          title={title}
          venue={order.venue}
        />
      </View>
    </Pressable>
  );
}

function EmptyUpcoming({ onFindEvent }: { onFindEvent: () => void }) {
  return (
    <View className="flex-1 items-center justify-center gap-2 px-6">
      <Text className="font-semibold text-lg">Your next ticket goes here</Text>
      <Text className="text-center text-muted text-sm">
        Book an event and your ticket will be ready to open from this screen.
      </Text>
      <Button className="mt-2" onPress={onFindEvent}>
        <Button.Label>Find an event</Button.Label>
      </Button>
    </View>
  );
}

function EmptyPast() {
  return (
    <View className="flex-1 items-center justify-center px-6">
      <Text className="text-center text-muted text-sm">
        Past tickets will show here.
      </Text>
    </View>
  );
}

const TABS: { when: OrdersWhen; label: string }[] = [
  { when: "upcoming", label: "Upcoming" },
  { when: "past", label: "Past" },
];

export function MyTicketsScreen() {
  const navigation = useNavigation("MyTickets");
  // Sign-in and orders live in the root stack; this screen's own navigator has
  // neither.
  const rootNavigation = useNavigation();
  const isFocused = useIsFocused();
  const tabBarHeight = useTabBarHeight();
  const { user } = useSnapshot(authState);
  const signedIn = Boolean(user && !user.isAnonymous);
  const [when, setWhen] = useState<OrdersWhen>("upcoming");
  const {
    data,
    isPending,
    isError,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useTicketOrders(when);
  const { isRefetchingByUser, refetchByUser } = useRefreshByUser(refetch);
  const orders = useMemo(() => flattenTicketOrders(data?.pages), [data?.pages]);

  const wasFocused = useRef(isFocused);
  useEffect(() => {
    if (isFocused && !wasFocused.current && signedIn) {
      refetch();
    }
    wasFocused.current = isFocused;
  }, [isFocused, signedIn, refetch]);

  let content: React.ReactNode;
  if (!signedIn) {
    content = (
      <View className="flex-1 items-center justify-center gap-2 px-6">
        <Text className="font-semibold text-lg">
          Sign in to see your tickets
        </Text>
        <Text className="text-center text-muted text-sm">
          Your tickets are tied to your account.
        </Text>
        <Button
          className="mt-2"
          onPress={() => rootNavigation.navigate("SignIn", { redirect: true })}
        >
          <Button.Label>Sign in</Button.Label>
        </Button>
      </View>
    );
  } else if (isPending) {
    content = (
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator />
      </View>
    );
  } else if (isError && orders.length === 0) {
    content = (
      <View className="flex-1 items-center justify-center gap-2 px-6">
        <Text className="font-semibold text-lg">
          We couldn't load your tickets
        </Text>
        <Text className="text-center text-muted text-sm">
          Check your connection and try again.
        </Text>
        <Button className="mt-2" onPress={() => refetch()}>
          <Button.Label>Retry</Button.Label>
        </Button>
      </View>
    );
  } else {
    content = (
      <FlatList
        contentContainerClassName="gap-4 px-4 pt-2"
        contentContainerStyle={{
          flexGrow: 1,
          paddingBottom: tabBarHeight + 24,
        }}
        data={orders}
        keyExtractor={(order) => order.reference}
        ListEmptyComponent={
          when === "upcoming" ? (
            <EmptyUpcoming
              onFindEvent={() => navigation.navigate("DiscoverHome")}
            />
          ) : (
            <EmptyPast />
          )
        }
        ListFooterComponent={
          isFetchingNextPage ? (
            <ActivityIndicator style={{ marginVertical: 16 }} />
          ) : undefined
        }
        ListHeaderComponent={
          isError && orders.length > 0 ? (
            <Text className="text-center text-muted text-sm">
              We couldn't refresh your tickets. Showing saved ones.
            </Text>
          ) : undefined
        }
        onEndReached={() => {
          if (hasNextPage && !isFetchingNextPage) {
            fetchNextPage();
          }
        }}
        onEndReachedThreshold={0.5}
        refreshControl={
          <RefreshControl
            onRefresh={refetchByUser}
            refreshing={isRefetchingByUser}
          />
        }
        renderItem={({ item }) => (
          <OrderRow
            onPress={() =>
              rootNavigation.navigate("Order", { reference: item.reference })
            }
            order={item}
          />
        )}
        style={{ flex: 1 }}
        testID="my-tickets-list"
      />
    );
  }

  return (
    <Screen statusBarStyle="light">
      <ScreenHeader title="My tickets" />
      {signedIn ? (
        <View className="flex-row gap-2 px-4 py-3">
          {TABS.map((tab) => {
            const selected = when === tab.when;
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected }}
                className={`min-h-11 flex-1 items-center justify-center rounded-lg border ${
                  selected
                    ? "border-p-500 bg-p-500"
                    : "border-border bg-surface"
                }`}
                key={tab.when}
                onPress={() => setWhen(tab.when)}
              >
                <Text
                  className={
                    selected
                      ? "font-semibold text-base text-white"
                      : "text-base text-muted"
                  }
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {content}
    </Screen>
  );
}

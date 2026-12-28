import {
  LegendList,
  type LegendListRenderItemProps,
} from "@legendapp/list/react-native";
import { useFocusEffect, useLinkTo } from "@react-navigation/native";
import { useInfiniteQuery } from "@tanstack/react-query";
import { isSameDay } from "date-fns/isSameDay";
import { cn } from "heroui-native/utils";
import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { useSnapshot } from "valtio";
import { Text } from "#/components/heroui/text";
import { client, orpc } from "#/lib/orpc";
import { notificationDataPath } from "#/navigation/linking";
import { useHeaderAction } from "#/navigation/useHeaderAction";
import { authState } from "#/state/auth";
import { useInboxSeen } from "#/state/inbox-seen";
import { useTabBarHeight } from "#/state/route-state";
import { flattenPages } from "#/utils/flattenPages";
import { type InboxItem, NotificationRow } from "./NotificationRow";

type InboxFilter = "all" | "news" | "replies";

const FILTERS: { label: string; value: InboxFilter }[] = [
  { label: "All", value: "all" },
  { label: "News", value: "news" },
  { label: "Replies", value: "replies" },
];

const PAGE_SIZE = 20;

type Row =
  | { kind: "heading"; id: string; label: string }
  | { kind: "notification"; id: string; item: InboxItem };

function Filters({
  filter,
  onChange,
}: {
  filter: InboxFilter;
  onChange: (filter: InboxFilter) => void;
}) {
  return (
    <View className="flex-row gap-2 bg-background px-4 py-3">
      {FILTERS.map(({ label, value }) => {
        const selected = filter === value;

        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected }}
            className={cn(
              "rounded-full border px-3 py-1.5",
              selected
                ? "border-accent bg-accent"
                : "border-separator bg-surface"
            )}
            key={value}
            onPress={() => onChange(value)}
          >
            <Text
              className={cn(
                "font-medium text-sm",
                selected ? "text-accent-foreground" : "text-muted"
              )}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function NotificationsInbox() {
  const tabBarHeight = useTabBarHeight();
  const userId = useSnapshot(authState).user?.id ?? null;
  const { lastSeenAt, markSeen } = useInboxSeen(userId);
  useHeaderAction({ label: "Mark all read", onPress: markSeen });
  const [filter, setFilter] = useState<InboxFilter>("all");

  const input = useCallback(
    (pageParam: number) => ({ filter, limit: PAGE_SIZE, page: pageParam }),
    [filter]
  );

  const {
    data,
    isPending,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
    refetch,
    isRefetching,
  } = useInfiniteQuery({
    ...orpc.notifications.inbox.list.infiniteOptions({
      input,
      initialPageParam: 1,
      getNextPageParam: (lastPage) => lastPage?.nextPage,
      queryKey: [
        ...orpc.notifications.inbox.list.infiniteKey({
          input,
          initialPageParam: 1,
        }),
        { userId },
      ],
    }),
    enabled: Boolean(userId),
  });

  // Items stay highlighted while the reader is on this screen, then count as
  // seen once they leave.
  useFocusEffect(useCallback(() => () => markSeen(), [markSeen]));

  const isUnread = useCallback(
    (item: InboxItem) =>
      lastSeenAt !== null && new Date(item.createdAt) > new Date(lastSeenAt),
    [lastSeenAt]
  );

  const linkTo = useLinkTo();
  const openItem = useCallback(
    (item: InboxItem) => {
      client.notifications.inbox
        .markOpened({ id: item.id })
        .catch(() => undefined);

      // In-app navigation, not Linking.openURL: handing the URL to the OS can
      // open another installed build that claims the same scheme.
      const path = notificationDataPath(item.data ?? undefined);
      if (path) {
        linkTo(path);
      }
    },
    [linkTo]
  );

  const rows = useMemo<Row[]>(() => {
    const items = flattenPages(data?.pages, (page) => page.docs) as InboxItem[];
    const today: InboxItem[] = [];
    const earlier: InboxItem[] = [];
    const now = new Date();

    for (const item of items) {
      (isSameDay(new Date(item.createdAt), now) ? today : earlier).push(item);
    }

    return [
      ...(today.length
        ? [{ kind: "heading" as const, id: "today", label: "Today" }]
        : []),
      ...today.map((item) => ({
        kind: "notification" as const,
        id: item.id,
        item,
      })),
      ...(earlier.length
        ? [{ kind: "heading" as const, id: "earlier", label: "Earlier" }]
        : []),
      ...earlier.map((item) => ({
        kind: "notification" as const,
        id: item.id,
        item,
      })),
    ];
  }, [data]);

  const renderItem = useCallback(
    ({ item }: LegendListRenderItemProps<Row>) => {
      if (item.kind === "heading") {
        return (
          <Text className="bg-background px-4 pt-4 pb-2 font-bold text-muted text-xs uppercase">
            {item.label}
          </Text>
        );
      }

      return (
        <NotificationRow
          item={item.item}
          onPress={() => openItem(item.item)}
          unread={isUnread(item.item)}
        />
      );
    },
    [isUnread, openItem]
  );

  const emptyList = useCallback(
    () => (
      <View className="flex-1 items-center justify-center px-6 py-16">
        <Text className="text-center text-base text-gray-500">
          No notifications yet
        </Text>
      </View>
    ),
    []
  );

  const footer = useCallback(
    () =>
      isFetchingNextPage ? (
        <View className="items-center py-4">
          <ActivityIndicator />
        </View>
      ) : null,
    [isFetchingNextPage]
  );

  const onEndReached = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) {
      fetchNextPage();
    }
  }, [fetchNextPage, hasNextPage, isFetchingNextPage]);

  return (
    <View className="flex-1 bg-background">
      {userId ? (
        <>
          <Filters filter={filter} onChange={setFilter} />
          {isPending ? (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator />
            </View>
          ) : (
            <LegendList
              contentContainerStyle={{
                flexGrow: 1,
                paddingBottom: tabBarHeight + 24,
              }}
              data={rows}
              keyExtractor={(row) => row.id}
              ListEmptyComponent={emptyList}
              ListFooterComponent={footer}
              onEndReached={onEndReached}
              onEndReachedThreshold={0.5}
              onRefresh={refetch}
              recycleItems
              refreshing={isRefetching}
              renderItem={renderItem}
              style={{ flex: 1 }}
            />
          )}
        </>
      ) : (
        <View className="flex-1 items-center justify-center px-6">
          <Text className="text-center text-base text-muted">
            Sign in to see your notifications
          </Text>
        </View>
      )}
    </View>
  );
}

import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { useSnapshot } from "valtio";
import { BellIcon, MagnifyingGlassIcon } from "#/lib/icons";
import { orpc } from "#/lib/orpc";
import { authState } from "#/state/auth";
import { useInboxSeen } from "#/state/inbox-seen";
import { useHeaderButtons } from "./useHeaderAction";

/** Home's Search and Notifications buttons, with the unread count. */
export function useHomeHeader() {
  const navigation = useNavigation("NewsHome");
  const userId = useSnapshot(authState).user?.id ?? null;
  const { lastSeenAt, ready } = useInboxSeen(userId);
  const badgeEnabled = Boolean(userId) && ready;

  const { data: unreadCount = 0, refetch } = useQuery({
    ...orpc.notifications.inbox.unreadCount.queryOptions({
      input: { since: lastSeenAt },
    }),
    enabled: badgeEnabled,
  });

  useFocusEffect(
    useCallback(() => {
      if (badgeEnabled) {
        refetch();
      }
    }, [refetch, badgeEnabled])
  );

  useHeaderButtons({
    right: [
      {
        label: "Search",
        color: "#111827",
        fill: "#FBBF24",
        icon: { symbol: "magnifyingglass", android: MagnifyingGlassIcon },
        onPress: () => navigation.navigate("Search"),
      },
      {
        label: `Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ""}`,
        color: "#111827",
        fill: "#FBBF24",
        icon: { symbol: "bell", android: BellIcon },
        badge: unreadCount,
        onPress: () => navigation.navigate("NotificationsInbox"),
      },
    ],
  });
}

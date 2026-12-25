import { createNativeStackScreen } from "@react-navigation/native-stack";
import { type ReactNode, Suspense } from "react";
import { View } from "react-native";

import { NavigatorErrorBoundary } from "#/components/ErrorBoundaries/NavigatorErrorBoundary";
import { EventDetailScreen } from "#/screens/tabs/discover/Events/EventDetail";
import { GetTicketsScreen } from "#/screens/tabs/discover/Events/GetTickets";
import { OrderScreen } from "#/screens/tabs/discover/Events/Order";
import { useEventsEnabled } from "#/state/feature-flags";

import { EVENTS_PATHS } from "./events-paths";
import { nativeHeaderOptions } from "./native-header";
import { TAB_PATHS } from "./tab-paths";

/** A crash while buying a ticket stays on that screen, not the whole app. */
const layout = ({ children }: { children: ReactNode }) => (
  <NavigatorErrorBoundary>
    <Suspense fallback={<View style={{ flex: 1 }} />}>{children}</Suspense>
  </NavigatorErrorBoundary>
);

/**
 * The steps of buying a ticket. They sit in the root stack, over the tabs, so
 * the tab bar does not compete with their own pinned button. My tickets is a
 * list people browse, so it stays in the Discover stack.
 *
 * They exist only while events are turned on in the CMS; `linking.tsx` sends
 * their links to Discover while they are off.
 */
export const eventScreens = {
  EventDetail: createNativeStackScreen({
    if: useEventsEnabled,
    screen: EventDetailScreen,
    layout,
    linking: {
      path: `${TAB_PATHS.Discover}/events/:id`,
    },
    options: { ...nativeHeaderOptions, title: "Event" },
  }),
  // No link path: it is only reached from the event or an unfinished order.
  GetTickets: createNativeStackScreen({
    if: useEventsEnabled,
    screen: GetTicketsScreen,
    layout,
    options: { ...nativeHeaderOptions, title: "Get tickets" },
  }),
  Order: createNativeStackScreen({
    if: useEventsEnabled,
    screen: OrderScreen,
    layout,
    linking: {
      path: EVENTS_PATHS.order,
      // The form that resolved while this screen was in the Discover stack.
      alias: [`${TAB_PATHS.Discover}/${EVENTS_PATHS.order}`],
    },
    options: { ...nativeHeaderOptions, title: "Order" },
  }),
};

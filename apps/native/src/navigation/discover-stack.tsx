import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { Suspense } from "react";
import { View } from "react-native";
import { NavigatorErrorBoundary } from "#/components/ErrorBoundaries/NavigatorErrorBoundary";
import Discover from "#/screens/tabs/discover/DiscoverHome";
import { MyTicketsScreen } from "#/screens/tabs/discover/Events/MyTickets";
import { useEventsEnabled } from "#/state/feature-flags";
import { EVENTS_PATHS } from "./events-paths";
import { nativeHeaderOptions, tabRootHeaderOptions } from "./native-header";

export default createNativeStackNavigator({
  layout: ({ children, state, descriptors, navigation }) => (
    <NavigatorErrorBoundary>{children}</NavigatorErrorBoundary>
  ),
  screenLayout: ({ children }) => (
    <Suspense fallback={<View style={{ flex: 1 }} />}>{children}</Suspense>
  ),
  screens: {
    DiscoverHome: {
      screen: Discover,
      linking: {
        path: "discover",
      },
      options: {
        ...tabRootHeaderOptions(),
        title: "Points Mall",
        animation: "slide_from_right",
      },
    },
    // The other event screens open over the tabs: see `event-screens.tsx`.
    // Like them, this exists only while events are turned on in the CMS.
    MyTickets: {
      if: useEventsEnabled,
      screen: MyTicketsScreen,
      linking: {
        path: EVENTS_PATHS.myTickets,
      },
      options: {
        ...nativeHeaderOptions,
        title: "My tickets",
      },
    },
  },
  screenOptions: {
    headerShown: false,
    animation: "slide_from_right",
  },
  initialRouteName: "DiscoverHome",
});

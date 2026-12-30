import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { Suspense } from "react";
import { View } from "react-native";

import { NavigatorErrorBoundary } from "#/components/ErrorBoundaries/NavigatorErrorBoundary";
import NewsHome from "#/screens/tabs/home/NewsHome";
import NotificationsInbox from "#/screens/tabs/home/notifications/NotificationsInbox";
import SearchScreen from "#/screens/tabs/home/search/SearchScreen";
import { homeHeaderOptions, nativeHeaderOptions } from "./native-header";

export default createNativeStackNavigator({
  layout: ({ children }) => (
    <NavigatorErrorBoundary>{children}</NavigatorErrorBoundary>
  ),
  screenLayout: ({ children }) => (
    <Suspense fallback={<View style={{ flex: 1 }} />}>{children}</Suspense>
  ),
  screens: {
    NewsHome: {
      screen: NewsHome,
      linking: {
        path: "news",
      },
      options: {
        ...homeHeaderOptions,
        title: "News Spend Media",
        animation: "slide_from_right",
      },
    },
    Search: {
      screen: SearchScreen,
      linking: {
        path: "search",
      },
      options: {
        // The search field is added by the screen.
        ...nativeHeaderOptions,
        title: "Search",
        animation: "fade",
      },
    },
    NotificationsInbox: {
      screen: NotificationsInbox,
      linking: {
        path: "notifications",
      },
      options: {
        ...nativeHeaderOptions,
        title: "Notifications",
        animation: "slide_from_right",
      },
    },
  },
  screenOptions: {
    headerShown: false,
    animation: "slide_from_right",
  },
  initialRouteName: "NewsHome",
});

import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { format } from "date-fns/format";
import { Suspense } from "react";
import { View } from "react-native";

import { NavigatorErrorBoundary } from "#/components/ErrorBoundaries/NavigatorErrorBoundary";
import NewsHome from "#/screens/tabs/home/NewsHome";
import NotificationsInbox from "#/screens/tabs/home/notifications/NotificationsInbox";
import SearchScreen from "#/screens/tabs/home/search/SearchScreen";
import {
  HeaderTitle,
  nativeHeaderOptions,
  tabRootHeaderOptions,
} from "./native-header";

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
        ...tabRootHeaderOptions(),
        title: "News Spend Media",
        headerTitle: ({ children }) => (
          <HeaderTitle
            subtitle={format(new Date(), "EEEE, d MMMM")}
            title={children}
          />
        ),
        animation: "slide_from_right",
        // The header is always navy, so the bar is always light. Leaving it to
        // `auto` made it follow whichever `Screen` last mounted — dark icons on
        // a dark bar after a light screen.
        statusBarStyle: "light",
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

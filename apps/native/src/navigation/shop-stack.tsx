import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { Suspense } from "react";
import { View } from "react-native";
import { NavigatorErrorBoundary } from "#/components/ErrorBoundaries/NavigatorErrorBoundary";
import ShopHome from "#/features/tabs/shop/screens/ShopHome";
import { FOR_YOU_ENABLED } from "#/utils/featureFlags";
import { tabRootHeaderOptions } from "./native-header";

export default createNativeStackNavigator({
  layout: ({ children, state, descriptors, navigation }) => (
    <NavigatorErrorBoundary>{children}</NavigatorErrorBoundary>
  ),
  screenLayout: ({ children }) => (
    <Suspense fallback={<View style={{ flex: 1 }} />}>{children}</Suspense>
  ),
  screens: {
    ShopHome: {
      screen: ShopHome,
      linking: {
        path: "shop",
      },
      options: {
        ...tabRootHeaderOptions({ pushed: FOR_YOU_ENABLED }),
        title: FOR_YOU_ENABLED ? "Shop" : "News Spend Media",
        animation: "slide_from_right",
        // Navy header, so the bar stays light (see home-stack).
        statusBarStyle: "light",
      },
    },
  },
  screenOptions: {
    headerShown: false,
    animation: "slide_from_right",
  },
  initialRouteName: "ShopHome",
});

import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { Suspense } from "react";
import { View } from "react-native";
import { NavigatorErrorBoundary } from "#/components/ErrorBoundaries/NavigatorErrorBoundary";
import { Text } from "#/components/heroui/text";
import ScreenHeader from "#/components/ScreenHeader";
import ShopHome from "#/features/tabs/shop/screens/ShopHome";
import { FOR_YOU_ENABLED } from "#/utils/featureFlags";

/**
 * A tab root gets the bare brand bar. With For You on, Shop is pushed from the
 * More sheet instead, so it takes the shared navy header with its back arrow.
 */
function ShopHeader() {
  if (FOR_YOU_ENABLED) {
    return <ScreenHeader title="Shop" />;
  }

  return (
    <View className="bg-p-500 px-2 pt-safe-offset-1 pb-2">
      <Text className="font-bold text-background text-base uppercase">
        News Spend Media
      </Text>
    </View>
  );
}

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
        headerShown: true,
        animation: "slide_from_right",
        header: ShopHeader,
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

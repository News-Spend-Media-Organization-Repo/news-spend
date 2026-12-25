import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { Suspense } from "react";
import { View } from "react-native";
import { NavigatorErrorBoundary } from "#/components/ErrorBoundaries/NavigatorErrorBoundary";
import SettingsHome from "#/features/tabs/settings/screens/SettingsHome";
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
    SettingsHome: {
      screen: SettingsHome,
      linking: {
        path: "settings",
      },
      options: {
        ...tabRootHeaderOptions({ pushed: FOR_YOU_ENABLED }),
        title: "Me",
        animation: "slide_from_right",
      },
    },
  },
  screenOptions: {
    headerShown: true,
    animation: "slide_from_right",
  },
  initialRouteName: "SettingsHome",
});

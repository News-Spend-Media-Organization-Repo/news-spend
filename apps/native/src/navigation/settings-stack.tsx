import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { Suspense } from "react";
import { View } from "react-native";
import { NavigatorErrorBoundary } from "#/components/ErrorBoundaries/NavigatorErrorBoundary";
import ScreenHeader from "#/components/ScreenHeader";
import SettingsHome from "#/features/tabs/settings/screens/SettingsHome";
import { FOR_YOU_ENABLED } from "#/utils/featureFlags";
import { detailScreenHeader } from "./shared-screens";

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
        headerShown: true,
        header() {
          // With For You on, Me is pushed from the More sheet and needs the
          // back arrow a tab root never has.
          return FOR_YOU_ENABLED ? (
            <ScreenHeader title="Me" />
          ) : (
            <ScreenHeader left={null} title="Me" />
          );
        },
        animation: "slide_from_right",
      },
    },
  },
  screenOptions: {
    headerShown: true,
    header: detailScreenHeader,
    animation: "slide_from_right",
  },
  initialRouteName: "SettingsHome",
});

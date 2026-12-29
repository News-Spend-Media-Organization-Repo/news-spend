import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { Platform } from "react-native";
import ForYouScreen from "#/features/for-you/ForYouScreen";
import LiveScreen from "#/features/for-you/LiveScreen";
import { MoreTabPlaceholder } from "#/features/tabs/more/MoreSheet";
import { emitHomeTabRepeatPress } from "#/state/home-tab-repeat-press";
import {
  FOR_YOU_ENABLED,
  useForYouDisabled,
  useForYouEnabled,
} from "#/utils/featureFlags";
import DiscoverStack from "./discover-stack";
import { FloatingTabBar, TAB_ACTIVE_AMBER } from "./floating-tab-bar";
import NewsStack from "./home-stack";
import SettingsStack from "./settings-stack";
import ShopStack from "./shop-stack";

import { TAB_PATHS } from "./tab-paths";
import { tabBarLayout, tabScreenLayout } from "./theme";

// Dark navy backing the native bar (matches splash + p-500).
const TAB_BAR_BACKGROUND = "#00233D";

/**
 * Live, For You and More are unfinished, so they are registered only with
 * `EXPO_PUBLIC_FOR_YOU_ENABLED`, and Shop and Me are tabs only without it:
 * five is the native tab ceiling, so with the flag on they move into the More
 * sheet (see `index.tsx`). Declaration order is the bar order. A screen that is
 * off also drops its deep-link path, so Shop and Me never register twice.
 */
export default createBottomTabNavigator({
  // iOS uses the system's own bar, which already floats. Leave `tabBar` out
  // there: with `implementation: "native"`, passing one hides the system bar.
  // Android's cannot float, so it gets ours.
  ...(Platform.OS === "android"
    ? { implementation: "custom" as const, tabBar: FloatingTabBar }
    : { implementation: "native" as const }),
  layout: tabBarLayout,
  screenLayout: tabScreenLayout,
  backBehavior: "history",
  screens: {
    Home: {
      linking: {
        path: TAB_PATHS.Home,
        initialRouteName: "NewsHome",
      },
      screen: NewsStack,
      listeners: {
        // `behavior` is only set on a repeated press of the active tab. The
        // parameter names just the fields read: the exact tab event type
        // doesn't check through this nested static config (v8 alpha).
        tabPress: (e: { data?: { behavior?: { scrollToTop?: boolean } } }) => {
          if (e.data?.behavior?.scrollToTop) {
            emitHomeTabRepeatPress();
          }
        },
      },
      options: {
        tabBarIcon: ({ focused }) => ({
          type: "sfSymbol",
          name: focused ? "house.fill" : "house",
        }),
      },
    },
    Live: {
      if: useForYouEnabled,
      screen: LiveScreen,
      linking: FOR_YOU_ENABLED ? { path: "live" } : null,
      options: {
        tabBarIcon: () => ({
          type: "sfSymbol",
          name: "dot.radiowaves.left.and.right",
        }),
      },
    },
    ForYou: {
      if: useForYouEnabled,
      screen: ForYouScreen,
      linking: FOR_YOU_ENABLED ? { path: "for-you" } : null,
      options: {
        title: "For You",
        tabBarIcon: ({ focused }) => ({
          type: "sfSymbol",
          name: focused ? "sparkles" : "sparkles",
        }),
      },
    },
    Discover: {
      linking: {
        path: TAB_PATHS.Discover,
        initialRouteName: "DiscoverHome",
      },
      screen: DiscoverStack,
      options: {
        tabBarIcon: ({ focused }) => ({
          type: "sfSymbol",
          name: focused ? "tag.fill" : "tag",
        }),
      },
    },
    Shop: {
      if: useForYouDisabled,
      linking: FOR_YOU_ENABLED
        ? null
        : {
            path: TAB_PATHS.Shop,
            initialRouteName: "ShopHome",
          },
      screen: ShopStack,
      options: {
        tabBarIcon: ({ focused }) => ({
          type: "sfSymbol",
          name: focused ? "cart.fill" : "cart",
        }),
      },
    },
    Me: {
      if: useForYouDisabled,
      linking: FOR_YOU_ENABLED
        ? null
        : {
            path: TAB_PATHS.Me,
            initialRouteName: "SettingsHome",
          },
      screen: SettingsStack,
      options: {
        title: "Me",
        tabBarIcon: ({ focused }) => ({
          type: "sfSymbol",
          name: focused ? "person.fill" : "person",
        }),
      },
    },
    More: {
      if: useForYouEnabled,
      // A button, not a tab: selection is disabled natively on both platforms
      // (preventDefault on tabPress throws with the native bar), and the press
      // opens the More sheet over whatever tab is current. The `more` link
      // belongs to the sheet route, in the root stack.
      screen: MoreTabPlaceholder,
      listeners: ({ navigation }) => ({
        tabPress: () => {
          navigation.navigate("MoreSheet");
        },
      }),
      options: {
        title: "More",
        tabBarSelectionEnabled: false,
        tabBarIcon: ({ focused }) => ({
          type: "sfSymbol",
          name: focused ? "ellipsis.circle.fill" : "ellipsis.circle",
        }),
      },
    },
  },
  screenOptions: {
    headerShown: false,
    // The bar options here and each `tabBarIcon` are for iOS. Android's icons and
    // colours are in `FloatingTabBar`.
    tabBarStyle: {
      backgroundColor: TAB_BAR_BACKGROUND,
    },
    // iOS 26+ renders a light adaptive glass bar: the active tab needs a
    // dark tint to read on it.
    tabBarActiveTintColor: TAB_ACTIVE_AMBER,
    tabBarInactiveTintColor: "#9CA3AF",
  },
  initialRouteName: "Home",
});

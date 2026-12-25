import { Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTabBarHeight } from "./route-state";

/**
 * Room a control pinned to the bottom of a tab screen needs to stay above the
 * native tab bar, which both platforms draw over the screen's content.
 *
 * On Android the bar grows by the system navigation inset (about 15dp with
 * gestures, 48dp with buttons). The iOS height already counts the home
 * indicator.
 */
export function useTabBarClearance() {
  const tabBarHeight = useTabBarHeight();
  const { bottom } = useSafeAreaInsets();

  return Platform.OS === "android" ? tabBarHeight + bottom : tabBarHeight;
}

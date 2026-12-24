import type { ReactNode } from "react";
import { Platform, useWindowDimensions, View } from "react-native";
import { Text } from "#/components/heroui/text";
import { useTabBarHeight } from "#/state/route-state";

/** Text this much larger than usual puts the button on its own line. */
const STACK_AT_FONT_SCALE = 1.3;

/**
 * Pinned above the tab bar so the main action never scrolls away or sits
 * under the bar. iOS draws the native bar over content, so the bar's height
 * is added as clearance there.
 */
export function BottomBar({
  notice = null,
  summary,
  children,
}: {
  notice?: string | null;
  summary: ReactNode;
  children: ReactNode;
}) {
  const tabBarHeight = useTabBarHeight();
  const stacked = useWindowDimensions().fontScale > STACK_AT_FONT_SCALE;

  return (
    <View
      className="gap-2 border-border border-t bg-background px-4 pt-3"
      style={{ paddingBottom: Platform.OS === "ios" ? tabBarHeight + 8 : 12 }}
    >
      {notice ? (
        <Text className="text-center text-muted text-sm">{notice}</Text>
      ) : null}
      <View className={stacked ? "gap-2" : "flex-row items-center gap-4"}>
        <View className={stacked ? undefined : "flex-1"}>{summary}</View>
        {children}
      </View>
    </View>
  );
}

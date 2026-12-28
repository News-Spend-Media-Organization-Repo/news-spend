import type { ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "#/components/heroui/text";

/** Text this much larger than usual puts the button on its own line. */
const STACK_AT_FONT_SCALE = 1.3;

/**
 * Pinned to the bottom so the main action never scrolls away. These screens
 * open over the tabs, so only the phone's own bar needs room.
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
  const { bottom } = useSafeAreaInsets();
  const stacked = useWindowDimensions().fontScale > STACK_AT_FONT_SCALE;

  return (
    <View
      className="gap-2 border-border border-t bg-background px-4 pt-3"
      style={{ paddingBottom: bottom + 8 }}
      testID="bottom-bar"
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

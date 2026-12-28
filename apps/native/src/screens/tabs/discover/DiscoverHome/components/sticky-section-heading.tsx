import type { LegendListRef } from "@legendapp/list/react-native";
import { type ReactNode, type RefObject, useEffect } from "react";
import {
  useCollapsingTabsContext,
  useCurrentTabScrollY,
  useHeaderMeasurements,
} from "react-native-collapsible-tab";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { stickyShift } from "./sticky-shift";

type StickySectionHeadingProps = {
  children: ReactNode;
  /** The key the list knows this heading by. */
  itemKey: string;
  listRef: RefObject<LegendListRef | null>;
  /** Padding the list has above its first item, besides the header's own. */
  listPaddingTop: number;
};

/** Keeps a pinned heading below the tab bar while the row above it moves. */
export function StickySectionHeading({
  children,
  itemKey,
  listRef,
  listPaddingTop,
}: StickySectionHeadingProps) {
  const { paddingTop, tabBarHeight } = useCollapsingTabsContext();
  const { height, top } = useHeaderMeasurements();
  const scrollY = useCurrentTabScrollY();
  const position = useSharedValue(Number.POSITIVE_INFINITY);

  useEffect(() => {
    const state = listRef.current?.getState();
    if (!state) {
      return;
    }
    position.value = state.positionByKey(itemKey) ?? Number.POSITIVE_INFINITY;
    return state.listenToPosition(itemKey, (value) => {
      position.value = value;
    });
  }, [itemKey, listRef, position]);

  const style = useAnimatedStyle(() => ({
    transform: [
      {
        translateY: stickyShift({
          naturalTop: position.value + paddingTop + listPaddingTop,
          scrollY: scrollY.value,
          tabBarHeight,
          revealed: height + top.value,
        }),
      },
    ],
  }));

  return <Animated.View style={style}>{children}</Animated.View>;
}

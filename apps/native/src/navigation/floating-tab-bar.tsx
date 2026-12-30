import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { CommonActions } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import {
  type ComponentType,
  startTransition,
  useEffect,
  useState,
} from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "#/components/heroui/text";
import {
  BroadcastIcon,
  DotsThreeIcon,
  HouseIcon,
  type IconProps,
  ShoppingCartIcon,
  SparkleIcon,
  TagIcon,
  UserIcon,
} from "#/lib/icons";
import { setTabBarHeight } from "#/state/route-state";

const ICONS: Record<string, ComponentType<IconProps>> = {
  Home: HouseIcon,
  Live: BroadcastIcon,
  ForYou: SparkleIcon,
  Discover: TagIcon,
  Shop: ShoppingCartIcon,
  Me: UserIcon,
  More: DotsThreeIcon,
};

const NAVY = "#00233D";
export const TAB_ACTIVE_AMBER = "#B45309";
const BAR_HEIGHT = 64;
const GAP_BELOW = 8;
const PILL_INSET = 6;

// The edge facing the new tab moves first and the other catches up, so the pill
// stretches across and settles. Reanimated skips both under reduced motion.
const LEAD = { damping: 24, stiffness: 340, mass: 0.7 };
const FOLLOW = { damping: 24, stiffness: 170, mass: 0.7 };

/**
 * Android's tab bar: a floating navy capsule, to sit alongside the glass one iOS
 * draws itself. Android's own bar can only be pinned to the bottom edge.
 *
 * Content runs underneath, so it reports the room lists need through
 * `tabBarState`, which the native bar cannot measure.
 */
export function FloatingTabBar({
  state,
  descriptors,
  navigation,
}: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const keyboardOpen = useKeyboardState((keyboard) => keyboard.isVisible);
  const [width, setWidth] = useState(0);

  const bottom = insets.bottom + GAP_BELOW;
  const itemWidth = width / state.routes.length;
  const left = useSharedValue(0);
  const right = useSharedValue(0);

  useEffect(() => {
    setTabBarHeight(BAR_HEIGHT + bottom);
  }, [bottom]);

  useEffect(() => {
    if (itemWidth === 0) {
      return;
    }
    const nextLeft = state.index * itemWidth;
    const nextRight = nextLeft + itemWidth;
    if (right.value === 0) {
      left.value = nextLeft;
      right.value = nextRight;
      return;
    }
    const forward = nextLeft > left.value;
    left.value = withSpring(nextLeft, forward ? FOLLOW : LEAD);
    right.value = withSpring(nextRight, forward ? LEAD : FOLLOW);
  }, [state.index, itemWidth, left, right]);

  const pillStyle = useAnimatedStyle(() => ({
    left: left.value + PILL_INSET,
    width: Math.max(right.value - left.value - PILL_INSET * 2, 0),
  }));

  if (keyboardOpen) {
    return null;
  }

  return (
    <View pointerEvents="box-none" style={styles.container}>
      <LinearGradient
        colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.95)"]}
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
      />
      <View
        accessibilityRole="tablist"
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={[styles.bar, { marginBottom: bottom }]}
      >
        <Animated.View style={[styles.pill, pillStyle]} />
        {state.routes.map((route, index) => {
          const options = descriptors[route.key]?.options;
          const focused = state.index === index;
          const selectable = options?.tabBarSelectionEnabled !== false;
          const label = options?.tabBarLabel ?? options?.title ?? route.name;
          const TabIcon = ICONS[route.name];
          const color = focused ? "#FFFFFF" : "#D7E3EC";

          const onPress = () => {
            if (route.name === "More") {
              // More is intentionally not a selectable tab. Open its root-stack
              // sheet directly so Android's custom bar does not rely on a
              // tabPress listener for a tab that never dispatches selection.
              navigation.dispatch(CommonActions.navigate("MoreSheet"));
              return;
            }

            const repeated = focused && selectable;
            const event = navigation.emit({
              type: "tabPress",
              target: route.key,
              canPreventDefault: true,
              data: {
                behavior: { scrollToTop: repeated, popToTop: repeated },
              },
            });

            if (!(focused || event.defaultPrevented) && selectable) {
              startTransition(() => {
                navigation.dispatch({
                  ...CommonActions.navigate(route.name, route.params),
                  target: state.key,
                });
              });
            }
          };

          return (
            <Pressable
              accessibilityLabel={options?.tabBarAccessibilityLabel ?? label}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              android_ripple={{
                color: "rgba(255,255,255,0.16)",
                borderless: true,
                radius: 36,
              }}
              key={route.key}
              onPress={onPress}
              style={styles.item}
            >
              {TabIcon ? (
                <TabIcon
                  color={color}
                  size={22}
                  weight={focused ? "fill" : "regular"}
                />
              ) : null}
              <Text
                className="font-medium text-xs"
                maxFontSizeMultiplier={1.2}
                numberOfLines={1}
                style={{ color }}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    right: 0,
    bottom: 0,
    left: 0,
    paddingTop: 20,
  },
  bar: {
    height: BAR_HEIGHT,
    marginHorizontal: 20,
    flexDirection: "row",
    borderRadius: BAR_HEIGHT / 2,
    backgroundColor: NAVY,
    boxShadow: "0 8px 24px rgba(0, 20, 38, 0.32)",
  },
  pill: {
    position: "absolute",
    top: PILL_INSET,
    bottom: PILL_INSET,
    borderRadius: (BAR_HEIGHT - PILL_INSET * 2) / 2,
    backgroundColor: TAB_ACTIVE_AMBER,
  },
  item: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
});

import { NavigationContext } from "@react-navigation/core";
import type { NativeStackNavigationOptions } from "@react-navigation/native-stack";
import { type ComponentType, useContext, useLayoutEffect, useRef } from "react";
import { Platform, Pressable, View } from "react-native";
import { Icon } from "#/components/heroui/icon";
import { Text } from "#/components/heroui/text";
import type { IconProps } from "#/lib/icons";

export type HeaderButton = {
  /** The button's text, or what a screen reader says when it has an icon. */
  label: string;
  onPress: () => void;
  color?: string;
  /** iOS 26 and later: fills the button with this instead of glass. */
  fill?: string;
  icon?: {
    /** SF Symbol, for iOS. */
    symbol: string;
    android: ComponentType<IconProps>;
    filled?: boolean;
  };
  /** A count on the corner of the button. Hidden at zero. */
  badge?: number;
};

type Press = (index: number) => void;

const badgeText = (count: number) => (count > 9 ? "9+" : `${count}`);

const iosItems = (buttons: HeaderButton[], press: Press) =>
  buttons.map(({ label, color = "#fff", fill, icon, badge }, index) => ({
    type: "button" as const,
    label,
    accessibilityLabel: label,
    onPress: () => press(index),
    tintColor: fill ?? color,
    ...(fill ? { variant: "prominent" as const } : {}),
    ...(icon
      ? { icon: { type: "sfSymbol" as const, name: icon.symbol as never } }
      : {}),
    ...(badge
      ? {
          badge: {
            value: badgeText(badge),
            style: { backgroundColor: "#F97316", color: "#fff" },
          },
        }
      : {}),
  }));

function AndroidButtons({
  buttons,
  press,
}: {
  buttons: HeaderButton[];
  press: Press;
}) {
  return (
    <View style={{ flexDirection: "row", gap: 12 }}>
      {buttons.map(({ label, color = "#fff", fill, icon, badge }, index) => (
        <Pressable
          accessibilityLabel={label}
          accessibilityRole="button"
          hitSlop={8}
          key={label}
          onPress={() => press(index)}
          style={{
            alignItems: "center",
            backgroundColor: fill,
            borderRadius: fill ? 18 : undefined,
            height: fill ? 36 : undefined,
            justifyContent: "center",
            padding: fill ? 4 : 6,
            width: fill ? 36 : undefined,
          }}
        >
          {icon ? (
            <Icon
              color={color}
              name={icon.android}
              size={24}
              weight={icon.filled ? "fill" : "regular"}
            />
          ) : (
            <Text className="font-medium text-sm" style={{ color }}>
              {label}
            </Text>
          )}
          {badge ? (
            <View className="absolute top-0 right-0 min-w-4 items-center justify-center rounded-full bg-orange-500 px-1">
              <Text className="font-bold text-[9px] text-white">
                {badgeText(badge)}
              </Text>
            </View>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}

const looks = (buttons: HeaderButton[] | undefined) =>
  JSON.stringify(
    buttons?.map(({ label, color, fill, icon, badge }) => [
      label,
      color,
      fill,
      icon?.symbol,
      icon?.filled,
      badge,
    ])
  );

/**
 * Puts buttons in the phone's own header: glass ones on iOS 26 and later,
 * app-drawn controls on Android. `left` replaces Back, so leave it out to keep
 * Back.
 */
export function useHeaderButtons({
  left,
  right,
}: {
  left?: HeaderButton[] | undefined;
  right?: HeaderButton[] | undefined;
}) {
  // From the context, like `useHeaderTitle`: a screen rendered outside a
  // navigator, as in tests, has nothing to update instead of throwing.
  const navigation = useContext(NavigationContext) as unknown as
    | { setOptions: (options: NativeStackNavigationOptions) => void }
    | undefined;

  // Screens pass new functions every render, and some render every second, so
  // the header is only updated when a button looks different.
  const latest = useRef({ left, right });
  useLayoutEffect(() => {
    latest.current = { left, right };
  });
  const leftLooks = looks(left);
  const rightLooks = looks(right);

  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useLayoutEffect(() => {
    if (!navigation) {
      return;
    }

    for (const side of ["left", "right"] as const) {
      const buttons = latest.current[side];
      if (!buttons) {
        continue;
      }
      const press: Press = (index) => latest.current[side]?.[index]?.onPress();
      const items = () => iosItems(buttons, press);
      const element = () =>
        buttons.length ? (
          <AndroidButtons buttons={buttons} press={press} />
        ) : null;

      if (Platform.OS === "ios") {
        navigation.setOptions(
          side === "left"
            ? { unstable_headerLeftItems: items, headerBackVisible: false }
            : { unstable_headerRightItems: items }
        );
      } else {
        navigation.setOptions(
          side === "left"
            ? { headerLeft: element, headerBackVisible: false }
            : { headerRight: element }
        );
      }
    }
  }, [navigation, leftLooks, rightLooks]);
}

/** One button on the right. `null` leaves the space empty. */
export function useHeaderAction(action: HeaderButton | null) {
  useHeaderButtons({ right: action ? [action] : [] });
}

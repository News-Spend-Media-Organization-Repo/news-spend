import type {
  NativeStackHeaderItemProps,
  NativeStackNavigationOptions,
} from "@react-navigation/native-stack";
import { Platform, Pressable, View } from "react-native";
import { Icon } from "#/components/heroui/icon";
import { Text } from "#/components/heroui/text";
import { ArrowLeftIcon } from "#/lib/icons";
import { HomeHeaderTitle } from "./home-header-title";
import { useSafeBack } from "./useSafeBack";

function BackToHome() {
  const goBack = useSafeBack();

  return (
    <Pressable
      accessibilityLabel="Back"
      accessibilityRole="button"
      hitSlop={12}
      onPress={goBack}
      style={{ padding: 6 }}
    >
      <Icon color="white" name={ArrowLeftIcon} size={24} />
    </Pressable>
  );
}

/**
 * The phone's own header: glass buttons on iOS 26 and later, the standard
 * toolbar on Android. The navy comes from `card` in the app's navigation theme.
 *
 * The phone draws Back only when there is a screen underneath, so a screen that
 * a notification or link opened on its own gets one that goes Home.
 */
export const nativeHeaderOptions = {
  headerShown: true,
  headerTintColor: "#fff",
  headerTitleStyle: { fontFamily: "Inter-SemiBold" },
  headerBackButtonDisplayMode: "minimal",
  headerShadowVisible: false,
  headerLeft: ({ canGoBack }: NativeStackHeaderItemProps) =>
    canGoBack ? undefined : <BackToHome />,
} as const satisfies NativeStackNavigationOptions;

/**
 * For the first screen of a tab, which has nowhere to go back to. With For You
 * on, Shop and Me are `pushed` from the More sheet, so they need a way out.
 */
export const tabRootHeaderOptions = ({ pushed = false } = {}) => ({
  ...nativeHeaderOptions,
  headerLeft: pushed ? () => <BackToHome /> : undefined,
});

/** Home uses a yellow toolbar with dark controls for clear contrast. */
export const homeHeaderOptions = {
  ...tabRootHeaderOptions(),
  headerStyle: { backgroundColor: "#FEF3C7" },
  headerTintColor: "#111827",
  headerTitleStyle: { fontFamily: "Inter-SemiBold", color: "#111827" },
  headerTitle: () => <HomeHeaderTitle />,
  headerTitleAlign: "left",
  statusBarStyle: "dark",
} as const satisfies NativeStackNavigationOptions;

/** A title with a smaller line under it: centred on iOS, left on Android. */
export function HeaderTitle({
  title,
  subtitle,
}: {
  title: string;
  subtitle?: string | undefined;
}) {
  return (
    <View style={{ alignItems: Platform.OS === "ios" ? "center" : "stretch" }}>
      <Text className="font-semibold text-base text-white" numberOfLines={1}>
        {title}
      </Text>
      {subtitle ? (
        <Text className="text-white/70 text-xs" numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}

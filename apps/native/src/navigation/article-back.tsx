import type { NativeStackNavigationOptions } from "@react-navigation/native-stack";
import { Platform } from "react-native";
import { Button } from "#/components/heroui/button";
import { ArrowLeftIcon } from "#/lib/icons";
import { nativeHeaderOptions } from "./native-header";
import { useHeaderButtons } from "./useHeaderAction";

/**
 * iOS 26 and later fill a header button with colour. Before that, and on
 * Android, it is a bare arrow, which would vanish against a light photo.
 */
const hasFilledButtons = () =>
  Platform.OS === "ios" && Number.parseInt(String(Platform.Version), 10) >= 26;

/** An article's header has nothing but Back, over the photo. */
export const articleHeaderOptions = (): NativeStackNavigationOptions =>
  hasFilledButtons()
    ? { ...nativeHeaderOptions, title: "", headerTransparent: true }
    : { headerShown: false };

/** Back for an article: in the phone's header where that can be read. */
export function ArticleBack({ onPress }: { onPress: () => void }) {
  const inHeader = hasFilledButtons();

  useHeaderButtons({
    left: inHeader
      ? [
          {
            label: "Back",
            fill: "#00223D",
            icon: { symbol: "chevron.left", android: ArrowLeftIcon },
            onPress,
          },
        ]
      : undefined,
  });

  if (inHeader) {
    return null;
  }

  return (
    <Button
      accessibilityLabel="Go back"
      className="absolute top-safe-offset-2 left-2.5 z-20 size-8 rounded-full bg-white/80"
      onPress={onPress}
      variant="ghost"
    >
      <ArrowLeftIcon color="#00223d" size={20} />
    </Button>
  );
}

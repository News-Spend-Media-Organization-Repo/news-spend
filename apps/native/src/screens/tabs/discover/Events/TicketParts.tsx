import { useEffect, useState } from "react";
import { View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { Icon } from "#/components/heroui/icon";
import { Image } from "#/components/heroui/image";
import { Text } from "#/components/heroui/text";
import { TicketIcon } from "#/lib/icons";

const GREY = 0.75;
const FADE_MS = 400;

/**
 * The event's picture, or a navy panel with its date. The grey sits under the
 * panel's text so that stays readable.
 */
export function Artwork({
  imageUrl,
  day,
  muted,
}: {
  imageUrl: string | null;
  day: string | null;
  muted: boolean;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = imageUrl !== null && imageUrl !== failedUrl;

  const reducedMotion = useReducedMotion();
  const grey = useSharedValue(muted ? GREY : 0);
  const greyStyle = useAnimatedStyle(() => ({ opacity: grey.value }));

  useEffect(() => {
    const target = muted ? GREY : 0;
    if (grey.value === target) {
      return;
    }
    grey.value = reducedMotion
      ? target
      : withTiming(target, { duration: FADE_MS });
  }, [muted, reducedMotion, grey]);

  return (
    <View
      accessibilityElementsHidden
      className="min-h-32 items-center justify-center bg-p-500"
      importantForAccessibility="no-hide-descendants"
    >
      {showImage ? (
        <Image
          accessibilityIgnoresInvertColors
          className="absolute inset-0"
          contentFit="cover"
          onError={() => setFailedUrl(imageUrl)}
          source={{ uri: imageUrl }}
        />
      ) : null}
      <Animated.View
        className="absolute inset-0 bg-gray-500"
        pointerEvents="none"
        style={greyStyle}
        testID="ticket-artwork-muted"
      />
      {showImage ? null : day ? (
        <Text className="px-4 py-3 text-center font-bold text-4xl text-white">
          {day}
        </Text>
      ) : (
        <Icon color="white" name={TicketIcon} size={40} />
      )}
    </View>
  );
}

/** The tear line: a notch in each edge, joined by dashes. */
export function TearLine() {
  return (
    <View className="h-6 justify-center">
      {/* iOS only draws dashes on a full border, so one is clipped to a line. */}
      <View className="mx-5 h-px overflow-hidden">
        <View className="h-4 border border-separator border-dashed" />
      </View>
      <View className="absolute -left-3 size-6 rounded-full border border-border bg-background" />
      <View className="absolute -right-3 size-6 rounded-full border border-border bg-background" />
    </View>
  );
}

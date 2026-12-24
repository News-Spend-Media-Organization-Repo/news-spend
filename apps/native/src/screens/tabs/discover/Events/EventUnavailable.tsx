import { ActivityIndicator, View } from "react-native";
import { ScreenHeader } from "#/components";
import { Button } from "#/components/heroui/button";
import { Screen } from "#/components/heroui/screen";
import { Text } from "#/components/heroui/text";
import { isDefinedOrpcError } from "./orpcError";

/** Shown in place of a screen whose event is loading or could not be loaded. */
export function EventUnavailable({
  title,
  pending,
  error,
  onRetry,
}: {
  title: string;
  pending: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  if (pending) {
    return (
      <Screen screenClassName="bg-background" statusBarStyle="light">
        <ScreenHeader title={title} />
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator />
        </View>
      </Screen>
    );
  }

  const notFound = isDefinedOrpcError(error) && error.code === "NOT_FOUND";

  return (
    <Screen screenClassName="bg-background" statusBarStyle="light">
      <ScreenHeader title={title} />
      <View className="flex-1 items-center justify-center gap-2 px-6">
        <Text className="font-semibold text-lg">
          {notFound ? "Event not found" : "We couldn't load this event"}
        </Text>
        <Text className="text-center text-muted text-sm">
          {notFound
            ? "This event may no longer be on sale."
            : "Check your connection and try again."}
        </Text>
        {notFound ? null : (
          <Button className="mt-2" onPress={onRetry}>
            <Button.Label>Retry</Button.Label>
          </Button>
        )}
      </View>
    </Screen>
  );
}

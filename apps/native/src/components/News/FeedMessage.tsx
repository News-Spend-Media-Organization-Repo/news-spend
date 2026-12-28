import NetInfo from "@react-native-community/netinfo";
import { onlineManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { View } from "react-native";
import { Button } from "#/components/heroui/button";
import { Text } from "../heroui/text";

const subscribe = (onChange: () => void) => onlineManager.subscribe(onChange);
const isOnline = () => onlineManager.isOnline();

/** What a news list says when it has no stories to show, and why. */
export function FeedMessage({
  isError,
  onRetry,
}: {
  isError: boolean;
  onRetry: () => void;
}) {
  // Asked directly: a request sent before the app knew it was offline fails
  // like any other, and one sent after waits without failing.
  const offline = !useSyncExternalStore(subscribe, isOnline);

  const retry = async () => {
    // The phone can be back online without the app having heard. Asking again
    // lets go of a request that is waiting for the connection.
    try {
      await NetInfo.refresh();
    } catch {
      // The request below finds out for itself.
    }
    onRetry();
  };

  if (!(offline || isError)) {
    return (
      <View className="items-center px-6 pt-24">
        <Text className="text-center font-semibold text-base">
          No stories here yet
        </Text>
      </View>
    );
  }

  return (
    <View className="items-center gap-1 px-6 pt-24">
      <Text
        accessibilityRole="header"
        className="text-center font-semibold text-lg"
      >
        {offline ? "You're offline" : "Couldn't load the news"}
      </Text>
      <Text className="text-center text-[#5C5C66] text-[15px]">
        {offline
          ? "Turn on Wi-Fi or mobile data to see the news."
          : "Check your connection and try again."}
      </Text>
      <Button className="mt-4 px-6" onPress={retry}>
        <Button.Label>Try again</Button.Label>
      </Button>
    </View>
  );
}

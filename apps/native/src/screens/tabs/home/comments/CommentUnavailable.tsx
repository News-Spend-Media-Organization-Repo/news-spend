import { View } from "react-native";
import { Button } from "#/components/heroui/button";
import { Screen } from "#/components/heroui/screen";
import { Text } from "#/components/heroui/text";

type CommentUnavailableProps = {
  title: string;
  message: string;
  action?: { label: string; onPress: () => void } | undefined;
};

/**
 * Shown when a comment or its article no longer exists (removed, hidden,
 * deleted since a push was sent), or when loading failed. The `action` is what
 * the reader can do next: open the article, go to the news, or retry.
 */
export const CommentUnavailable = ({
  title,
  message,
  action,
}: CommentUnavailableProps) => (
  <Screen
    contentContainerClassName="items-center justify-center gap-6 px-6"
    navigationBarButtonStyle="dark"
    statusBarStyle="light"
  >
    <View className="items-center gap-2">
      <Text className="text-center" variant="HeadingLarge">
        {title}
      </Text>
      <Text className="text-center">{message}</Text>
    </View>
    {action ? (
      <Button onPress={action.onPress}>
        <Button.Label>{action.label}</Button.Label>
      </Button>
    ) : null}
  </Screen>
);

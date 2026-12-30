import { Image, View } from "react-native";
import { Text } from "#/components/heroui/text";

export function HomeHeaderTitle() {
  const date = new Date().toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <View className="h-11 justify-center">
      <Image
        accessibilityLabel="NewsSpend"
        resizeMode="contain"
        source={require("#/images/welcome-logo.png")}
        style={{ width: 22, height: 22 }}
      />
      <Text
        className="text-[9px]"
        numberOfLines={1}
        style={{ color: "#6B5B33", lineHeight: 11 }}
      >
        {date}
      </Text>
    </View>
  );
}

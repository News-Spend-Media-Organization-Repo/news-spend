import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { Text } from "../heroui/text";

/** A section inside the feed, on a grey band so it does not read as a story. */
export function FeedSection({
  title,
  onSeeAll,
  children,
}: {
  title: string;
  onSeeAll: () => void;
  children: ReactNode;
}) {
  return (
    <View className="gap-1.5 bg-[#F3F6F8] pt-2.5 pb-5">
      <View className="flex-row items-center justify-between pr-1 pl-4">
        <Text accessibilityRole="header" className="shrink font-bold text-lg">
          {title}
        </Text>
        <Pressable
          accessibilityLabel={`See all ${title.toLowerCase()}`}
          accessibilityRole="button"
          className="min-h-11 justify-center px-3"
          onPress={onSeeAll}
        >
          <Text accessible={false} className="font-semibold text-p-500 text-sm">
            See all
          </Text>
        </Pressable>
      </View>
      {children}
    </View>
  );
}

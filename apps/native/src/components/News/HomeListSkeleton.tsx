import { SkeletonGroup } from "heroui-native/skeleton-group";
import { ScrollView, useWindowDimensions, View } from "react-native";

/** The Trending carousel and the first stories, in the places they will take. */
export default function HomeListSkeleton() {
  const { width } = useWindowDimensions();

  return (
    <ScrollView
      className="bg-background"
      contentContainerClassName="gap-5 pt-[15px] pb-4"
      scrollEnabled={false}
    >
      <SkeletonGroup className="gap-5" isLoading>
        <View className="gap-3 px-4">
          <SkeletonGroup.Item className="h-6 w-36 rounded-md" />
          <View className="flex-row gap-2.5">
            {["first", "next"].map((key) => (
              <SkeletonGroup.Item
                className="rounded-2xl"
                key={key}
                style={{ width: width * 0.87, height: 268 }}
              />
            ))}
          </View>
        </View>

        <View className="gap-7 px-4">
          <SkeletonGroup.Item className="-mb-3.5 h-6 w-28 rounded-md" />
          {["one", "two", "three"].map((key) => (
            <View className="flex-row gap-3.5" key={key}>
              <SkeletonGroup.Item className="size-26 rounded-xl" />
              <View className="flex-1 justify-between">
                <SkeletonGroup.Item className="h-15 w-full rounded-md" />
                <SkeletonGroup.Item className="h-5 w-full rounded-md" />
              </View>
            </View>
          ))}
        </View>
      </SkeletonGroup>
    </ScrollView>
  );
}

import type { News } from "@news-spend-media/payload/types";
import { cn } from "heroui-native/utils";
import { View } from "react-native";
import { shortTimeAgo } from "#/utils/shortTimeAgo";
import { Text } from "../heroui/text";

type Story = Pick<News, "category" | "createdAt" | "points" | "publishedAt">;

export const categoryOf = ({ category }: Pick<News, "category">) =>
  typeof category === "object" ? category?.title?.trim() : undefined;

export const publishedOn = (story: Pick<News, "createdAt" | "publishedAt">) =>
  story.publishedAt ?? story.createdAt;

/** What a screen reader says for a whole story card. */
export const storyLabel = (story: Story & Pick<News, "title">) =>
  [
    story.title,
    categoryOf(story),
    shortTimeAgo(publishedOn(story)),
    story.points ? `${story.points} points` : null,
  ]
    .filter(Boolean)
    .join(", ");

/** Gold only ever means points. Pale on a story, strong where it should pull. */
export function PointsPill({
  label,
  strong = false,
}: {
  label: string;
  strong?: boolean;
}) {
  return (
    <Text
      accessible={false}
      className={cn(
        "shrink-0 overflow-hidden rounded-full px-2.5 py-0.5 font-semibold text-[13px] text-p-500",
        strong ? "bg-s-300" : "bg-s-75"
      )}
      numberOfLines={1}
    >
      {label}
    </Text>
  );
}

/** Category and age on the left, points on the right. */
export function StoryFoot({
  story,
  onNavy = false,
  showCategory = true,
  showTime = true,
}: {
  story: Story;
  onNavy?: boolean;
  showCategory?: boolean;
  showTime?: boolean;
}) {
  const category = showCategory ? categoryOf(story) : undefined;
  return (
    // As tall with points as without, so rows side by side stay level.
    <View className="min-h-6 flex-row items-center gap-2">
      {category ? (
        <Text
          accessible={false}
          className={cn(
            "shrink font-semibold text-[13px]",
            onNavy ? "text-white/80" : "text-p-500"
          )}
          numberOfLines={1}
        >
          {category}
        </Text>
      ) : null}
      {showTime ? (
        <Text
          accessible={false}
          className={cn(
            "shrink-0 text-[13px]",
            onNavy ? "text-white/80" : "text-[#5C5C66]"
          )}
          numberOfLines={1}
        >
          {shortTimeAgo(publishedOn(story))}
        </Text>
      ) : null}
      <View className="flex-1" />
      {story.points ? (
        <PointsPill label={`${story.points} points`} strong={onNavy} />
      ) : null}
    </View>
  );
}

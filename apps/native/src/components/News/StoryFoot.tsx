import type { News } from "@news-spend-media/payload/types";
import { cn } from "heroui-native/utils";
import { useWindowDimensions, View } from "react-native";
import { shortAge, shortTimeAgo } from "#/utils/shortTimeAgo";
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
        "shrink-0 overflow-hidden rounded-full px-2.5 py-0.5 font-semibold text-[13px]",
        strong ? "text-news-frame-fg" : "text-p-500",
        strong ? "bg-s-300" : "bg-s-75"
      )}
      numberOfLines={1}
    >
      {label}
    </Text>
  );
}

/** One line of the foot, at the usual text size. */
const LINE = 24;

/**
 * Category and age on the left, points on the right.
 *
 * The category is never cut short. When a line cannot hold everything, the age
 * gives way: it wraps to a second line, which is out of sight.
 */
export function StoryFoot({
  story,
  onStoryFrame = false,
  showCategory = true,
}: {
  story: Story;
  onStoryFrame?: boolean;
  showCategory?: boolean;
}) {
  const { fontScale } = useWindowDimensions();
  // As tall with points as without, so rows side by side stay level.
  const height = Math.ceil(LINE * Math.max(1, fontScale));
  const category = showCategory ? categoryOf(story) : undefined;
  return (
    <View className="flex-row items-center gap-2">
      <View
        className="flex-1 flex-row flex-wrap gap-x-2 overflow-hidden"
        style={{ height }}
      >
        {category ? (
          <View className="max-w-full justify-center" style={{ height }}>
            <Text
              accessible={false}
              className={cn(
                "font-semibold text-[13px]",
                onStoryFrame ? "text-news-frame-muted" : "text-p-500"
              )}
              numberOfLines={1}
            >
              {category}
            </Text>
          </View>
        ) : null}
        <View className="justify-center" style={{ height }}>
          <Text
            accessible={false}
            className={cn(
              "text-[13px]",
              onStoryFrame ? "text-news-frame-muted" : "text-[#5C5C66]"
            )}
            numberOfLines={1}
          >
            {shortAge(publishedOn(story))}
          </Text>
        </View>
      </View>
      {story.points ? (
        <PointsPill label={`${story.points} points`} strong={onStoryFrame} />
      ) : null}
    </View>
  );
}

/** For a card too narrow for one line: the category, with points under it. */
export function NarrowStoryFoot({ story }: { story: Story }) {
  return (
    <View className="items-start gap-1">
      <Text
        accessible={false}
        className="font-semibold text-[13px] text-p-500"
        numberOfLines={1}
      >
        {categoryOf(story)}
      </Text>
      {story.points ? <PointsPill label={`${story.points} points`} /> : null}
    </View>
  );
}

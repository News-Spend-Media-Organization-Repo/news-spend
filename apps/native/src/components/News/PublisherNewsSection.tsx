import { useNavigation, useTheme } from "@react-navigation/native";
import {
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useCSSVariable } from "uniwind";
import type { RouterOutputs } from "#/lib/orpc";

type FeedDoc = RouterOutputs["news"]["feed"]["docs"][number];
type PublisherNewsRow = Extract<FeedDoc, { _type: "publisherNews" }>;
export type PublisherStory = PublisherNewsRow["data"][number];

function publishedDate(value: string | null): string | null {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
  }).format(date);
}

export default function PublisherNewsSection({
  stories,
}: {
  stories: PublisherStory[];
}) {
  const navigation = useNavigation();
  const { colors } = useTheme();
  const frameBackground = useCSSVariable("--color-news-frame-bg");
  const frameForeground = useCSSVariable("--color-news-frame-fg");
  const frameMuted = useCSSVariable("--color-news-frame-muted");
  if (stories.length === 0) {
    return null;
  }

  const publishers = new Set(stories.map((story) => story.source)).size;
  const styles = StyleSheet.create({
    root: { gap: 12, paddingVertical: 16 },
    header: { gap: 4, paddingHorizontal: 16 },
    sectionTitle: { color: colors.text, fontSize: 18, fontWeight: "700" },
    description: { color: colors.text, fontSize: 12, opacity: 0.72 },
    card: {
      width: 288,
      gap: 8,
      borderColor: frameMuted,
      borderRadius: 12,
      borderWidth: 1,
      backgroundColor: frameBackground,
      padding: 16,
    },
    metadata: {
      alignItems: "center",
      flexDirection: "row",
      justifyContent: "space-between",
      gap: 8,
    },
    source: { color: frameMuted, fontSize: 12, fontWeight: "600" },
    date: { color: frameMuted, fontSize: 12 },
    headline: { color: frameForeground, fontWeight: "600" },
    summary: { color: frameForeground, fontSize: 14 },
    image: {
      width: "100%",
      height: 124,
      borderRadius: 8,
      backgroundColor: frameBackground,
    },
    readMore: { color: frameMuted, fontSize: 12, fontWeight: "600" },
    separator: { width: 12 },
  });

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.sectionTitle}>Publisher updates</Text>
        <Text style={styles.description}>
          Live headlines from {publishers} publisher
          {publishers === 1 ? " feed" : " feeds"}. Articles stay inside
          NewsSpend.
        </Text>
      </View>
      <FlatList
        contentContainerStyle={{ paddingHorizontal: 16 }}
        data={stories}
        horizontal
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        keyExtractor={(story) => story.id}
        renderItem={({ item }) => {
          const date = publishedDate(item.publishedAt);
          return (
            <Pressable
              accessibilityLabel={`Open ${item.title} from ${item.source}`}
              accessibilityRole="button"
              onPress={() =>
                navigation.navigate("InAppBrowser", {
                  url: item.url,
                  title: item.title,
                  confirmOnLeave: false,
                })
              }
              style={({ pressed }) => [
                styles.card,
                pressed ? { opacity: 0.84 } : null,
              ]}
              testID={`publisher-story-${item.id}`}
            >
              {item.imageUrl ? (
                <Image
                  accessibilityLabel={`Image for ${item.title}`}
                  source={{ uri: item.imageUrl }}
                  style={styles.image}
                />
              ) : null}
              <View style={styles.metadata}>
                <Text style={styles.source}>{item.source}</Text>
                {date ? <Text style={styles.date}>{date}</Text> : null}
              </View>
              <Text numberOfLines={3} style={styles.headline}>
                {item.title}
              </Text>
              {item.summary ? (
                <Text numberOfLines={3} style={styles.summary}>
                  {item.summary}
                </Text>
              ) : null}
              <Text style={styles.readMore}>Read inside NewsSpend</Text>
            </Pressable>
          );
        }}
        showsHorizontalScrollIndicator={false}
      />
    </View>
  );
}

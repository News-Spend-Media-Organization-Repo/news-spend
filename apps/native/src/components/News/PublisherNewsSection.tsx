import type { RouterOutputs } from "#/lib/orpc";
import { useTheme } from "@react-navigation/native";
import {
  Alert,
  FlatList,
  Image,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

type FeedDoc = RouterOutputs["news"]["feed"]["docs"][number];
type PublisherNewsRow = Extract<FeedDoc, { _type: "publisherNews" }>;
type PublisherStory = PublisherNewsRow["data"][number];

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

function openStory(url: string) {
  void Linking.openURL(url).catch(() => {
    Alert.alert("Could not open article", "Please try again in a moment.");
  });
}

export default function PublisherNewsSection({
  stories,
}: {
  stories: PublisherStory[];
}) {
  const { colors } = useTheme();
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
      borderColor: colors.border,
      borderRadius: 12,
      borderWidth: 1,
      backgroundColor: colors.card,
      padding: 16,
    },
    metadata: {
      alignItems: "center",
      flexDirection: "row",
      justifyContent: "space-between",
      gap: 8,
    },
    source: { color: colors.primary, fontSize: 12, fontWeight: "600" },
    date: { color: colors.text, fontSize: 12, opacity: 0.72 },
    headline: { color: colors.text, fontWeight: "600" },
    summary: { color: colors.text, fontSize: 14, opacity: 0.8 },
    image: {
      width: "100%",
      height: 124,
      borderRadius: 8,
      backgroundColor: colors.background,
    },
    readMore: { color: colors.primary, fontSize: 12, fontWeight: "600" },
    separator: { width: 12 },
  });

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.sectionTitle}>Publisher updates</Text>
        <Text style={styles.description}>
          Live headlines from {publishers} publisher feeds. Stories open at
          their original source.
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
              onPress={() => openStory(item.url)}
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
              <Text style={styles.headline} numberOfLines={3}>
                {item.title}
              </Text>
              {item.summary ? (
                <Text style={styles.summary} numberOfLines={3}>
                  {item.summary}
                </Text>
              ) : null}
              <Text style={styles.readMore}>Read at source</Text>
            </Pressable>
          );
        }}
        showsHorizontalScrollIndicator={false}
      />
    </View>
  );
}

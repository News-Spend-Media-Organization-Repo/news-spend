import type { PartnerContent } from "@news-spend-media/payload/types";
import { useNavigation } from "@react-navigation/native";
import { memo } from "react";
import { Pressable } from "react-native";
import { ScrollView } from "react-native-gesture-handler";
import { usePartnerClick } from "#/hooks/usePartnerClick";
import { getImageData } from "#/utils/getImageData";
import { Text } from "../heroui/text";
import { SizedImage } from "../SizedImage";
import { BOOK_GAP, BOOK_WIDTH, BOOKS_PLACEMENT } from "./booksRow";
import { FeedSection } from "./FeedSection";

const COVER = { height: 152, width: BOOK_WIDTH } as const;

function BooksSection({ books }: { books: PartnerContent[] }) {
  const navigation = useNavigation("NewsHome");
  const { handleClick } = usePartnerClick();

  return (
    <FeedSection
      onSeeAll={() =>
        navigation.navigate("Discover", {
          screen: "DiscoverHome",
          params: { section: "books" },
        })
      }
      title="Books"
    >
      <ScrollView
        contentContainerStyle={{ gap: BOOK_GAP, paddingHorizontal: 16 }}
        horizontal
        showsHorizontalScrollIndicator={false}
      >
        {books.map((book) => {
          const { url, fallbackUrl, blurhash } = getImageData(
            book.media,
            "mobile"
          );
          return (
            <Pressable
              accessibilityLabel={book.title}
              accessibilityRole="button"
              className="gap-2"
              key={book.id}
              onPress={() => handleClick(book, BOOKS_PLACEMENT)}
              style={{ width: BOOK_WIDTH }}
            >
              <SizedImage
                className="rounded-md"
                contentFit="cover"
                fallbackSource={fallbackUrl}
                placeholder={{ blurhash }}
                placeholderContentFit="cover"
                source={url}
                style={COVER}
              />
              <Text
                accessible={false}
                className="font-semibold text-sm/[18px]"
                numberOfLines={2}
              >
                {book.title.trim()}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </FeedSection>
  );
}

export default memo(BooksSection);

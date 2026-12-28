import {
  LegendList,
  type LegendListRenderItemProps,
} from "@legendapp/list/react-native";
import type { NewsCategory } from "@news-spend-media/payload/types";
import { useNavigation } from "@react-navigation/native";
import { useInfiniteQuery } from "@tanstack/react-query";
import { SearchField } from "heroui-native/search-field";
import { Separator } from "heroui-native/separator";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Keyboard, Pressable, ScrollView, View } from "react-native";
import { useMMKVObject } from "react-native-mmkv";

import { Icon } from "#/components/heroui/icon";
import { Text } from "#/components/heroui/text";
import NewsItem from "#/components/News/NewsItem";
import NewsItemPlaceholder from "#/components/News/NewsItemPlaceholder";
import {
  CaretRightIcon,
  ClockCounterClockwiseIcon,
  XCircleIcon,
} from "#/lib/icons";
import { orpc, type RouterOutputs } from "#/lib/orpc";
import { useSafeBack } from "#/navigation/useSafeBack";
import {
  addRecentSearch,
  RECENT_SEARCHES_KEY,
  removeRecentSearch,
} from "./recent-searches";
import {
  isSearchableQuery,
  normalizeSearchQuery,
  SEARCH_DEBOUNCE_MS,
} from "./search-query";

type CategoryOption = { id: string; title: string };
type NewsDoc = RouterOutputs["news"]["home"]["docs"][number];

const categoryOptionsOf = (
  categories: NewsCategory["items"]
): CategoryOption[] =>
  (categories ?? []).flatMap(({ category }) => {
    if (!category) {
      return [];
    }
    return typeof category === "string"
      ? [{ id: category, title: category }]
      : [{ id: category.id, title: category.title }];
  });

function SearchHeader({
  query,
  onChangeQuery,
  onSubmit,
  onCancel,
}: {
  query: string;
  onChangeQuery: (query: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  return (
    <View className="flex-row items-center gap-2 bg-s-75 px-3 pt-safe pb-2">
      {/* heroui-native SearchField: icon placement, padding and the clear
          button's visibility come from the component. Restyled as the white
          pill on the navy header. */}
      <SearchField className="flex-1" onChange={onChangeQuery} value={query}>
        <SearchField.Group>
          <SearchField.SearchIcon iconProps={{ color: "#737373", size: 18 }} />
          <SearchField.Input
            accessibilityLabel="Search news"
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            className="h-[42px] rounded-full border-0 bg-surface text-[16px] text-foreground"
            onSubmitEditing={onSubmit}
            placeholder="Search news"
          />
          <SearchField.ClearButton
            accessibilityLabel="Clear search"
            iconProps={{ color: "#737373" }}
          />
        </SearchField.Group>
      </SearchField>
      <Pressable
        accessibilityLabel="Cancel search"
        accessibilityRole="button"
        className="min-h-10 justify-center"
        hitSlop={8}
        onPress={onCancel}
      >
        <Text className="font-semibold text-base text-p-500">Cancel</Text>
      </Pressable>
    </View>
  );
}

function CategoryChips({
  categories,
  selected,
  onSelect,
}: {
  categories: CategoryOption[];
  selected: string | undefined;
  onSelect: (category: string | undefined) => void;
}) {
  const chips: Array<{ id: string | undefined; title: string }> = [
    { id: undefined, title: "All" },
    ...categories,
  ];

  return (
    // A fixed-height row. Left to size itself, this horizontal ScrollView took
    // the column's free height and stretched every chip into a tall pill
    // (flexGrow 0 on the ScrollView alone did not stop it on device).
    <View style={{ height: 56 }}>
      <ScrollView
        contentContainerClassName="items-center gap-2 px-4"
        horizontal
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
      >
        {chips.map(({ id, title }) => {
          const active = selected === id;

          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              className={
                active
                  ? "rounded-full bg-accent px-4 py-1.5"
                  : "rounded-full border border-separator bg-surface px-4 py-1.5"
              }
              key={id ?? "all"}
              onPress={() => onSelect(id)}
            >
              <Text
                className={
                  active
                    ? "font-semibold text-accent-foreground text-sm"
                    : "font-semibold text-muted text-sm"
                }
              >
                {title}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

function RecentSearches({
  recent,
  onSelect,
  onRemove,
  onClear,
}: {
  recent: string[];
  onSelect: (query: string) => void;
  onRemove: (query: string) => void;
  onClear: () => void;
}) {
  if (recent.length === 0) {
    return null;
  }

  return (
    <View className="px-4 pt-4">
      <View className="flex-row items-center justify-between">
        <Text className="font-semibold text-gray-500 text-xs uppercase tracking-wide">
          Recent searches
        </Text>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={onClear}>
          <Text className="font-semibold text-p-500 text-sm">Clear</Text>
        </Pressable>
      </View>
      {recent.map((item) => (
        <View
          className="flex-row items-center gap-3 border-gray-100 border-b py-3"
          key={item}
        >
          <Pressable
            accessibilityLabel={`Search for ${item}`}
            accessibilityRole="button"
            className="flex-1 flex-row items-center gap-3"
            onPress={() => onSelect(item)}
          >
            <Icon color="#737373" name={ClockCounterClockwiseIcon} size={18} />
            <Text className="flex-1 text-base">{item}</Text>
          </Pressable>
          <Pressable
            accessibilityLabel={`Remove ${item} from recent searches`}
            accessibilityRole="button"
            hitSlop={10}
            onPress={() => onRemove(item)}
          >
            <Icon color="#9CA3AF" name={XCircleIcon} size={18} />
          </Pressable>
        </View>
      ))}
    </View>
  );
}

function BrowseCategories({
  categories,
  onSelect,
}: {
  categories: CategoryOption[];
  onSelect: (category: CategoryOption) => void;
}) {
  if (categories.length === 0) {
    return null;
  }

  return (
    <View className="px-4 pt-6">
      <Text className="mb-3 font-semibold text-gray-500 text-xs uppercase tracking-wide">
        Browse categories
      </Text>
      <View className="flex-row flex-wrap gap-2">
        {categories.map((category) => (
          <Pressable
            accessibilityRole="button"
            className="h-[52px] w-[48%] flex-row items-center justify-between rounded-lg bg-accent px-4"
            key={category.id}
            onPress={() => onSelect(category)}
          >
            <Text
              className="flex-1 font-bold text-accent-foreground"
              numberOfLines={1}
            >
              {category.title}
            </Text>
            <Icon className="text-foreground" name={CaretRightIcon} size={16} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

// LegendList passes `leadingItem` to the separator; Separator takes no such
// prop, so wrap it rather than hand the component straight through.
const ListSeparator = () => <Separator />;

const SKELETON_ROWS = ["a", "b", "c", "d", "e"] as const;

/** Five placeholder rows shaped like the result rows (NewsItem, latest). */
function SearchResultsSkeleton() {
  return (
    <View
      accessibilityLabel="Loading results"
      accessibilityRole="progressbar"
      className="pt-1"
    >
      {SKELETON_ROWS.map((key) => (
        <View className="px-4 py-2" key={key}>
          <NewsItemPlaceholder instantExit latest show />
        </View>
      ))}
    </View>
  );
}

export default function SearchScreen() {
  const goBack = useSafeBack();
  // The home stack's navigation (v8: useNavigation takes this screen's name),
  // so navigate("NewsHome", …) is typed and stays inside the stack.
  const navigation = useNavigation("Search");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [category, setCategory] = useState<string | undefined>();
  const [recentSearches, setRecentSearches] =
    useMMKVObject<string[]>(RECENT_SEARCHES_KEY);
  const recent = recentSearches ?? [];
  const [categories] = useMMKVObject<NewsCategory["items"]>("CATEGORIES");
  const categoryOptions = useMemo(
    () => categoryOptionsOf(categories),
    [categories]
  );

  useEffect(() => {
    const timer = setTimeout(
      () => setDebouncedQuery(query),
      SEARCH_DEBOUNCE_MS
    );
    return () => clearTimeout(timer);
  }, [query]);

  const activeQuery = normalizeSearchQuery(debouncedQuery);
  const searchEnabled = isSearchableQuery(activeQuery);
  // What's in the field now, before the debounce catches up. The results view
  // opens as soon as this is searchable, and shows the skeleton until results
  // for exactly this text arrive, so stale results never sit under new text.
  const typedQuery = normalizeSearchQuery(query);
  const showResults = isSearchableQuery(typedQuery);

  const saveRecent = useCallback(
    (value: string) => {
      setRecentSearches(addRecentSearch(recent, value));
    },
    [recent, setRecentSearches]
  );

  const queryOptions = orpc.news.search.infiniteOptions({
    input: (pageParam: number | undefined) => ({
      q: activeQuery,
      category,
      limit: 20,
      page: pageParam ?? 1,
    }),
    initialPageParam: undefined,
    getNextPageParam: (lastPage) => lastPage?.nextPage ?? undefined,
    enabled: searchEnabled,
  });

  const {
    data,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isPending,
    refetch,
  } = useInfiniteQuery(queryOptions);

  const docs = useMemo(
    () => (data?.pages.flatMap((page) => page.docs) ?? []) as NewsDoc[],
    [data]
  );
  const totalDocs = data?.pages[0]?.totalDocs ?? 0;
  const loading = typedQuery !== activeQuery || isPending;

  const onSubmit = () => {
    if (isSearchableQuery(query)) {
      saveRecent(query);
      Keyboard.dismiss();
    }
  };

  const onSelectCategory = (selected: string | undefined) => {
    setCategory(selected);
  };

  // A tile opens that category's tab on Home. Searching titles for the
  // category's own name would miss almost every article in it.
  const onBrowseCategory = (option: CategoryOption) => {
    navigation.navigate("NewsHome", { category: option.id });
  };

  const onEndReached = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) {
      fetchNextPage();
    }
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const renderItem = useCallback(
    ({ item }: LegendListRenderItemProps<NewsDoc>) => (
      <View className="px-4 py-2">
        <NewsItem latest news={item} onOpen={() => saveRecent(activeQuery)} />
      </View>
    ),
    [activeQuery, saveRecent]
  );

  return (
    <View className="flex-1 bg-background">
      <SearchHeader
        onCancel={goBack}
        onChangeQuery={setQuery}
        onSubmit={onSubmit}
        query={query}
      />

      {showResults ? (
        <View className="flex-1">
          <CategoryChips
            categories={categoryOptions}
            onSelect={onSelectCategory}
            selected={category}
          />

          {loading ? (
            <SearchResultsSkeleton />
          ) : error ? (
            <View className="flex-1 items-center justify-center gap-3 px-6">
              <Text className="text-center font-semibold text-base">
                Search isn&apos;t working right now
              </Text>
              <Pressable
                accessibilityRole="button"
                className="rounded-full bg-accent px-5 py-2"
                onPress={() => refetch()}
              >
                <Text className="font-semibold text-accent-foreground">
                  Retry
                </Text>
              </Pressable>
            </View>
          ) : (
            <>
              <Text className="px-4 pb-1 text-gray-500 text-sm">{`${totalDocs} results for “${activeQuery}”`}</Text>
              <LegendList
                contentContainerStyle={{ paddingBottom: 24 }}
                data={docs}
                ItemSeparatorComponent={ListSeparator}
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                keyExtractor={(item) => item.id}
                ListEmptyComponent={
                  <View className="items-center gap-1 px-6 pt-12">
                    <Text className="text-center font-semibold text-base">
                      {`No results for “${activeQuery}”`}
                    </Text>
                    <Text className="text-center text-gray-500 text-sm">
                      Try a different word.
                    </Text>
                  </View>
                }
                onEndReached={onEndReached}
                onEndReachedThreshold={0.5}
                renderItem={renderItem}
                showsVerticalScrollIndicator={false}
              />
            </>
          )}
        </View>
      ) : (
        <ScrollView
          contentContainerClassName="pb-6"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <RecentSearches
            onClear={() => setRecentSearches([])}
            onRemove={(item) =>
              setRecentSearches(removeRecentSearch(recent, item))
            }
            onSelect={(item) => {
              setQuery(item);
              saveRecent(item);
            }}
            recent={recent}
          />
          <BrowseCategories
            categories={categoryOptions}
            onSelect={onBrowseCategory}
          />
        </ScrollView>
      )}
    </View>
  );
}

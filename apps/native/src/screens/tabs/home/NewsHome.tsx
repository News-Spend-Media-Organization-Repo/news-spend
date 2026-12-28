import type { LegendListRef } from "@legendapp/list/react-native";
import type { NewsCategory } from "@news-spend-media/payload/types";
import {
  type StaticScreenProps,
  useIsFocused,
  useNavigation,
  useScrollToTop,
} from "@react-navigation/native";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, useWindowDimensions, View } from "react-native";
import { useMMKVObject } from "react-native-mmkv";
import {
  type Route,
  TabBar,
  TabBarIndicator,
  TabView,
} from "react-native-tab-view";

import Latest from "#/components/News/categories/Latest";
import NewsCategoryComponent from "#/components/News/categories/NewsCategory";
import { useLoyalReviewPrompt } from "#/lib/reviewPrompt/useLoyalReviewPrompt";
import { useHomeHeader } from "#/navigation/useHomeHeader";
import { onHomeTabRepeatPress } from "#/state/home-tab-repeat-press";
import { setTabName } from "#/state/route-state";

/** White at 70% over the navy bar: 8.5 to 1, where grey was 4.1. */
const QUIET_TAB = "#b3bdc5";
/** Around each label, so a tab is easy to hit. */
const TAB_PADDING = 4;
/** The tab bar's own space around a label. */
const LABEL_MARGIN = 4;
/** Puts the first label on the same 16 margin as the page. */
const BAR_PADDING = 16 - TAB_PADDING - LABEL_MARGIN;

type NewsHomeParams =
  | {
      /** Open on this category's tab (its id), e.g. from Search's category grid. */
      category?: string;
    }
  | undefined;

export default function NewsHome({ route }: StaticScreenProps<NewsHomeParams>) {
  // Asks an engaged reader for a review when they come back to Home.
  useLoyalReviewPrompt();
  useHomeHeader();

  /**
   * The stack header above this screen is always navy, so the bar is always
   * light. Declared here rather than in the navigator options: on iOS a mounted
   * `expo-status-bar` from any other tab outranks `statusBarStyle`, and tabs
   * stay mounted. Gated on focus so it stops fighting them when Home is not on
   * screen.
   */
  const isFocused = useIsFocused();

  const [index, setIndex] = useState(0);
  const layout = useWindowDimensions();

  const [categories] = useMMKVObject<NewsCategory["items"]>("CATEGORIES");

  const routes = useMemo<Route[]>(
    () => [
      { key: "latest", title: "Latest" },
      ...(categories ?? []).map(
        (item, key): Route => ({
          key:
            typeof item.category === "string"
              ? item.category
              : (item.category?.id ??
                item.category?.title ??
                `category-${key}`),
          title:
            typeof item.category === "string"
              ? item.category
              : item.category?.title,
        })
      ),
    ],
    [categories]
  );

  // A category handed in through params (Search's "Browse categories") selects
  // its tab once, then the param is cleared so a later visit to Home doesn't
  // jump back to it.
  const navigation = useNavigation();
  const requestedCategory = route.params?.category;
  useEffect(() => {
    if (!requestedCategory) {
      return;
    }
    const target = routes.findIndex((r) => r.key === requestedCategory);
    if (target >= 0) {
      setIndex(target);
      setTabName(routes[target].key);
    }
    navigation.setParams({ category: undefined });
  }, [requestedCategory, routes, navigation]);

  // Create refs object for all lists
  const listRefs = useRef<Record<string, LegendListRef>>({});

  // Ref for the active list that will work with useScrollToTop
  const activeListRef = useRef<LegendListRef>(null);

  // Update active ref when index changes
  useEffect(() => {
    activeListRef.current = listRefs.current[routes[index].key];
  }, [index, routes]);

  useScrollToTop(activeListRef);

  // Pressing Home while already on it scrolls the current feed to the top.
  // The native tab bar can't do this itself; see home-tab-repeat-press.
  useEffect(
    () =>
      onHomeTabRepeatPress(() => {
        if (!navigation.isFocused()) {
          return;
        }
        activeListRef.current?.scrollToOffset({ offset: 0, animated: true });
      }),
    [navigation]
  );

  const createSetRef = useCallback(
    (routeKey: string) => (ref: LegendListRef | null) => {
      if (ref) {
        listRefs.current[routeKey] = ref;
        if (routes[index].key === routeKey) {
          activeListRef.current = ref;
        }
      }
    },
    [index, routes]
  );

  const renderScene = useCallback(
    ({ route }: { route: Route }) => {
      const isActiveTab = routes[index]?.key === route.key;
      switch (route.key) {
        case "latest":
          return (
            <Latest isActiveTab={isActiveTab} ref={createSetRef("latest")} />
          );
        default:
          return (
            <NewsCategoryComponent
              isActiveTab={isActiveTab}
              ref={createSetRef(route.key)}
              route={route.key}
            />
          );
      }
    },
    [createSetRef, index, routes]
  );

  const onIndexChange = useCallback(
    (newIndex: number) => {
      setIndex(newIndex);
      setTabName(routes[newIndex].key);
    },
    [routes]
  );

  const renderTabBar = useCallback(
    (props: any) => (
      <TabBar
        {...props}
        bounces
        contentContainerStyle={{ paddingHorizontal: BAR_PADDING }}
        inactiveColor={QUIET_TAB}
        indicatorStyle={{
          backgroundColor: "#D97706",
        }}
        pressColor="transparent"
        renderIndicator={(indicatorProps) => {
          const width =
            indicatorProps.getTabWidth(index) -
            (TAB_PADDING + LABEL_MARGIN) * 2;
          return <TabBarIndicator {...indicatorProps} width={width} />;
        }}
        scrollEnabled
        style={{
          backgroundColor: "#00223d",
          height: 35,
        }}
        tabStyle={{
          width: "auto",
          paddingHorizontal: TAB_PADDING,
          paddingVertical: 0,
        }}
      />
    ),
    [index]
  );

  return (
    <>
      {isFocused && <StatusBar style="dark" />}
      <TabView
        commonOptions={{
          labelStyle: {
            color: "#111827",
            fontSize: 14,
            fontFamily: "Inter-SemiBold",
            textTransform: "capitalize",
          },
          sceneStyle: {
            backgroundColor: "white",
          },
        }}
        initialLayout={{ width: layout.width, height: 0 }}
        lazy
        navigationState={{ index, routes }}
        onIndexChange={onIndexChange}
        pagerStyle={{ zIndex: -3 }}
        renderLazyPlaceholder={() => (
          <View className="flex-1 items-center justify-center bg-background">
            <ActivityIndicator />
          </View>
        )}
        renderScene={renderScene}
        renderTabBar={renderTabBar}
        style={{ zIndex: -3 }}
        swipeEnabled
      />
    </>
  );
}

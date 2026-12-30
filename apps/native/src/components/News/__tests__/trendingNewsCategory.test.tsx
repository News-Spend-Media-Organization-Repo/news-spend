import type { News } from "@news-spend-media/payload/types";
import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";

const mockListProps: {
  current: { viewabilityConfigCallbackPairs?: unknown } | null;
} = { current: null };

jest.mock("@legendapp/list/react-native", () => {
  const { View } = require("react-native");
  return {
    LegendList: ({
      data,
      renderItem,
      viewabilityConfigCallbackPairs,
    }: {
      data: News[];
      renderItem: (props: { item: News; index: number }) => ReactNode;
      viewabilityConfigCallbackPairs?: unknown;
    }) => {
      mockListProps.current = { viewabilityConfigCallbackPairs };
      return (
        <View>
          {data.map((item, index) => (
            <View key={item.id}>{renderItem({ item, index })}</View>
          ))}
        </View>
      );
    },
  };
});
const mockNavigate = jest.fn();

jest.mock("@react-navigation/native", () => ({
  useIsFocused: () => false,
  useNavigation: () => ({ navigate: mockNavigate }),
}));
jest.mock("react-native-gesture-handler", () => ({
  ScrollView: require("react-native").ScrollView,
}));
jest.mock("#/hooks/news/useImpressionViewability", () => ({
  useImpressionViewability: () => [],
}));
jest.mock("#/hooks/useMovesByItself", () => ({
  useMovesByItself: () => false,
}));
jest.mock("#/utils/getImageData", () => ({
  getImageData: () => ({ url: null, fallbackUrl: null, blurhash: null }),
}));
jest.mock("../../SizedImage", () => ({ SizedImage: () => null }));
jest.mock("../BigStory", () => ({ ABOVE_CENTRE: "center" }));
jest.mock("../useOpenStory", () => ({ useOpenStory: () => jest.fn() }));

import TrendingNews from "../TrendingNews";

const story = (overrides: Partial<News> = {}) =>
  ({
    id: "trending-1",
    title: "A technology headline",
    category: { id: "technology", title: "Technology" },
    createdAt: "2026-01-01T10:00:00.000Z",
    publishedAt: "2026-01-01T10:00:00.000Z",
    points: 4,
    ...overrides,
  }) as News;

const publisherStory = {
  id: "publisher-live-1",
  source: "Sahara Reporters",
  title: "A live Nigerian headline",
  summary: "A short publisher-provided update.",
  url: "https://saharareporters.com/story/live-1",
  publishedAt: "2026-12-30T08:00:00.000Z",
  imageUrl: null,
};

it("shows the CMS category beneath a trending story title", async () => {
  await render(<TrendingNews news={[story()]} />);

  expect(screen.getByText("A technology headline")).toBeTruthy();
  expect(screen.getByText("Technology")).toBeTruthy();
});

it("does not invent a category when the CMS relation is missing", async () => {
  await render(<TrendingNews news={[story({ category: undefined })]} />);

  expect(screen.getByText("A technology headline")).toBeTruthy();
  expect(screen.queryByText("Nigeria")).toBeNull();
  expect(screen.queryByText("Finance")).toBeNull();
  expect(screen.queryByText("Security")).toBeNull();
});

it("uses live publisher stories as the sliding fallback", async () => {
  mockNavigate.mockClear();
  mockListProps.current = null;
  await render(<TrendingNews news={[]} publisherStories={[publisherStory]} />);

  expect(mockListProps.current?.viewabilityConfigCallbackPairs).toBeUndefined();
  expect(screen.getByText("A live Nigerian headline")).toBeTruthy();
  expect(screen.getByText("Sahara Reporters")).toBeTruthy();
  expect(screen.getByText("Read inside NewsSpend")).toBeTruthy();
  fireEvent.press(
    screen.getByLabelText("Open A live Nigerian headline from Sahara Reporters")
  );
  expect(mockNavigate).toHaveBeenCalledWith("InAppBrowser", {
    url: "https://saharareporters.com/story/live-1",
    title: "A live Nigerian headline",
    confirmOnLeave: false,
  });
});

it("keeps CMS stories first when they are available", async () => {
  await render(
    <TrendingNews news={[story()]} publisherStories={[publisherStory]} />
  );

  expect(screen.getByText("A technology headline")).toBeTruthy();
  expect(screen.getByText("Technology")).toBeTruthy();
  expect(screen.queryByText("A live Nigerian headline")).toBeNull();
});

it("shows an honest empty state when neither source has stories", async () => {
  await render(<TrendingNews news={[]} publisherStories={[]} />);

  expect(
    screen.getByText("No current headlines are available. Check back shortly.")
  ).toBeTruthy();
});

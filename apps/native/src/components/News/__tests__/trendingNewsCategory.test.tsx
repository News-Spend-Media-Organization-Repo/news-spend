import type { News } from "@news-spend-media/payload/types";
import { render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";

jest.mock("@legendapp/list/react-native", () => {
  const { View } = require("react-native");
  return {
    LegendList: ({
      data,
      renderItem,
    }: {
      data: News[];
      renderItem: (props: { item: News; index: number }) => ReactNode;
    }) => (
      <View>
        {data.map((item, index) => (
          <View key={item.id}>{renderItem({ item, index })}</View>
        ))}
      </View>
    ),
  };
});
jest.mock("@react-navigation/native", () => ({ useIsFocused: () => false }));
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

import { act, render } from "@testing-library/react-native";
import { AccessibilityInfo } from "react-native";

const mockScrollToOffset = jest.fn();
jest.mock("@legendapp/list/react-native", () => {
  const React = require("react");
  return {
    LegendList: ({ ref }: { ref: React.Ref<unknown> }) => {
      React.useImperativeHandle(ref, () => ({
        scrollToOffset: mockScrollToOffset,
      }));
      return null;
    },
  };
});
jest.mock("@react-navigation/native", () => ({ useIsFocused: () => true }));
jest.mock("react-native-gesture-handler", () => ({
  ScrollView: require("react-native").ScrollView,
}));
jest.mock("#/hooks/news/useImpressionViewability", () => ({
  useImpressionViewability: () => [],
}));
jest.mock("../../SizedImage", () => ({ SizedImage: () => null }));
jest.mock("../BigStory", () => ({ ABOVE_CENTRE: "center" }));
jest.mock("../useOpenStory", () => ({ useOpenStory: () => jest.fn() }));

import TrendingNews from "../TrendingNews";
import { TRENDING_AUTO_ADVANCE_MS } from "../trendingCarousel";

const news = [{ id: "a" }, { id: "b" }, { id: "c" }] as never;

const listeners: Record<string, (on: boolean) => void> = {};

const show = async (settings: { motion: boolean; reader: boolean }) => {
  jest
    .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
    .mockResolvedValue(settings.motion);
  jest
    .spyOn(AccessibilityInfo, "isScreenReaderEnabled")
    .mockResolvedValue(settings.reader);
  jest.spyOn(AccessibilityInfo, "addEventListener").mockImplementation(((
    event: string,
    listener: (on: boolean) => void
  ) => {
    listeners[event] = listener;
    return { remove: jest.fn() };
  }) as never);
  await render(<TrendingNews news={news} />);
  await act(async () => {
    await Promise.resolve();
  });
};

const wait = () =>
  act(async () => {
    jest.advanceTimersByTime(TRENDING_AUTO_ADVANCE_MS + 10);
  });

describe("Trending moving by itself", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockScrollToOffset.mockClear();
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("slides for most readers", async () => {
    await show({ motion: false, reader: false });
    await wait();
    expect(mockScrollToOffset).toHaveBeenCalledTimes(1);
  });

  it("stays still when the phone asks for less motion", async () => {
    await show({ motion: true, reader: false });
    await wait();
    expect(mockScrollToOffset).not.toHaveBeenCalled();
  });

  it("stays still for a screen reader", async () => {
    await show({ motion: false, reader: true });
    await wait();
    expect(mockScrollToOffset).not.toHaveBeenCalled();
  });

  it("stops as soon as the setting is turned on", async () => {
    await show({ motion: false, reader: false });
    await act(async () => listeners.reduceMotionChanged?.(true));
    await wait();
    expect(mockScrollToOffset).not.toHaveBeenCalled();
  });
});

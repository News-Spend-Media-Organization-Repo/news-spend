import { onlineManager } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";

const mockRefresh = jest.fn();
jest.mock("@react-native-community/netinfo", () => ({
  __esModule: true,
  default: { refresh: () => mockRefresh() },
}));
jest.mock("#/components/heroui/button", () => {
  const { Pressable, Text } = require("react-native");
  const Button = (props: Record<string, unknown>) => (
    <Pressable accessibilityRole="button" {...props} />
  );
  Button.Label = Text;
  return { Button };
});
jest.mock("../../heroui/text", () => ({ Text: require("react-native").Text }));

import { FeedMessage } from "../FeedMessage";

const onRetry = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  onlineManager.setOnline(true);
  mockRefresh.mockResolvedValue({ isConnected: true });
});

describe("FeedMessage", () => {
  it.each([
    ["a request is waiting for the connection", false],
    ["a request went out before the app knew", true],
  ])("says when the phone is offline and %s", async (_when, isError) => {
    onlineManager.setOnline(false);
    await render(<FeedMessage isError={isError} onRetry={onRetry} />);
    expect(screen.getByText("You're offline")).toBeTruthy();
    expect(screen.getByText("Try again")).toBeTruthy();
  });

  it("says when the news could not be loaded", async () => {
    await render(<FeedMessage isError onRetry={onRetry} />);
    expect(screen.getByText("Couldn't load the news")).toBeTruthy();
  });

  it("checks the connection again before asking for the news", async () => {
    await render(<FeedMessage isError onRetry={onRetry} />);
    await fireEvent.press(screen.getByRole("button"));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("still asks for the news when the connection check fails", async () => {
    mockRefresh.mockRejectedValue(new Error("no answer"));
    await render(<FeedMessage isError onRetry={onRetry} />);
    await fireEvent.press(screen.getByRole("button"));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("offers no retry for a category with nothing in it", async () => {
    await render(<FeedMessage isError={false} onRetry={onRetry} />);
    expect(screen.getByText("No stories here yet")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

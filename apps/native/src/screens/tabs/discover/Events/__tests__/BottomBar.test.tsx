import { render, screen } from "@testing-library/react-native";
import { Platform, StyleSheet, Text } from "react-native";

import { BottomBar } from "../BottomBar";

const mockInsets = { top: 0, right: 0, bottom: 0, left: 0 };

jest.mock("#/state/route-state", () => ({
  useTabBarHeight: () =>
    require("react-native").Platform.OS === "ios" ? 83 : 80,
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => mockInsets,
}));

describe("BottomBar", () => {
  const { OS } = Platform;

  afterEach(() => {
    Platform.OS = OS;
  });

  // The native tab bar is drawn over the screen on both platforms, so without
  // this room the button is on the page but nobody can see or press it.
  it.each([
    // The iOS height already counts the home indicator.
    ["ios", 34, 83 + 8],
    ["android", 15, 80 + 15 + 8],
    ["android", 48, 80 + 48 + 8],
  ] as const)("clears the tab bar on %s with a %i point system inset", async (os, bottom, expected) => {
    Platform.OS = os;
    mockInsets.bottom = bottom;

    await render(
      <BottomBar summary={null}>
        <Text>Get tickets</Text>
      </BottomBar>
    );

    const { style } = screen.getByTestId("bottom-bar").props;
    expect(StyleSheet.flatten(style).paddingBottom).toBe(expected);
  });
});

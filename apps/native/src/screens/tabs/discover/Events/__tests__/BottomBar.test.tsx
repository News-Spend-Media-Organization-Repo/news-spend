import { render, screen } from "@testing-library/react-native";
import { StyleSheet, Text } from "react-native";

import { BottomBar } from "../BottomBar";

const mockInsets = { top: 0, right: 0, bottom: 0, left: 0 };

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => mockInsets,
}));

describe("BottomBar", () => {
  // These screens open over the tabs. Only the phone's own bar (the home
  // indicator, or Android's gesture or button strip) needs room; space for a
  // tab bar would leave a gap under the button.
  it.each([
    0, 15, 34, 48,
  ])("leaves room for a %i point system inset and no tab bar", async (bottom) => {
    mockInsets.bottom = bottom;

    await render(
      <BottomBar summary={null}>
        <Text>Get tickets</Text>
      </BottomBar>
    );

    const { style } = screen.getByTestId("bottom-bar").props;
    expect(StyleSheet.flatten(style).paddingBottom).toBe(bottom + 8);
  });
});

import { NavigationContext } from "@react-navigation/core";
import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { Platform } from "react-native";

jest.mock("#/components/heroui/icon", () => ({ Icon: () => null }));
jest.mock("#/components/heroui/text", () => ({
  Text: require("react-native").Text,
}));

import { useHeaderAction, useHeaderButtons } from "../useHeaderAction";

const setOptions = jest.fn();
const navigation = { setOptions } as never;

function Rules({ onPress, label }: { onPress: () => void; label?: string }) {
  useHeaderAction(label ? { label, onPress } : null);
  return null;
}

const tree = (onPress: () => void, label?: string) => (
  <NavigationContext.Provider value={navigation}>
    <Rules label={label} onPress={onPress} />
  </NavigationContext.Provider>
);

describe("useHeaderAction", () => {
  beforeEach(() => setOptions.mockClear());

  describe("on iOS", () => {
    beforeEach(() => jest.replaceProperty(Platform, "OS", "ios"));
    afterEach(() => jest.restoreAllMocks());

    const items = () =>
      setOptions.mock.calls.at(-1)?.[0].unstable_headerRightItems();

    it("gives the header a native button", async () => {
      const onPress = jest.fn();
      await render(tree(onPress, "Rules"));

      expect(items()).toEqual([
        expect.objectContaining({ type: "button", label: "Rules" }),
      ]);
      items()[0].onPress();
      expect(onPress).toHaveBeenCalledTimes(1);
    });

    it("runs the latest press without updating the header again", async () => {
      const first = jest.fn();
      const latest = jest.fn();
      const { rerender } = await render(tree(first, "Rules"));
      await rerender(tree(latest, "Rules"));

      expect(setOptions).toHaveBeenCalledTimes(1);
      items()[0].onPress();
      expect(first).not.toHaveBeenCalled();
      expect(latest).toHaveBeenCalledTimes(1);
    });

    it("leaves the space empty without an action", async () => {
      await render(tree(jest.fn()));

      expect(items()).toEqual([]);
    });
  });

  it("gives Android a labelled button", async () => {
    jest.replaceProperty(Platform, "OS", "android");
    const onPress = jest.fn();
    await render(tree(onPress, "Rules"));
    jest.restoreAllMocks();

    await render(setOptions.mock.calls[0]?.[0].headerRight() as ReactElement);
    await fireEvent.press(screen.getByRole("button", { name: "Rules" }));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("shows a count, up to 9+, and none at zero", async () => {
    const Bell = ({ badge }: { badge: number }) => {
      useHeaderButtons({
        right: [{ label: "Notifications", badge, onPress: jest.fn() }],
      });
      return null;
    };
    const bell = (badge: number) => (
      <NavigationContext.Provider value={navigation}>
        <Bell badge={badge} />
      </NavigationContext.Provider>
    );
    const shown = () =>
      setOptions.mock.calls.at(-1)?.[0].unstable_headerRightItems()[0].badge
        ?.value;

    const { rerender } = await render(bell(0));
    expect(shown()).toBeUndefined();
    await rerender(bell(3));
    expect(shown()).toBe("3");
    await rerender(bell(12));
    expect(shown()).toBe("9+");
  });

  it.each([
    "ios",
    "android",
  ] as const)("replaces Back with buttons on the left on %s", async (os) => {
    const { Platform } = require("react-native");
    jest.replaceProperty(Platform, "OS", os);
    const Browser = () => {
      useHeaderButtons({ left: [{ label: "Close", onPress: jest.fn() }] });
      return null;
    };
    await render(
      <NavigationContext.Provider value={navigation}>
        <Browser />
      </NavigationContext.Provider>
    );

    expect(setOptions).toHaveBeenCalledTimes(1);
    expect(setOptions.mock.calls[0]?.[0]).toMatchObject({
      headerBackVisible: false,
    });
    jest.restoreAllMocks();
  });
});

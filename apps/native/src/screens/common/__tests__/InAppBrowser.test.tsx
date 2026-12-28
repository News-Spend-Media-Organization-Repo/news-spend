import { NavigationContext } from "@react-navigation/core";
import { act, render } from "@testing-library/react-native";

const mockGoBack = jest.fn();
const mockWebViewGoBack = jest.fn();
let mockNavigate: (state: object) => void;
let mockInset: string;
let mockEdges: string[];

jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ goBack: mockGoBack, dispatch: jest.fn() }),
  usePreventRemove: jest.fn(),
}));
jest.mock("react-native-webview", () => {
  const { useImperativeHandle } = require("react");
  return {
    __esModule: true,
    default: ({
      ref,
      onNavigationStateChange,
      contentInsetAdjustmentBehavior,
    }: {
      ref: React.Ref<unknown>;
      onNavigationStateChange: (state: object) => void;
      contentInsetAdjustmentBehavior: string;
    }) => {
      mockInset = contentInsetAdjustmentBehavior;
      mockNavigate = onNavigationStateChange;
      useImperativeHandle(ref, () => ({ goBack: mockWebViewGoBack }));
      return null;
    },
  };
});
jest.mock("expo-screen-orientation", () => ({
  lockAsync: jest.fn(),
  unlockAsync: jest.fn(),
  OrientationLock: {},
}));
jest.mock("expo-clipboard", () => ({}));
jest.mock("react-native-share", () => ({}));
jest.mock("heroui-native/bottom-sheet", () => {
  const Sheet = () => null;
  return { BottomSheet: Object.assign(Sheet, { Portal: Sheet }) };
});
jest.mock("heroui-native/pressable-feedback", () => ({}));
jest.mock("#/components/heroui/screen", () => ({
  Screen: ({
    children,
    safeAreaEdges,
  }: {
    children: React.ReactNode;
    safeAreaEdges: string[];
  }) => {
    mockEdges = safeAreaEdges;
    return children;
  },
}));
jest.mock("#/components/sheets/GameReportSheet", () => () => null);

import { Platform } from "react-native";
import InAppBrowser from "../InAppBrowser";

const setOptions = jest.fn();
const items = (side: "Left" | "Right") =>
  setOptions.mock.calls
    .map(([options]) => options[`unstable_header${side}Items`])
    .filter(Boolean)
    .at(-1)();
const labels = (side: "Left" | "Right") =>
  items(side).map((item: { label: string }) => item.label);

describe("in-app browser header", () => {
  it("goes back through the site, and can still close from any page", async () => {
    await render(
      <NavigationContext.Provider value={{ setOptions } as never}>
        <InAppBrowser
          route={{ params: { url: "https://example.com" } } as never}
        />
      </NavigationContext.Provider>
    );
    expect(labels("Left")).toEqual(["Close browser"]);
    expect(labels("Right")).toEqual(["Browser menu"]);

    await act(() =>
      mockNavigate({
        canGoBack: true,
        loading: false,
        url: "https://example.com/two",
      })
    );
    expect(labels("Left")).toEqual(["Go back"]);
    expect(labels("Right")).toEqual(["Close browser", "Browser menu"]);

    items("Left")[0].onPress();
    expect(mockWebViewGoBack).toHaveBeenCalledTimes(1);
    expect(mockGoBack).not.toHaveBeenCalled();

    items("Right")[0].onPress();
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });
});

describe("in-app browser page", () => {
  afterEach(() => jest.restoreAllMocks());

  it.each([
    ["ios", false, [], "automatic"],
    ["ios", true, [], "never"],
    ["android", false, ["bottom"], "never"],
    ["android", true, [], "never"],
  ] as const)("on %s, full-screen game %s, pads %j", async (os, hideHeader, edges, inset) => {
    jest.replaceProperty(Platform, "OS", os);
    await render(
      <InAppBrowser
        route={{ params: { url: "https://example.com", hideHeader } } as never}
      />
    );

    expect(mockEdges).toEqual(edges);
    expect(mockInset).toBe(inset);
  });
});

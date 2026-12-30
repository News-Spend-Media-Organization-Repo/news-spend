import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { fireEvent, render, screen } from "@testing-library/react-native";

jest.mock("#/lib/icons", () => ({}));
jest.mock("#/components/heroui/text", () => ({
  Text: require("react-native").Text,
}));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 20, left: 0 }),
}));
jest.mock("react-native-keyboard-controller", () => ({
  useKeyboardState: () => mockKeyboardOpen,
}));

import { tabBarState } from "#/state/route-state";
import { FloatingTabBar } from "../floating-tab-bar";

let mockKeyboardOpen = false;

const emit = jest.fn(() => ({ defaultPrevented: false }));
const dispatch = jest.fn();

const props = (index = 0, options: Record<string, object> = {}) => {
  const routes = ["Home", "Discover", "Shop", "Me", "More"].map((name) => ({
    key: `${name}-key`,
    name,
  }));
  return {
    state: { key: "tabs", index, routes },
    descriptors: Object.fromEntries(
      routes.map(({ key, name }) => [key, { options: options[name] ?? {} }])
    ),
    navigation: { emit, dispatch },
  } as unknown as BottomTabBarProps;
};

describe("floating tab bar", () => {
  beforeEach(() => {
    mockKeyboardOpen = false;
    jest.clearAllMocks();
  });

  it("labels every tab and marks the current one", async () => {
    await render(<FloatingTabBar {...props(1)} />);

    for (const name of ["Home", "Discover", "Shop", "Me"]) {
      expect(screen.getByText(name)).toBeTruthy();
    }
    expect(
      screen.getByRole("tab", { name: "Discover", selected: true })
    ).toBeTruthy();
    expect(
      screen.getByRole("tab", { name: "Home", selected: false })
    ).toBeTruthy();
  });

  it("opens another tab", async () => {
    await render(<FloatingTabBar {...props()} />);
    await fireEvent.press(screen.getByRole("tab", { name: "Shop" }));

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "NAVIGATE",
        target: "tabs",
        payload: expect.objectContaining({ name: "Shop" }),
      })
    );
  });

  it("asks the current tab to scroll to the top when pressed again", async () => {
    await render(<FloatingTabBar {...props()} />);
    await fireEvent.press(screen.getByRole("tab", { name: "Home" }));

    expect(dispatch).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith({
      type: "tabPress",
      target: "Home-key",
      canPreventDefault: true,
      data: { behavior: { scrollToTop: true, popToTop: true } },
    });
  });

  it("only reports the press for a tab that is a button", async () => {
    await render(
      <FloatingTabBar
        {...props(0, { Me: { tabBarSelectionEnabled: false } })}
      />
    );
    await fireEvent.press(screen.getByRole("tab", { name: "Me" }));

    expect(emit).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("opens the More sheet from the non-selectable More button", async () => {
    await render(
      <FloatingTabBar
        {...props(0, { More: { tabBarSelectionEnabled: false } })}
      />
    );
    await fireEvent.press(screen.getByRole("tab", { name: "More" }));

    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "NAVIGATE",
        payload: expect.objectContaining({ name: "MoreSheet" }),
      })
    );
    expect(emit).not.toHaveBeenCalled();
  });

  it("tells lists how much room to leave", async () => {
    await render(<FloatingTabBar {...props()} />);

    // 64 bar + 20 system bar + 8 gap
    expect(tabBarState.height).toBe(92);
  });

  it("gets out of the way of the keyboard", async () => {
    mockKeyboardOpen = true;
    await render(<FloatingTabBar {...props()} />);

    expect(screen.queryByRole("tab")).toBeNull();
  });
});

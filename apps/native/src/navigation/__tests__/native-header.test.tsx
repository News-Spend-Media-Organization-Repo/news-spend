import { NavigationContext } from "@react-navigation/core";
import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";

const mockGoBack = jest.fn();

jest.mock("#/navigation/useSafeBack", () => ({
  useSafeBack: () => mockGoBack,
}));
jest.mock("#/components/heroui/icon", () => ({ Icon: () => null }));
jest.mock("#/lib/icons", () => ({ ArrowLeftIcon: () => null }));

import { useHeaderTitle } from "#/hooks/useNavigationHeader";
import { nativeHeaderOptions } from "../native-header";

const headerLeft = (canGoBack: boolean) =>
  nativeHeaderOptions.headerLeft({ canGoBack, tintColor: "#fff" });

describe("native header", () => {
  it("leaves Back to the phone when there is a screen underneath", () => {
    expect(headerLeft(true)).toBeUndefined();
  });

  it("offers its own Back when a link opened the screen on its own", async () => {
    await render(headerLeft(false) as ReactElement);
    await fireEvent.press(screen.getByRole("button", { name: "Back" }));

    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it("changes the title once the screen knows it", async () => {
    const setOptions = jest.fn();
    const Titled = ({ title }: { title: string }) => {
      useHeaderTitle(title);
      return null;
    };
    const tree = (title: string) => (
      <NavigationContext.Provider value={{ setOptions } as never}>
        <Titled title={title} />
      </NavigationContext.Provider>
    );

    const { rerender } = await render(tree("Event"));
    await rerender(tree("Three-day food festival"));

    expect(setOptions.mock.calls).toEqual([
      [{ title: "Event" }],
      [{ title: "Three-day food festival" }],
    ]);
  });
});

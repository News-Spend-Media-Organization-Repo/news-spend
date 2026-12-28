import { NavigationContext } from "@react-navigation/core";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { Platform } from "react-native";
import { ArticleBack, articleHeaderOptions } from "../article-back";

const setOptions = jest.fn();
const navigation = { setOptions } as never;

const phone = (os: "ios" | "android", version: string | number) => {
  jest.replaceProperty(Platform, "OS", os as never);
  Object.defineProperty(Platform, "Version", {
    configurable: true,
    get: () => version,
  });
};

const show = (onPress: () => void) =>
  render(
    <NavigationContext.Provider value={navigation}>
      <ArticleBack onPress={onPress} />
    </NavigationContext.Provider>
  );

describe("Back on an article", () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());

  it("is a filled button in the phone's header from iOS 26", async () => {
    phone("ios", "26.1");
    const onPress = jest.fn();
    await show(onPress);

    expect(articleHeaderOptions()).toMatchObject({
      headerShown: true,
      headerTransparent: true,
    });
    expect(screen.queryByLabelText("Go back")).toBeNull();
    const [back] = setOptions.mock.calls[0]?.[0].unstable_headerLeftItems();
    expect(back).toMatchObject({ variant: "prominent", tintColor: "#00223D" });
    back.onPress();
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["ios", "18.5"],
    ["android", 36],
  ] as const)("is drawn over the photo on %s %s", async (os, version) => {
    phone(os, version);
    const onPress = jest.fn();
    await show(onPress);

    expect(articleHeaderOptions()).toEqual({ headerShown: false });
    await fireEvent.press(screen.getByLabelText("Go back"));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

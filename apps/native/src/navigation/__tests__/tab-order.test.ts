// The stacks and screens are heavy and irrelevant to the order, so stand them
// in with inert components.
jest.mock("../discover-stack", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("../home-stack", () => ({ __esModule: true, default: () => null }));
jest.mock("../settings-stack", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("../shop-stack", () => ({ __esModule: true, default: () => null }));
jest.mock("#/features/for-you/ForYouScreen", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("#/features/for-you/LiveScreen", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("#/features/tabs/more/MoreSheet", () => ({
  MoreTabPlaceholder: () => null,
}));
jest.mock("#/state/home-tab-repeat-press", () => ({
  emitHomeTabRepeatPress: () => undefined,
}));

const FLAG = "EXPO_PUBLIC_FOR_YOU_ENABLED";

function tabNames(flag: "0" | "1" | undefined) {
  const previous = process.env[FLAG];
  if (flag) {
    process.env[FLAG] = flag;
  } else {
    Reflect.deleteProperty(process.env, FLAG);
  }

  try {
    let names: string[] = [];
    jest.isolateModules(() => {
      const tabs = require("../tab-navigator").default as {
        config: { screens: Record<string, { if?: () => boolean }> };
      };
      // A screen with an `if` is registered only while it returns true.
      names = Object.entries(tabs.config.screens)
        .filter(([, screen]) => screen.if?.() ?? true)
        .map(([name]) => name);
    });
    return names;
  } finally {
    if (previous === undefined) {
      Reflect.deleteProperty(process.env, FLAG);
    } else {
      process.env[FLAG] = previous;
    }
  }
}

describe("tab order", () => {
  it("defaults to Home, Live, For You, Discover, More", () => {
    expect(tabNames(undefined)).toEqual([
      "Home",
      "Live",
      "ForYou",
      "Discover",
      "More",
    ]);
  });

  it("keeps Shop and Me as tabs only when explicitly disabled", () => {
    expect(tabNames("0")).toEqual(["Home", "Discover", "Shop", "Me"]);
  });
});

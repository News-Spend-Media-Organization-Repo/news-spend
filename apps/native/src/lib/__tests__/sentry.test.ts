import * as Sentry from "@sentry/react-native";
import { Platform } from "react-native";

import { initSentry, navigationIntegration } from "../sentry";

jest.mock("@sentry/react-native", () => ({
  init: jest.fn(),
  reactNavigationIntegration: jest.fn(() => ({ name: "ReactNavigation" })),
  setTag: jest.fn(),
}));
jest.mock("expo-updates", () => ({ updateId: null, channel: null }));

const init = Sentry.init as jest.Mock;
const globals = globalThis as unknown as { __DEV__: boolean };

describe("initSentry", () => {
  beforeEach(() => {
    init.mockClear();
    globals.__DEV__ = false;
  });

  afterEach(() => {
    globals.__DEV__ = true;
    jest.restoreAllMocks();
  });

  it.each([
    ["ios", true],
    ["android", true],
    ["web", false],
  ] as const)("on %s, sending events is %s", (os, enabled) => {
    jest.replaceProperty(Platform, "OS", os);

    initSentry();

    expect(init.mock.calls[0]?.[0].enabled).toBe(enabled);
    // The navigator registers with this on every platform once it is ready.
    expect(navigationIntegration).toBeDefined();
  });
});

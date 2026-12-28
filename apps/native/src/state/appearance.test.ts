jest.mock("uniwind", () => ({
  Uniwind: { setTheme: jest.fn() },
}));

jest.mock("#/utils/storage", () => ({
  storage: {
    getString: jest.fn(() => null),
    set: jest.fn(),
  },
}));

import { Uniwind } from "uniwind";
import { appearanceState, setDarkMode } from "./appearance";

const storageMock = jest.requireMock("#/utils/storage").storage as {
  getString: jest.Mock;
  set: jest.Mock;
};

beforeEach(() => {
  setDarkMode(false);
  jest.clearAllMocks();
});

it("starts in light mode by default", () => {
  expect(appearanceState.darkMode).toBe(false);
});

it("persists the user's dark mode choice and updates the app theme", () => {
  setDarkMode(true);

  expect(appearanceState.darkMode).toBe(true);
  expect(storageMock.set).toHaveBeenCalledWith("appearance.darkMode", "true");
  expect(Uniwind.setTheme).toHaveBeenCalledWith("dark");
});

it("returns to the default light mode when switched off", () => {
  setDarkMode(true);
  setDarkMode(false);

  expect(appearanceState.darkMode).toBe(false);
  expect(storageMock.set).toHaveBeenLastCalledWith(
    "appearance.darkMode",
    "false"
  );
  expect(Uniwind.setTheme).toHaveBeenLastCalledWith("light");
});

import { Uniwind } from "uniwind";
import { proxy } from "valtio";
import { storage } from "#/utils/storage";

const DARK_MODE_KEY = "appearance.darkMode";
const initialDarkMode = storage.getString(DARK_MODE_KEY) === "true";

export const appearanceState = proxy({ darkMode: initialDarkMode });

Uniwind.setTheme(initialDarkMode ? "dark" : "light");

export function setDarkMode(darkMode: boolean) {
  storage.set(DARK_MODE_KEY, darkMode ? "true" : "false");
  appearanceState.darkMode = darkMode;
  Uniwind.setTheme(darkMode ? "dark" : "light");
}

import {
  DefaultTheme,
  type Theme,
  ThemeProvider,
} from "@react-navigation/native";
import type { ReactNode } from "react";

/**
 * `dark` because the headers are navy: it is what makes iOS draw their glass
 * buttons dark, with white symbols. It leaves the screens themselves alone.
 */
export const navigationTheme: Theme = {
  ...DefaultTheme,
  dark: true,
  colors: {
    ...DefaultTheme.colors,
    background: "#fff",
    card: "#00223D",
  },
};

const tabBarTheme: Theme = { ...navigationTheme, dark: false };

/** iOS's tab bar floats over white pages, so its glass is the light kind. */
export const tabBarLayout = ({ children }: { children: ReactNode }) => (
  <ThemeProvider value={tabBarTheme}>{children}</ThemeProvider>
);

/** Puts the dark headers back for the screens inside each tab. */
export const tabScreenLayout = ({ children }: { children: ReactNode }) => (
  <ThemeProvider value={navigationTheme}>{children}</ThemeProvider>
);

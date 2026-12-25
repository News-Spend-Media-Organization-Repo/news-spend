import { NavigationContext } from "@react-navigation/core";
import { HeaderHeightContext } from "@react-navigation/elements";
import type { NativeStackNavigationOptions } from "@react-navigation/native-stack";
import { useContext, useLayoutEffect } from "react";
import { HeaderTitle } from "#/navigation/native-header";

/**
 * Whether the screen is rendering underneath a navigator header.
 *
 * Several screens are registered in more than one stack: the settings stack
 * sets `headerShown: true` with its own dark header, while the home, discover
 * and shop stacks set `headerShown: false`. The same component therefore has
 * to behave differently depending on where it was pushed from — it owns its
 * back button, top inset and status-bar style only when no header does.
 *
 * Reads the context directly rather than calling `useHeaderHeight`, which
 * throws when there is no header rather than reporting its absence.
 *
 * Tests the height rather than the context's presence: native-stack provides
 * the context on every screen, reporting 0 where `headerShown` is false, so
 * a presence check reports a header on screens that plainly have none.
 */
export function useHasNavigationHeader(): boolean {
  return useNavigationHeaderHeight() > 0;
}

/** Height of the navigator header above this screen, or 0 without one. */
export function useNavigationHeaderHeight(): number {
  return useContext(HeaderHeightContext) ?? 0;
}

/**
 * Sets the navigator header's title, for a screen that only learns it once its
 * data loads, with an optional smaller line under it. Reads the context so a
 * screen rendered outside a navigator, as in tests, has nothing to update
 * instead of throwing.
 */
export function useHeaderTitle(title: string, subtitle?: string) {
  const navigation = useContext(NavigationContext) as unknown as
    | { setOptions: (options: NativeStackNavigationOptions) => void }
    | undefined;

  useLayoutEffect(() => {
    navigation?.setOptions({
      title,
      ...(subtitle
        ? {
            headerTitle: () => (
              <HeaderTitle subtitle={subtitle} title={title} />
            ),
          }
        : {}),
    });
  }, [navigation, title, subtitle]);
}

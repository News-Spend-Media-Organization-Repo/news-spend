import { proxy, useSnapshot } from "valtio";

import { load, save } from "#/utils/storage";

/**
 * Parts of the app staff turn on and off in the CMS (App Settings, Features).
 *
 * Starts from the flags saved on the last fetch, so a launch paints the right
 * tabs straight away and offline. Events default on until the server has a
 * saved setting. `useFeatureFlagsSync` keeps it current.
 *
 * Unfinished work does not belong here: it goes behind a build-time flag in
 * `utils/featureFlags.ts`, so nobody can switch it on in a store build.
 */
export type FeatureFlags = { events: boolean };

const STORAGE_KEY = "FEATURE_FLAGS";

export const featureFlagsState = proxy<FeatureFlags>({
  events: load<Partial<FeatureFlags>>(STORAGE_KEY)?.events ?? true,
});

export function applyFeatureFlags({ events }: FeatureFlags): void {
  featureFlagsState.events = events;
  save(STORAGE_KEY, { events });
}

/** Also the `if` condition for the event screens. */
export function useEventsEnabled(): boolean {
  return useSnapshot(featureFlagsState).events;
}

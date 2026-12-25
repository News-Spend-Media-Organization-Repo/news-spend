import { act, renderHook, waitFor } from "@testing-library/react-native";
import type { AppStateStatus } from "react-native";

const mockGetFlags = jest.fn();
let mockOnAppState: ((status: AppStateStatus) => void) | undefined;

const mockStore = new Map<string, unknown>();
jest.mock("#/utils/storage", () => ({
  // Optional: the import below loads the saved flags before the map exists.
  load: (key: string) => mockStore?.get(key) ?? null,
  save: (key: string, value: unknown) => {
    mockStore.set(key, value);
    return true;
  },
}));
jest.mock("#/lib/orpc", () => ({
  client: { appSettings: { getFeatureFlags: () => mockGetFlags() } },
}));
jest.mock("#/hooks/useAppState", () => ({
  useAppState: (onChange: (status: AppStateStatus) => void) => {
    mockOnAppState = onChange;
  },
}));

import { featureFlagsState, useEventsEnabled } from "#/state/feature-flags";
import { useFeatureFlagsSync } from "../useFeatureFlagsSync";

const useSyncedEvents = () => {
  useFeatureFlagsSync();
  return useEventsEnabled();
};

/** What a fresh launch would start from, given what is saved. */
const eventsAtLaunch = () => {
  let events: boolean | undefined;
  jest.isolateModules(() => {
    events = require("#/state/feature-flags").featureFlagsState.events;
  });
  return events;
};

describe("useFeatureFlagsSync", () => {
  beforeEach(() => {
    mockGetFlags.mockReset();
    featureFlagsState.events = false;
    mockStore.clear();
  });

  it("is off with nothing saved", () => {
    expect(eventsAtLaunch()).toBe(false);
  });

  it("turns events on when the server says so, and saves it", async () => {
    mockGetFlags.mockResolvedValue({ events: true });
    const { result } = await renderHook(useSyncedEvents);

    await waitFor(() => expect(result.current).toBe(true));
    expect(mockStore.get("FEATURE_FLAGS")).toEqual({ events: true });
    expect(eventsAtLaunch()).toBe(true);
  });

  it("turns events off again when the app comes back", async () => {
    mockGetFlags.mockResolvedValueOnce({ events: true });
    const { result } = await renderHook(useSyncedEvents);
    await waitFor(() => expect(result.current).toBe(true));

    mockGetFlags.mockResolvedValueOnce({ events: false });
    await act(async () => {
      mockOnAppState?.("background");
      mockOnAppState?.("active");
    });

    await waitFor(() => expect(result.current).toBe(false));
    expect(mockGetFlags).toHaveBeenCalledTimes(2);
  });

  it("keeps the last flags when the fetch fails", async () => {
    featureFlagsState.events = true;
    mockGetFlags.mockRejectedValue(new Error("offline"));
    const { result } = await renderHook(useSyncedEvents);

    await act(async () => undefined);
    expect(result.current).toBe(true);
  });
});

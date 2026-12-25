import { useCallback, useEffect } from "react";

import { useAppState } from "#/hooks/useAppState";
import { client } from "#/lib/orpc";
import { applyFeatureFlags } from "#/state/feature-flags";

async function syncFeatureFlags(): Promise<void> {
  try {
    applyFeatureFlags(await client.appSettings.getFeatureFlags());
  } catch {
    // Offline, or a server without the endpoint: keep the last known flags.
  }
}

/** Fetches the feature flags at launch and whenever the app comes back. */
export function useFeatureFlagsSync(): void {
  useEffect(() => {
    syncFeatureFlags();
  }, []);

  useAppState(
    useCallback((status) => {
      if (status === "active") {
        syncFeatureFlags();
      }
    }, [])
  );
}

/**
 * Build-time feature flags.
 *
 * Each flag is inlined into the JavaScript bundle by Expo when the bundle is
 * built (see `getBaseUrl.ts`), so it is fixed per build or OTA update.
 */

/**
 * The For You and Live tabs, the More sheet that holds Shop and Me, and the
 * For You preferences entry in Me. Enabled by default: Home, Live, For You,
 * Discover, More. Set `EXPO_PUBLIC_FOR_YOU_ENABLED=0` for the legacy layout.
 */
export const FOR_YOU_ENABLED = process.env.EXPO_PUBLIC_FOR_YOU_ENABLED !== "0";

/**
 * The `if` condition for static-navigation screens that exist only with the
 * flag on. A constant, so it never changes during a session.
 */
export const useForYouEnabled = () => FOR_YOU_ENABLED;

/** The `if` condition for the screens the flag replaces (Shop and Me tabs). */
export const useForYouDisabled = () => !FOR_YOU_ENABLED;

/**
 * Build-time feature flags.
 *
 * Each flag is inlined into the JavaScript bundle by Expo when the bundle is
 * built (see `getBaseUrl.ts`), so it is fixed per build or OTA update and must
 * be set in the EAS environment the build or update uses. Every flag defaults
 * to off: an unset variable ships the established behaviour.
 */

/**
 * The For You and Live tabs, the More sheet that holds Shop and Me, and the
 * For You preferences entry in Me. Off: the bar is Home, Discover, Shop, Me.
 *
 * Set `EXPO_PUBLIC_FOR_YOU_ENABLED=1` to turn it on. The work is unfinished,
 * so no production environment sets it.
 */
export const FOR_YOU_ENABLED = process.env.EXPO_PUBLIC_FOR_YOU_ENABLED === "1";

/**
 * The `if` condition for static-navigation screens that exist only with the
 * flag on. A constant, so it never changes during a session.
 */
export const useForYouEnabled = () => FOR_YOU_ENABLED;

/** The `if` condition for the screens the flag replaces (Shop and Me tabs). */
export const useForYouDisabled = () => !FOR_YOU_ENABLED;

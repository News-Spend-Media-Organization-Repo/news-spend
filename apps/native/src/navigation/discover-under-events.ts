/** Only the fields read here, so any navigation state shape satisfies it. */
type RootState = {
  routes: { name: string; state?: object | undefined }[];
};

const EVENT_ROUTES = new Set(["EventDetail", "Order"]);

/**
 * An event or order link that starts the app resolves to `[Tab, <screen>]`, and
 * a bare `Tab` opens on Home. Back from a ticket should land where events are
 * listed, so this points the tabs at Discover.
 *
 * In a running app the link only pushes its screen, so the tab someone was on
 * is left alone.
 */
export function withDiscoverUnderEvents<T extends RootState | undefined>(
  state: T
): T {
  const [tab, screen] = state?.routes ?? [];

  if (
    !(state && tab && screen) ||
    state.routes.length !== 2 ||
    tab.name !== "Tab" ||
    tab.state ||
    !EVENT_ROUTES.has(screen.name)
  ) {
    return state;
  }

  return {
    ...state,
    routes: [{ ...tab, state: { routes: [{ name: "Discover" }] } }, screen],
  };
}

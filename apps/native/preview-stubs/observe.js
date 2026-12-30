// Expo Go preview only: no performance reporting.
const noop = () => {};
module.exports = {
  AppMetrics: { markInteractive: noop, markFirstRender: noop },
  Observe: { configure: noop },
  ObserveRoot: { wrap: (component) => component },
  ObserveNavigationProvider: ({ children }) => children,
  useObserveForReactNavigation: () => noop,
  useObserve: () => ({ markInteractive: noop }),
  useObserveForRouter: () => ({ markInteractive: noop }),
};

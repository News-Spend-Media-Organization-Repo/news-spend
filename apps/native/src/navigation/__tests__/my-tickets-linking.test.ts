import { createPathConfigForStaticNavigation } from "@react-navigation/core";

let mockUrlListener: ((event: { url: string }) => void) | undefined;

jest.mock("expo-linking", () => ({
  createURL: (path: string) => `news-spend://${path}`,
  getInitialURL: jest.fn(async () => null),
  addEventListener: jest.fn(
    (_type: string, listener: (event: { url: string }) => void) => {
      mockUrlListener = listener;
      return { remove: jest.fn() };
    }
  ),
}));
jest.mock("expo-notifications", () => ({
  getLastNotificationResponse: jest.fn(() => null),
  addNotificationResponseReceivedListener: jest.fn(() => ({
    remove: jest.fn(),
  })),
}));
jest.mock("@swmansion/react-native-detour", () => ({
  DETOUR_LINKING_PREFIX: "detour://",
  Detour: {
    getInitialURL: jest.fn(async () => undefined),
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
}));
jest.mock("#/lib/trackNotificationOpen", () => ({
  trackNotificationOpen: jest.fn(),
}));
jest.mock("#/lib/trackLegacyLink", () => ({
  trackLegacyTabLink: jest.fn(),
}));
jest.mock("#/navigation/navigationUtils", () => ({
  navigationRef: {
    isReady: () => true,
    addListener: jest.fn(() => jest.fn()),
  },
}));
jest.mock("#/components/ErrorBoundaries/NavigatorErrorBoundary", () => ({
  NavigatorErrorBoundary: ({ children }: { children: React.ReactNode }) =>
    children,
}));
jest.mock("#/components/heroui/text", () => ({
  Text: require("react-native").Text,
}));
jest.mock("#/utils/storage", () => ({ load: () => null, save: () => true }));
jest.mock("#/components/heroui/icon", () => ({ Icon: () => null }));
jest.mock("#/lib/icons", () => ({ TicketIcon: () => null }));
jest.mock("#/screens/tabs/discover/DiscoverHome", () => () => null);
jest.mock("#/screens/tabs/discover/Events/EventDetail", () => ({
  EventDetailScreen: () => null,
}));
jest.mock("#/screens/tabs/discover/Events/GetTickets", () => ({
  GetTicketsScreen: () => null,
}));
jest.mock("#/screens/tabs/discover/Events/Order", () => ({
  OrderScreen: () => null,
}));
jest.mock("#/screens/tabs/discover/Events/MyTickets", () => ({
  MyTicketsScreen: () => null,
}));

import { featureFlagsState } from "#/state/feature-flags";
import DiscoverStack from "../discover-stack";
import { linking } from "../linking";

const { extractPathFromURL } =
  require("../../../../../node_modules/@react-navigation/native/src/extractPathFromURL") as {
    extractPathFromURL: (prefixes: string[], url: string) => string | undefined;
  };

type Route = { name?: string; state?: State };
type State = { routes?: Route[] };

const discoverScreens = createPathConfigForStaticNavigation(
  DiscoverStack as never,
  {},
  false
);
const config = {
  initialRouteName: "Tab",
  screens: {
    Tab: {
      screens: {
        Discover: {
          path: "discover",
          initialRouteName: "DiscoverHome",
          screens: discoverScreens,
        },
      },
    },
  },
};

const names = (state: State | undefined): string[] =>
  (state?.routes ?? []).flatMap((route) => [
    route.name ?? "",
    ...names(route.state),
  ]);

const resolved = (path: string | undefined) =>
  names(linking.getStateFromPath?.(path ?? "", config as never) as State);

const pathOf = (url: string) => {
  const prefix = url.startsWith("https://")
    ? "https://link.newsspend.com/"
    : "news-spend://";
  return extractPathFromURL([prefix], url);
};

const mockExpoLinking = jest.requireMock("expo-linking") as {
  getInitialURL: jest.Mock;
};

describe("My tickets deep links", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUrlListener = undefined;
    featureFlagsState.events = true;
    mockExpoLinking.getInitialURL.mockResolvedValue(null);
  });

  it("resolves on a cold start to MyTickets, not EventDetail", async () => {
    mockExpoLinking.getInitialURL.mockResolvedValue(
      "news-spend://events/my-tickets"
    );

    const url = await linking.getInitialURL?.();
    expect(url).toBe("news-spend://events/my-tickets");
    const routes = resolved(pathOf(url ?? ""));

    expect(routes).toContain("MyTickets");
    expect(routes).not.toContain("EventDetail");
  });

  it("resolves on a warm start to MyTickets, not EventDetail", () => {
    const listener = jest.fn();
    const unsubscribe = linking.subscribe?.(listener);
    mockUrlListener?.({ url: "news-spend://events/my-tickets" });

    expect(listener).toHaveBeenCalledWith("news-spend://events/my-tickets");
    const url = listener.mock.calls[0]?.[0] as string;
    const routes = resolved(pathOf(url));

    expect(routes).toContain("MyTickets");
    expect(routes).not.toContain("EventDetail");
    unsubscribe?.();
  });

  it("resolves the universal link to MyTickets, not EventDetail", () => {
    const routes = resolved(
      pathOf("https://link.newsspend.com/events/my-tickets")
    );

    expect(routes).toContain("MyTickets");
    expect(routes).not.toContain("EventDetail");
  });

  it.each([
    "events/evt-1",
    "events/order/ref-1",
    "events/my-tickets",
    "events/return?purchase=ref-1",
    "discover/events/evt-1",
  ])("opens Discover for %s while events are off", (path) => {
    featureFlagsState.events = false;

    const routes = resolved(path);

    expect(routes).toEqual(resolved("discover"));
    expect(routes).toContain("Discover");
  });
});

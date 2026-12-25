import { StackRouter } from "@react-navigation/routers";
import { fireEvent, render, screen } from "@testing-library/react-native";

const mockDispatch = jest.fn();
const mockNavigate = jest.fn();

jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ dispatch: mockDispatch, navigate: mockNavigate }),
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
jest.mock("#/lib/icons", () => ({
  CaretRightIcon: () => null,
  ShoppingCartIcon: () => null,
  TicketIcon: () => null,
  UserIcon: () => null,
}));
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

import { MoreSheet } from "#/features/tabs/more/MoreSheet";
import { featureFlagsState, useEventsEnabled } from "#/state/feature-flags";
import DiscoverStack from "../discover-stack";
import { eventScreens } from "../event-screens";
import { openMyTicketsAction } from "../openMyTickets";

const routeNames = ["Tab", "MoreSheet"];
const routerOptions = {
  routeNames,
  routeParamList: {},
  routeGetIdList: {},
};

describe("My tickets navigation", () => {
  beforeEach(() => {
    featureFlagsState.events = true;
  });

  it("leaves My event tickets out of the More sheet while events are off", async () => {
    featureFlagsState.events = false;
    await render(<MoreSheet />);

    expect(screen.getByRole("button", { name: "Shop" })).toBeTruthy();
    expect(screen.queryByText("My event tickets")).toBeNull();
  });

  it("puts every event screen behind the events flag", () => {
    const { screens } = (
      DiscoverStack as unknown as {
        config: { screens: Record<string, { if?: unknown }> };
      }
    ).config;
    const flagged = (items: Record<string, { if?: unknown }>) =>
      Object.entries(items)
        .filter(([, item]) => item.if === useEventsEnabled)
        .map(([name]) => name);

    expect(flagged(screens)).toEqual(["MyTickets"]);
    expect(flagged(eventScreens as never)).toEqual([
      "EventDetail",
      "GetTickets",
      "Order",
    ]);
    expect(Object.keys(eventScreens)).toHaveLength(3);
  });

  it("gives My tickets the phone's own header, with a white title and arrow", () => {
    const { screens } = (
      DiscoverStack as unknown as {
        config: { screens: Record<string, { options?: object }> };
      }
    ).config;

    expect(screens.MyTickets?.options).toMatchObject({
      headerShown: true,
      headerTintColor: "#fff",
      title: "My tickets",
    });
    expect(screens.MyTickets?.options).not.toHaveProperty("header");
  });

  it("keeps My tickets out of the Points Mall header, which covers every tab", () => {
    const { screens } = (
      DiscoverStack as unknown as {
        config: { screens: Record<string, { options?: object }> };
      }
    ).config;

    expect(screens.DiscoverHome?.options).toMatchObject({
      headerShown: true,
      title: "Points Mall",
    });
    expect(screens.DiscoverHome?.options).not.toHaveProperty("headerRight");
    expect(screens.DiscoverHome?.options).not.toHaveProperty(
      "unstable_headerRightItems"
    );
  });

  it("adds My tickets to the More sheet and pops back to the Tab root", async () => {
    await render(<MoreSheet />);
    await fireEvent.press(
      screen.getByRole("button", { name: "My event tickets" })
    );

    const action = mockDispatch.mock.calls[0]?.[0];
    expect(action).toMatchObject({
      type: "POP_TO",
      payload: expect.objectContaining({
        name: "Tab",
        params: {
          screen: "Discover",
          params: { screen: "MyTickets", initial: false, pop: true },
        },
      }),
    });
  });

  it("removes the More sheet so Back lands inside Discover", () => {
    const router = StackRouter({});
    const state = router.getRehydratedState(
      {
        routes: [
          { key: "tab", name: "Tab" },
          { key: "more", name: "MoreSheet" },
        ],
        index: 1,
      } as never,
      routerOptions
    );
    const next = router.getStateForAction(
      state,
      openMyTicketsAction() as never,
      routerOptions
    );

    expect(next?.routes.map((route) => route.name)).toEqual(["Tab"]);
    expect(next?.routes[0]?.params).toEqual({
      screen: "Discover",
      params: { screen: "MyTickets", initial: false, pop: true },
    });
  });
});

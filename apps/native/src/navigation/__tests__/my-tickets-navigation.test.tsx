import { StackRouter } from "@react-navigation/routers";
import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ComponentProps } from "react";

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
import { DiscoverHeader } from "../discover-stack";
import { openMyTicketsAction } from "../openMyTickets";

const routeNames = ["Tab", "MoreSheet"];
const routerOptions = {
  routeNames,
  routeParamList: {},
  routeGetIdList: {},
};

describe("My tickets navigation", () => {
  it("adds My tickets to the Discover header", async () => {
    const props = {
      navigation: { navigate: mockNavigate },
      route: { key: "discover", name: "DiscoverHome" },
    } as unknown as ComponentProps<typeof DiscoverHeader>;
    await render(<DiscoverHeader {...props} />);

    expect(screen.getByText("Points Mall").props.className).not.toMatch(
      /\bml-2\b/
    );
    await fireEvent.press(screen.getByLabelText("My tickets"));
    expect(mockNavigate).toHaveBeenCalledWith("MyTickets");
  });

  it("adds My tickets to the More sheet and pops back to the Tab root", async () => {
    await render(<MoreSheet />);
    await fireEvent.press(screen.getByRole("button", { name: "My tickets" }));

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

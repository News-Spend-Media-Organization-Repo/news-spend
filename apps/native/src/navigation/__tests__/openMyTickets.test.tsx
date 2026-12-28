import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import {
  createNavigationContainerRef,
  NavigationContainer,
  useNavigation,
} from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { act, render, waitFor } from "@testing-library/react-native";
import type * as React from "react";
import { Text } from "react-native";
import { openMyTicketsAction } from "../openMyTickets";

jest.mock("react-native-safe-area-context", () => {
  const ReactModule = require("react");
  const { View } = require("react-native");
  const insets = { top: 0, right: 0, bottom: 0, left: 0 };
  const frame = { x: 0, y: 0, width: 390, height: 844 };
  const SafeAreaInsetsContext = ReactModule.createContext(insets);
  return {
    SafeAreaProvider: ({
      children,
      ...props
    }: {
      children?: React.ReactNode;
    }) => ReactModule.createElement(View, props, children),
    SafeAreaView: ({ children, ...props }: { children?: React.ReactNode }) =>
      ReactModule.createElement(View, props, children),
    useSafeAreaInsets: () => insets,
    useSafeAreaFrame: () => frame,
    initialWindowMetrics: { insets, frame },
    SafeAreaInsetsContext,
  };
});

let discoverNavigation: ReturnType<typeof useNavigation> | null = null;

function Screen({ label }: { label: string }) {
  return <Text>{label}</Text>;
}

function DiscoverHomeScreen() {
  return <Screen label="Discover home" />;
}

function EventDetailScreen() {
  return <Screen label="Event detail" />;
}

function MyTicketsScreen() {
  discoverNavigation = useNavigation();
  return <Screen label="My tickets" />;
}

function OrderScreen() {
  return <Screen label="Order" />;
}

const DiscoverStack = createNativeStackNavigator({
  screenOptions: { headerShown: false },
  screens: {
    DiscoverHome: { screen: DiscoverHomeScreen },
    MyTickets: { screen: MyTicketsScreen },
  },
  initialRouteName: "DiscoverHome",
});

const Tabs = createBottomTabNavigator({
  implementation: "custom",
  screenOptions: { headerShown: false },
  screens: {
    Home: { screen: () => <Screen label="Home" /> },
    Discover: { screen: DiscoverStack },
  },
  initialRouteName: "Home",
});

const RootStack = createNativeStackNavigator({
  screenOptions: { headerShown: false },
  screens: {
    Tab: { screen: Tabs },
    MoreSheet: { screen: () => <Screen label="More" /> },
    EventDetail: { screen: EventDetailScreen },
    Order: { screen: OrderScreen },
  },
  initialRouteName: "Tab",
});

const Root = RootStack.getComponent();

type NavigationState = {
  index: number;
  routes: { name: string; state?: NavigationState }[];
};

const navigationRef = createNavigationContainerRef();

const discoverState = () => {
  const root = navigationRef.getRootState() as NavigationState | undefined;
  const tab = root?.routes.find((route) => route.name === "Tab")?.state;
  const discover = tab?.routes.find((route) => route.name === "Discover");
  return { discover: discover?.state, tab };
};

const mount = async () => {
  discoverNavigation = null;
  const view = await render(
    <NavigationContainer ref={navigationRef}>
      <Root />
    </NavigationContainer>
  );
  await waitFor(() => expect(discoverState().tab).toBeDefined());
  return view;
};

const openMyTickets = async () => {
  await act(async () => {
    navigationRef.dispatch(openMyTicketsAction());
  });
};

const openMyTicketsInDiscover = async () => {
  await act(async () => {
    navigationRef.navigate("Tab", {
      screen: "Discover",
      params: { screen: "MyTickets", initial: false },
    });
  });
};

const rootNames = () =>
  (navigationRef.getRootState() as NavigationState).routes.map(
    ({ name }) => name
  );

describe("opening My tickets from outside Discover", () => {
  it("keeps Discover home under My tickets when the stack is not mounted", async () => {
    await mount();
    expect(discoverState().discover).toBeUndefined();

    await openMyTickets();

    await waitFor(() => {
      expect(
        discoverState().discover?.routes.map((route) => route.name)
      ).toEqual(["DiscoverHome", "MyTickets"]);
    });
  });

  it("closes the event and order after a purchase", async () => {
    await mount();
    await act(async () => {
      navigationRef.navigate("Tab", { screen: "Discover" });
    });
    await act(async () => {
      navigationRef.navigate("EventDetail", { id: "evt-1" });
    });
    await act(async () => {
      navigationRef.navigate("Order", { reference: "ref-1" });
    });
    expect(rootNames()).toEqual(["Tab", "EventDetail", "Order"]);

    await openMyTickets();

    await waitFor(() => {
      expect(rootNames()).toEqual(["Tab"]);
      expect(
        discoverState().discover?.routes.map((route) => route.name)
      ).toEqual(["DiscoverHome", "MyTickets"]);
    });
  });

  it("does not duplicate My tickets when Discover is on My tickets", async () => {
    await mount();
    await openMyTicketsInDiscover();
    await waitFor(() =>
      expect(
        discoverState().discover?.routes.map((route) => route.name)
      ).toEqual(["DiscoverHome", "MyTickets"])
    );

    await openMyTickets();

    await waitFor(() => {
      const names =
        discoverState().discover?.routes.map((route) => route.name) ?? [];
      expect(names.filter((name) => name === "MyTickets")).toHaveLength(1);
      expect(names.at(-1)).toBe("MyTickets");
    });
  });

  it("returns to the same My tickets list from an order opened there", async () => {
    await mount();
    await openMyTicketsInDiscover();
    await waitFor(() => expect(discoverNavigation).not.toBeNull());
    // Order is not in this stack: the request has to reach the root stack.
    await act(async () => {
      discoverNavigation?.navigate("Order" as never, { reference: "ref-1" });
    });
    expect(rootNames()).toEqual(["Tab", "Order"]);

    await openMyTickets();

    await waitFor(() => {
      expect(rootNames()).toEqual(["Tab"]);
      expect(
        discoverState().discover?.routes.map((route) => route.name)
      ).toEqual(["DiscoverHome", "MyTickets"]);
    });
  });
});

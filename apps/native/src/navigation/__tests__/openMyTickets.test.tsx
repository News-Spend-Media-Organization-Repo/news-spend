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
  discoverNavigation = useNavigation();
  return <Screen label="Order" />;
}

const DiscoverStack = createNativeStackNavigator({
  screenOptions: { headerShown: false },
  screens: {
    DiscoverHome: { screen: DiscoverHomeScreen },
    EventDetail: { screen: EventDetailScreen },
    MyTickets: { screen: MyTicketsScreen },
    Order: { screen: OrderScreen },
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

const openDiscover = async (screen: "EventDetail" | "MyTickets") => {
  await act(async () => {
    navigationRef.navigate("Tab", {
      screen: "Discover",
      params:
        screen === "EventDetail"
          ? {
              screen: "EventDetail",
              params: { id: "evt-1" },
              initial: false,
            }
          : { screen: "MyTickets", initial: false },
    });
  });
};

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

  it("does not duplicate My tickets when Discover is on EventDetail", async () => {
    await mount();
    await openDiscover("EventDetail");
    await waitFor(() =>
      expect(
        discoverState().discover?.routes.map((route) => route.name)
      ).toEqual(["DiscoverHome", "EventDetail"])
    );

    await openMyTickets();

    await waitFor(() => {
      const names =
        discoverState().discover?.routes.map((route) => route.name) ?? [];
      expect(names.filter((name) => name === "MyTickets")).toHaveLength(1);
      expect(names.at(-1)).toBe("MyTickets");
    });
  });

  it("does not duplicate My tickets when Discover is on My tickets", async () => {
    await mount();
    await openDiscover("MyTickets");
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

  it("pops back to My tickets when Discover is deeper on Order", async () => {
    await mount();
    await openDiscover("MyTickets");
    await waitFor(() =>
      expect(
        discoverState().discover?.routes.map((route) => route.name)
      ).toEqual(["DiscoverHome", "MyTickets"])
    );
    expect(discoverNavigation).not.toBeNull();
    await act(async () => {
      discoverNavigation?.navigate("Order" as never, { reference: "ref-1" });
    });
    await waitFor(() =>
      expect(
        discoverState().discover?.routes.map((route) => route.name)
      ).toEqual(["DiscoverHome", "MyTickets", "Order"])
    );

    await openMyTickets();

    await waitFor(() => {
      const names =
        discoverState().discover?.routes.map((route) => route.name) ?? [];
      expect(names.filter((name) => name === "MyTickets")).toHaveLength(1);
      expect(names).toEqual(["DiscoverHome", "MyTickets"]);
    });
  });
});

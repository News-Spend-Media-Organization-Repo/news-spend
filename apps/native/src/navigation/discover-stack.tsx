import type { NativeStackHeaderProps } from "@react-navigation/native-stack";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { Suspense } from "react";
import { Pressable, View } from "react-native";
import { NavigatorErrorBoundary } from "#/components/ErrorBoundaries/NavigatorErrorBoundary";
import { Icon } from "#/components/heroui/icon";
import { Text } from "#/components/heroui/text";
import { TicketIcon } from "#/lib/icons";
import Discover from "#/screens/tabs/discover/DiscoverHome";
import { EventDetailScreen } from "#/screens/tabs/discover/Events/EventDetail";
import { GetTicketsScreen } from "#/screens/tabs/discover/Events/GetTickets";
import { MyTicketsScreen } from "#/screens/tabs/discover/Events/MyTickets";
import { OrderScreen } from "#/screens/tabs/discover/Events/Order";
import { EVENTS_PATHS } from "./events-paths";

export function DiscoverHeader({ navigation }: NativeStackHeaderProps) {
  return (
    <View className="flex-row items-center justify-between bg-p-500 px-2 pt-safe-offset-1 pb-2">
      <Text className="ml-2 flex-1 font-bold text-background text-base uppercase">
        Points Mall
      </Text>
      <Pressable
        accessibilityLabel="My tickets"
        accessibilityRole="button"
        className="min-h-11 min-w-11 items-center justify-center"
        onPress={() => navigation.navigate("MyTickets")}
      >
        <Icon color="white" name={TicketIcon} size={24} />
      </Pressable>
    </View>
  );
}

export default createNativeStackNavigator({
  layout: ({ children, state, descriptors, navigation }) => (
    <NavigatorErrorBoundary>{children}</NavigatorErrorBoundary>
  ),
  screenLayout: ({ children }) => (
    <Suspense fallback={<View style={{ flex: 1 }} />}>{children}</Suspense>
  ),
  screens: {
    DiscoverHome: {
      screen: Discover,
      linking: {
        path: "discover",
      },
      options: {
        animation: "slide_from_right",
        headerShown: true,
        header: DiscoverHeader,
      },
    },
    EventDetail: {
      screen: EventDetailScreen,
      linking: {
        path: "events/:id",
      },
      options: {
        headerShown: false,
      },
    },
    // No link path: it is only reached from the event or an unfinished order.
    GetTickets: {
      screen: GetTicketsScreen,
      options: {
        headerShown: false,
      },
    },
    Order: {
      screen: OrderScreen,
      linking: {
        path: EVENTS_PATHS.order,
      },
      options: {
        headerShown: false,
      },
    },
    MyTickets: {
      screen: MyTicketsScreen,
      linking: {
        path: EVENTS_PATHS.myTickets,
      },
      options: {
        headerShown: false,
      },
    },
  },
  screenOptions: {
    headerShown: false,
    animation: "slide_from_right",
  },
  initialRouteName: "DiscoverHome",
});

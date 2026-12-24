import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";

const mockNavigate = jest.fn();
let mockQuery: Record<string, unknown> = {};

jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));
jest.mock("#/hooks/discover/useEvents", () => ({
  useEvents: () => mockQuery,
}));
jest.mock("#/hooks/useRefreshByUser", () => ({
  useRefreshByUser: () => ({
    isRefetchingByUser: false,
    refetchByUser: jest.fn(),
  }),
}));
jest.mock("#/lib/discoverAnalyticsClient", () => ({
  trackDiscover: jest.fn(),
}));
jest.mock("#/state/route-state", () => ({ useTabBarHeight: () => 80 }));
jest.mock("#/lib/icons", () => ({ TicketIcon: () => null }));
jest.mock("#/components/heroui/icon", () => ({ Icon: () => null }));
jest.mock("#/components/heroui/text", () => ({
  Text: require("react-native").Text,
}));
jest.mock("#/components/heroui/button", () => {
  const { Pressable, Text } = require("react-native");
  return { Button: Object.assign(Pressable, { Label: Text }) };
});
jest.mock("../../DiscoverHome/components/pull-to-refresh-indicator", () => ({
  PullToRefreshIndicator: () => null,
  triggerRefreshHaptic: jest.fn(),
}));
jest.mock("../EventRow", () => {
  const { Text } = require("react-native");
  return {
    EventRow: ({ event }: { event: { title: string } }) => (
      <Text>{event.title}</Text>
    ),
  };
});
jest.mock("react-native-collapsible-tab/legend-list", () => ({
  TabLegendList: ({
    data,
    renderItem,
    ListHeaderComponent: Header,
    ListEmptyComponent: Empty,
  }: {
    data: { id: string }[];
    renderItem: (info: { item: { id: string } }) => ReactNode;
    ListHeaderComponent?: () => ReactNode;
    ListEmptyComponent: () => ReactNode;
  }) => (
    <>
      {Header ? <Header /> : null}
      {data.length > 0 ? data.map((item) => renderItem({ item })) : Empty()}
    </>
  ),
}));

import { EventsScreen } from "../index";

const query = (data: unknown[], overrides = {}) => ({
  data: { pages: [{ data }] },
  isPending: false,
  isError: false,
  hasNextPage: false,
  isFetchingNextPage: false,
  fetchNextPage: jest.fn(),
  refetch: jest.fn(),
  ...overrides,
});

describe("EventsScreen", () => {
  beforeEach(() => jest.clearAllMocks());

  it.each([
    ["events on sale", query([{ id: "evt-1", title: "Lagos Live" }])],
    ["no events", query([])],
    ["a failed load", query([], { data: undefined, isError: true })],
  ])("opens My tickets from the top of the list with %s", async (_, state) => {
    mockQuery = state;
    await render(<EventsScreen />);

    expect(
      screen.getByRole("header", { name: "Upcoming events" })
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "My tickets" }));
    expect(mockNavigate).toHaveBeenCalledWith("MyTickets");
  });
});

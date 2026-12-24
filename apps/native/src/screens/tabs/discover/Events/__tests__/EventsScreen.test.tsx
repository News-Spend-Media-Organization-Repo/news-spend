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
jest.mock("react-native-collapsible-tab/legend-list", () => {
  const { Fragment } = require("react");
  return {
    TabLegendList: ({
      data,
      renderItem,
      ListHeaderComponent: header,
      ListEmptyComponent: Empty,
    }: {
      data: { id: string }[];
      renderItem: (info: { item: { id: string } }) => ReactNode;
      ListHeaderComponent?: ReactNode;
      ListEmptyComponent?: () => ReactNode;
    }) => (
      <>
        {header ?? null}
        {data.length > 0
          ? data.map((item) => (
              <Fragment key={item.id}>{renderItem({ item })}</Fragment>
            ))
          : Empty?.()}
      </>
    ),
  };
});

import { EventsScreen } from "../index";

const event = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  title: `Event ${id}`,
  description: "A show",
  venue: "Sample Hall",
  city: "Lagos",
  category: "Music",
  imageUrl: null,
  startsAt: "2099-01-15T18:00:00.000Z",
  endsAt: null,
  currency: "NGN",
  fromPriceMinor: 500_000,
  free: false,
  onSale: true,
  pointsFrom: 0,
  ...overrides,
});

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
    ["events on sale", query([event("evt-1", { title: "Lagos Live" })])],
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

  it("shows the failed load message with no search field", async () => {
    mockQuery = query([], { data: undefined, isError: true });
    await render(<EventsScreen />);

    expect(screen.getByText("We couldn't load events")).toBeTruthy();
    expect(screen.queryByPlaceholderText("Search events or venues")).toBeNull();
    expect(screen.getByRole("button", { name: "My tickets" })).toBeTruthy();
  });

  it("shows no events near you with no search field", async () => {
    mockQuery = query([]);
    await render(<EventsScreen />);

    expect(screen.getByText("No events near you")).toBeTruthy();
    expect(screen.queryByPlaceholderText("Search events or venues")).toBeNull();
    expect(screen.getByRole("button", { name: "My tickets" })).toBeTruthy();
  });

  it("keeps the field in place while typing and clears filters when nothing matches", async () => {
    mockQuery = query([
      event("evt-1", { title: "Lagos Live" }),
      event("evt-2", { title: "Abuja Night", city: "Abuja" }),
    ]);
    await render(<EventsScreen />);

    const input = screen.getByPlaceholderText("Search events or venues");
    await fireEvent.changeText(input, "zzz");

    expect(screen.getByText("No events match")).toBeTruthy();
    expect(screen.getByPlaceholderText("Search events or venues")).toBe(input);
    expect(screen.getByRole("button", { name: "Lagos" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "My tickets" })).toBeTruthy();

    await fireEvent.press(screen.getByText("Clear filters"));

    expect(screen.getByText("Lagos Live")).toBeTruthy();
    expect(screen.getByText("Abuja Night")).toBeTruthy();
    expect(
      screen.getByPlaceholderText("Search events or venues").props.value
    ).toBe("");
  });

  it("says nothing matches, not that loading failed, when only a refresh failed", async () => {
    mockQuery = query([event("evt-1")], { isError: true });
    await render(<EventsScreen />);

    await fireEvent.changeText(
      screen.getByPlaceholderText("Search events or venues"),
      "zzz"
    );

    expect(screen.getByText("No events match")).toBeTruthy();
    expect(screen.queryByText("We couldn't load events")).toBeNull();
  });

  it("clears a chosen city when a refresh no longer offers it", async () => {
    mockQuery = query([
      event("evt-1", { title: "Lagos Live", city: "Lagos" }),
      event("evt-2", { title: "Lagos Jazz", city: "Lagos" }),
      event("evt-3", { title: "Abuja Night", city: "Abuja" }),
      event("evt-4", { title: "Abuja Art", city: "Abuja" }),
    ]);
    const view = await render(<EventsScreen />);

    await fireEvent.press(screen.getByRole("button", { name: "Lagos" }));
    expect(screen.getByText("Lagos Live")).toBeTruthy();
    expect(screen.queryByText("Abuja Night")).toBeNull();

    mockQuery = query([
      event("evt-3", { title: "Abuja Night", city: "Abuja" }),
      event("evt-4", { title: "Abuja Art", city: "Abuja" }),
    ]);
    await view.rerender(<EventsScreen />);

    expect(screen.getByText("Abuja Night")).toBeTruthy();
    expect(screen.getByText("Abuja Art")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Lagos" })).toBeNull();
  });
});

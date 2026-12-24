import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import {
  ticketOrdersQueryKey,
  useTicketOrders,
} from "#/hooks/discover/useTicketOrders";
import { MyTicketsScreen } from "../MyTickets";

type Order = {
  reference: string;
  orderReference: string | null;
  state: "pending" | "paid" | "expired" | "cancelled" | "refunded" | "failed";
  paymentStage: "unpaid" | "checking" | null;
  payBy: string | null;
  eventId: string | null;
  eventName: string | null;
  eventCancelled: boolean;
  venue: string | null;
  address: string | null;
  imageUrl: string | null;
  endsAt: string | null;
  timezone: string | null;
  sessionId: string | null;
  sessionAt: string | null;
  items: {
    type: string;
    name?: string | null;
    quantity: number;
    unitPriceMinor: number;
  }[];
  amountMinor: number | null;
  currency: string;
  refundedMinor: number;
  pointsAwarded: number;
  pointsReversed: number;
  createdAt: string;
  resumeCheckout: { url: string; expiresAt: string } | null;
};

type TicketOrdersPage = { data: Order[]; nextPage: number | null };

const mockOrders = jest.fn();
const mockNavigate = jest.fn();
let mockFocused = true;
let mockRefreshRefetch: (() => Promise<unknown>) | null = null;

jest.mock("#/lib/orpc", () => {
  const key = () => [["events", "orders"], {}];
  return {
    orpc: {
      events: {
        orders: {
          key,
          infiniteOptions: (options: {
            input: (page: number) => { when: string; page: number };
            initialPageParam: number;
            queryKey?: unknown;
          }) => ({
            ...options,
            queryKey: options.queryKey ?? [
              key(),
              options.input(options.initialPageParam),
            ],
            queryFn: ({ pageParam }: { pageParam: number }) =>
              mockOrders(options.input(pageParam)),
          }),
        },
      },
    },
  };
});

jest.mock("@react-navigation/native", () => ({
  useIsFocused: () => mockFocused,
  useNavigation: () => ({ navigate: mockNavigate }),
}));

jest.mock("#/state/auth", () => ({ authState: {} }));
jest.mock("#/hooks/useRefreshByUser", () => ({
  useRefreshByUser: (refetch: () => Promise<unknown>) => {
    mockRefreshRefetch = refetch;
    return {
      isRefetchingByUser: false,
      refetchByUser: () => refetch(),
    };
  },
}));
jest.mock("valtio", () => ({
  useSnapshot: (state: unknown) => state,
}));
jest.mock("#/state/route-state", () => ({ useTabBarHeight: () => 83 }));
jest.mock("#/components", () => ({ ScreenHeader: () => null }));
jest.mock("#/components/heroui/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("#/components/heroui/text", () => ({
  Text: require("react-native").Text,
}));
jest.mock("#/components/heroui/button", () => {
  const { Pressable, Text } = require("react-native");
  const Button = ({
    children,
    isDisabled,
    onPress,
    accessibilityState,
  }: {
    children: React.ReactNode;
    isDisabled?: boolean;
    onPress?: () => void;
    accessibilityState?: object;
  }) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={accessibilityState}
      disabled={isDisabled}
      onPress={onPress}
    >
      {children}
    </Pressable>
  );
  Button.Label = ({ children }: { children: React.ReactNode }) => (
    <Text>{children}</Text>
  );
  return { Button };
});
jest.mock("#/components/heroui/image", () => ({ Image: () => null }));
jest.mock("#/components/heroui/icon", () => ({ Icon: () => null }));

const auth = jest.requireMock("#/state/auth") as {
  authState: { user: { id: string; isAnonymous?: boolean } | null };
};

const order = (overrides: Partial<Order> = {}): Order => ({
  reference: "ref-1",
  orderReference: null,
  state: "pending",
  paymentStage: "checking",
  payBy: null,
  eventId: "evt-1",
  eventName: "Lagos Live",
  eventCancelled: false,
  venue: "Eko Centre",
  address: null,
  imageUrl: null,
  endsAt: null,
  timezone: "Africa/Lagos",
  sessionId: "sess-1",
  // Friday 16 January, 7:00 PM in Lagos.
  sessionAt: "2099-01-16T18:00:00.000Z",
  items: [
    { type: "regular", name: "Regular", quantity: 2, unitPriceMinor: 500_000 },
  ],
  amountMinor: 1_000_000,
  currency: "NGN",
  refundedMinor: 0,
  pointsAwarded: 0,
  pointsReversed: 0,
  createdAt: "2026-12-23T17:42:00.000Z",
  resumeCheckout: null,
  ...overrides,
});

const paid = (overrides: Partial<Order> = {}) =>
  order({ state: "paid", paymentStage: null, ...overrides });

let client: QueryClient;

const tree = () => (
  <QueryClientProvider client={client}>
    <MyTicketsScreen />
  </QueryClientProvider>
);

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

const show = () => render(tree());

const seed = (
  when: "upcoming" | "past",
  buyerId: string,
  pages: TicketOrdersPage[]
) => {
  client.setQueryData(ticketOrdersQueryKey(when, buyerId), {
    pages,
    pageParams: pages.map((_, index) => index + 1),
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  mockFocused = true;
  mockRefreshRefetch = null;
  auth.authState.user = { id: "user-a", isAnonymous: false };
  mockOrders.mockResolvedValue({
    data: [order()],
    nextPage: null,
  });
  client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Number.POSITIVE_INFINITY },
    },
  });
});

afterEach(() => {
  client.clear();
});

describe("MyTickets", () => {
  it("opens Upcoming, shows each card, and opens its order", async () => {
    await show();

    const row = await screen.findByLabelText(
      "Lagos Live, Fri 16 Jan, 7:00 PM, 2 × Regular, Shows is checking your payment"
    );
    expect(row.props.accessibilityState).toMatchObject({ selected: undefined });
    expect(
      screen.getByText("Lagos Live", { includeHiddenElements: true })
    ).toBeTruthy();
    expect(
      screen.getByText("Fri 16 Jan, 7:00 PM", { includeHiddenElements: true })
    ).toBeTruthy();
    expect(
      screen.getByText("2 × Regular", { includeHiddenElements: true })
    ).toBeTruthy();
    expect(
      screen.getByText("Shows is checking your payment", {
        includeHiddenElements: true,
      })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Upcoming" }).props.accessibilityState
    ).toMatchObject({ selected: true });
    expect(
      StyleSheet.flatten(row.props.style).minHeight
    ).toBeGreaterThanOrEqual(44);

    await fireEvent.press(row);
    expect(mockNavigate).toHaveBeenCalledWith("Order", { reference: "ref-1" });
  });

  it("does not show a status on a simply paid ticket", async () => {
    mockOrders.mockResolvedValue({
      data: [paid()],
      nextPage: null,
    });
    await show();

    expect(
      await screen.findByLabelText(
        "Lagos Live, Fri 16 Jan, 7:00 PM, 2 × Regular"
      )
    ).toBeTruthy();
    expect(screen.queryByText("Your tickets are confirmed")).toBeNull();
  });

  it("keeps the server's order for Upcoming", async () => {
    mockOrders.mockResolvedValue({
      data: [
        order({ reference: "late", eventName: "Later event" }),
        order({ reference: "early", eventName: "Earlier event" }),
      ],
      nextPage: null,
    });
    await show();

    await screen.findByLabelText(/Later event/);
    const labels = screen
      .getAllByRole("button")
      .map((button) => button.props.accessibilityLabel as string | undefined)
      .filter((label): label is string => Boolean(label));
    expect(
      labels.indexOf(
        labels.find((label) => label.startsWith("Later event")) ?? ""
      )
    ).toBeLessThan(
      labels.indexOf(
        labels.find((label) => label.startsWith("Earlier event")) ?? ""
      )
    );
  });

  it("shows the Upcoming empty state and opens events", async () => {
    mockOrders.mockResolvedValue({ data: [], nextPage: null });
    await show();

    expect(await screen.findByText("Your next ticket goes here")).toBeTruthy();
    expect(
      screen.getByText(
        "Book an event and your ticket will be ready to open from this screen."
      )
    ).toBeTruthy();
    await fireEvent.press(
      screen.getByRole("button", { name: "Find an event" })
    );
    expect(mockNavigate).toHaveBeenCalledWith("DiscoverHome");
  });

  it("shows the Past empty state", async () => {
    mockOrders.mockResolvedValue({ data: [], nextPage: null });
    await show();
    await screen.findByText("Your next ticket goes here");

    await fireEvent.press(screen.getByRole("button", { name: "Past" }));
    expect(
      await screen.findByText("Past tickets will show here.")
    ).toBeTruthy();
    expect(mockOrders).toHaveBeenCalledWith({ when: "past", page: 1 });
  });

  it.each([
    ["signed out", null],
    ["a guest", { id: "guest-1", isAnonymous: true }],
  ])("asks %s to sign in even with cached orders", async (_who, user) => {
    seed("upcoming", "user-a", [{ data: [order()], nextPage: null }]);
    auth.authState.user = user;
    await show();

    expect(await screen.findByText("Sign in to see your tickets")).toBeTruthy();
    expect(screen.queryByLabelText(/Lagos Live/)).toBeNull();
    expect(mockOrders).not.toHaveBeenCalled();
  });

  it("keeps cached orders when refreshing fails", async () => {
    seed("upcoming", "user-a", [{ data: [order()], nextPage: null }]);
    mockOrders.mockRejectedValue(new Error("network"));
    await show();

    expect(
      await screen.findByText(
        "We couldn't refresh your tickets. Showing saved ones."
      )
    ).toBeTruthy();
    expect(await screen.findByLabelText(/^Lagos Live,/)).toBeTruthy();
    expect(screen.queryByText("We couldn't load your tickets")).toBeNull();
  });

  it("refreshes the Upcoming empty state on pull", async () => {
    mockOrders.mockResolvedValue({ data: [], nextPage: null });
    await show();
    await screen.findByText("Your next ticket goes here");
    mockOrders.mockClear();

    const list = screen.getByTestId("my-tickets-list");
    await act(async () => {
      await list.props.refreshControl.props.onRefresh();
    });

    await waitFor(() =>
      expect(mockOrders).toHaveBeenCalledWith({ when: "upcoming", page: 1 })
    );
  });

  it("refreshes the Past empty state on pull", async () => {
    mockOrders.mockResolvedValue({ data: [], nextPage: null });
    await show();
    await screen.findByText("Your next ticket goes here");
    await fireEvent.press(screen.getByRole("button", { name: "Past" }));
    await screen.findByText("Past tickets will show here.");
    mockOrders.mockClear();

    const list = screen.getByTestId("my-tickets-list");
    await act(async () => {
      await list.props.refreshControl.props.onRefresh();
    });

    await waitFor(() =>
      expect(mockOrders).toHaveBeenCalledWith({ when: "past", page: 1 })
    );
  });

  it("offers Retry when there is no cached order and loading fails", async () => {
    mockOrders.mockRejectedValueOnce(new Error("network"));
    await show();

    expect(
      await screen.findByText("We couldn't load your tickets")
    ).toBeTruthy();
    mockOrders.mockResolvedValueOnce({ data: [order()], nextPage: null });
    await fireEvent.press(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByLabelText(/^Lagos Live,/)).toBeTruthy();
  });

  it("flattens pages without duplicate references", async () => {
    const page1 = [
      order({ reference: "ref-1", eventName: "Event 1" }),
      order({ reference: "ref-2", eventName: "Event 2" }),
    ];
    const page2 = [
      order({ reference: "ref-2", eventName: "Event 2" }),
      order({ reference: "ref-3", eventName: "Event 3" }),
    ];
    seed("upcoming", "user-a", [
      { data: page1, nextPage: 2 },
      { data: page2, nextPage: null },
    ]);
    mockOrders.mockRejectedValue(new Error("network"));
    await show();

    expect(await screen.findByLabelText(/^Event 1,/)).toBeTruthy();
    expect(screen.getAllByLabelText(/^Event 2,/)).toHaveLength(1);
    expect(screen.getByLabelText(/^Event 3,/)).toBeTruthy();
  });

  it("refetches every loaded page when the screen regains focus", async () => {
    seed("upcoming", "user-a", [
      {
        data: [order({ reference: "ref-1", eventName: "Page 1" })],
        nextPage: 2,
      },
      {
        data: [order({ reference: "ref-2", eventName: "Page 2" })],
        nextPage: null,
      },
    ]);
    mockOrders.mockImplementation(
      async ({ page }: { when: string; page: number }) => ({
        data: [order({ reference: `ref-${page}`, eventName: `Page ${page}` })],
        nextPage: page === 1 ? 2 : null,
      })
    );
    const view = await show();
    await screen.findByLabelText(/^Page 1,/);
    mockOrders.mockClear();

    mockFocused = false;
    await act(async () => {
      view.rerender(tree());
    });
    mockFocused = true;
    await act(async () => {
      view.rerender(tree());
    });

    await waitFor(() => expect(mockOrders).toHaveBeenCalledTimes(2));
    expect(mockOrders.mock.calls.map((call) => call[0])).toEqual([
      { when: "upcoming", page: 1 },
      { when: "upcoming", page: 2 },
    ]);
  });

  it("refetches every loaded page on pull to refresh", async () => {
    seed("upcoming", "user-a", [
      {
        data: [order({ reference: "ref-1", eventName: "Page 1" })],
        nextPage: 2,
      },
      {
        data: [order({ reference: "ref-2", eventName: "Page 2" })],
        nextPage: null,
      },
    ]);
    mockOrders.mockImplementation(
      async ({ page }: { when: string; page: number }) => ({
        data: [order({ reference: `ref-${page}`, eventName: `Page ${page}` })],
        nextPage: page === 1 ? 2 : null,
      })
    );
    await show();
    await screen.findByLabelText(/^Page 1,/);
    mockOrders.mockClear();

    expect(mockRefreshRefetch).toBeTruthy();
    await act(async () => {
      await mockRefreshRefetch?.();
    });

    await waitFor(() => expect(mockOrders).toHaveBeenCalledTimes(2));
    expect(mockOrders.mock.calls.map((call) => call[0])).toEqual([
      { when: "upcoming", page: 1 },
      { when: "upcoming", page: 2 },
    ]);
  });

  it("keys cached lists by account id so another account never sees them", async () => {
    mockOrders.mockResolvedValueOnce({
      data: [order({ reference: "a-1", eventName: "Account A ticket" })],
      nextPage: null,
    });
    const view = await show();
    expect(await screen.findByLabelText(/^Account A ticket,/)).toBeTruthy();
    expect(
      client.getQueryData(ticketOrdersQueryKey("upcoming", "user-a"))
    ).toBeTruthy();
    expect(
      client
        .getQueryCache()
        .find({ queryKey: ticketOrdersQueryKey("upcoming", "user-a") })?.gcTime
    ).toBe(Number.POSITIVE_INFINITY);

    auth.authState.user = { id: "user-b", isAnonymous: false };
    mockOrders.mockResolvedValueOnce({
      data: [order({ reference: "b-1", eventName: "Account B ticket" })],
      nextPage: null,
    });
    await act(async () => {
      view.rerender(tree());
    });

    expect(await screen.findByLabelText(/^Account B ticket,/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Account A ticket,/)).toBeNull();
    expect(
      client.getQueryData(ticketOrdersQueryKey("upcoming", "user-b"))
    ).toBeTruthy();
  });

  it("opens an old order with no image, venue, date or ticket names", async () => {
    mockOrders.mockResolvedValue({
      data: [
        order({
          reference: "old-1",
          eventName: null,
          venue: null,
          address: null,
          imageUrl: null,
          sessionAt: null,
          timezone: null,
          items: [
            { type: "regular", name: null, quantity: 2, unitPriceMinor: 0 },
          ],
          amountMinor: null,
        }),
      ],
      nextPage: null,
    });
    await show();

    const row = await screen.findByLabelText(
      "Ticket, 2 × Ticket, Shows is checking your payment"
    );
    await fireEvent.press(row);
    expect(mockNavigate).toHaveBeenCalledWith("Order", { reference: "old-1" });
  });

  it("asks for the next page from nextPage", async () => {
    mockOrders.mockImplementation(
      async ({ page }: { when: string; page: number }) => ({
        data: [order({ reference: `ref-${page}`, eventName: `Page ${page}` })],
        nextPage: page === 1 ? 2 : null,
      })
    );
    const { result } = await renderHook(() => useTicketOrders("upcoming"), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mockOrders).toHaveBeenCalledWith({ when: "upcoming", page: 1 });

    await act(async () => {
      await result.current.fetchNextPage();
    });

    expect(mockOrders).toHaveBeenLastCalledWith({ when: "upcoming", page: 2 });
    await waitFor(() =>
      expect(
        (
          client.getQueryData(ticketOrdersQueryKey("upcoming", "user-a")) as {
            pages: unknown[];
          }
        ).pages
      ).toHaveLength(2)
    );
  });
});

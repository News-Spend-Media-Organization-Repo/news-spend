import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react-native";

import { ticketOrdersQueryKey } from "#/hooks/discover/useTicketOrders";
import { OrderScreen } from "../Order";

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

const mockOrder = jest.fn();
const mockResume = jest.fn();
const mockNavigate = jest.fn();
const mockDispatch = jest.fn();
const mockOrderKey = (reference: string) => [
  ["events", "order"],
  { input: { reference } },
];
const mockOrderQueryKey = (reference: string, buyerId: string | null) => [
  ...mockOrderKey(reference),
  buyerId,
];

jest.mock("@orpc/client", () => ({
  isDefinedError: (error: { defined?: boolean }) => error?.defined === true,
}));

jest.mock("#/lib/orpc", () => ({
  orpc: {
    events: {
      orders: {
        key: () => [["events", "orders"], {}],
      },
      order: {
        queryKey: ({ input }: { input: { reference: string } }) =>
          mockOrderKey(input.reference),
        queryOptions: (options: {
          input: { reference: string };
          [key: string]: unknown;
        }) => {
          const { input, ...rest } = options;
          return {
            ...rest,
            input,
            queryKey: rest.queryKey ?? mockOrderKey(input.reference),
            queryFn: () => mockOrder(),
          };
        },
      },
      resume: {
        mutationOptions: () => ({
          mutationFn: (input: { reference: string }) => mockResume(input),
        }),
      },
    },
  },
}));

jest.mock("@react-navigation/native", () => ({
  useIsFocused: () => true,
  useNavigation: () => ({
    navigate: mockNavigate,
    dispatch: mockDispatch,
  }),
  useRoute: () => ({ params: { reference: "ref-1" } }),
}));

jest.mock("#/state/auth", () => ({ authState: {} }));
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
jest.mock("#/lib/icons", () => ({
  MapPinIcon: () => null,
  TicketIcon: () => null,
}));
jest.mock("#/lib/discoverAnalyticsClient", () => ({
  trackDiscover: jest.fn(),
}));
jest.mock("#/lib/trackLegacyLink", () => ({
  trackLegacyTabLink: jest.fn(),
}));
jest.mock("expo-linking", () => ({
  createURL: (path: string) => `news-spend://${path}`,
}));
jest.mock("expo-web-browser", () => ({
  openAuthSessionAsync: jest.fn(),
  openBrowserAsync: jest.fn(),
}));
jest.mock(
  "#/features/tabs/settings/screens/support/faq/contactSupport",
  () => ({ contactSupport: jest.fn() })
);

const auth = jest.requireMock("#/state/auth") as {
  authState: { user: { id: string; isAnonymous?: boolean } | null };
};

const deferred = <T,>() => {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason?: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
};

const savedOrder = (overrides: Partial<Order> = {}): Order => ({
  reference: "ref-1",
  orderReference: null,
  state: "pending",
  paymentStage: "unpaid",
  payBy: "2099-01-01T10:15:00.000Z",
  eventId: "evt-1",
  eventName: "Lagos Live",
  eventCancelled: false,
  venue: "Eko Centre",
  address: null,
  imageUrl: null,
  endsAt: null,
  timezone: "Africa/Lagos",
  sessionId: "sess-1",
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
  ...overrides,
  resumeCheckout: null,
});

let client: QueryClient;

const seedSaved = (order: Order) => {
  client.setQueryData(ticketOrdersQueryKey("upcoming", "user-a"), {
    pages: [{ data: [order], nextPage: null }],
    pageParams: [1],
  });
};

const tree = () => (
  <QueryClientProvider client={client}>
    <OrderScreen />
  </QueryClientProvider>
);

beforeEach(() => {
  jest.clearAllMocks();
  auth.authState.user = { id: "user-a", isAnonymous: false };
  client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Number.POSITIVE_INFINITY },
    },
  });
});

afterEach(() => {
  client.clear();
});

describe("Order from a saved list row", () => {
  it("shows the saved ticket while loading and keeps it out of the cache", async () => {
    seedSaved(savedOrder());
    const pending = deferred<Order>();
    mockOrder.mockReturnValue(pending.promise);
    await render(tree());

    expect(screen.getAllByText("Lagos Live").length).toBeGreaterThan(0);
    expect(
      screen.getByRole("button", { name: "Continue payment" }).props
        .accessibilityState
    ).toMatchObject({ disabled: true });
    expect(
      client.getQueryData(mockOrderQueryKey("ref-1", "user-a"))
    ).toBeUndefined();

    await act(async () => pending.reject(new Error("offline")));
  });

  it("keeps the saved ticket and says it could not refresh when the request fails", async () => {
    seedSaved(savedOrder());
    mockOrder.mockRejectedValue(new Error("offline"));
    await render(tree());

    expect(
      await screen.findByText(
        "We couldn't refresh this ticket. Showing your saved copy."
      )
    ).toBeTruthy();
    expect(screen.getAllByText("Lagos Live").length).toBeGreaterThan(0);
    expect(
      screen.getByRole("button", { name: "Continue payment" }).props
        .accessibilityState
    ).toMatchObject({ disabled: true });
    expect(
      client.getQueryData(mockOrderQueryKey("ref-1", "user-a"))
    ).toBeUndefined();
  });

  it.each([
    ["UNAUTHORIZED", "Sign in to see this order"],
    ["NOT_FOUND", "Order not found"],
  ])("shows the load failure instead of the saved ticket for %s", async (code, message) => {
    seedSaved(savedOrder());
    mockOrder.mockRejectedValue(
      Object.assign(new Error(message), { code, defined: true })
    );
    await render(tree());

    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.queryByText("Lagos Live")).toBeNull();
    expect(
      screen.queryByText(
        "We couldn't refresh this ticket. Showing your saved copy."
      )
    ).toBeNull();
  });

  it("disables View receipt for a paid placeholder", async () => {
    seedSaved(savedOrder({ state: "paid", paymentStage: null }));
    const pending = deferred<Order>();
    mockOrder.mockReturnValue(pending.promise);
    await render(tree());

    expect(
      screen.getByRole("button", { name: "View receipt" }).props
        .accessibilityState
    ).toMatchObject({ disabled: true });
    expect(mockResume).not.toHaveBeenCalled();

    await act(async () => pending.reject(new Error("offline")));
    expect(
      await screen.findByText(
        "We couldn't refresh this ticket. Showing your saved copy."
      )
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "View receipt" }).props
        .accessibilityState
    ).toMatchObject({ disabled: true });
  });

  it("keys the order cache by account id", async () => {
    mockOrder.mockResolvedValueOnce(savedOrder({ eventName: "Account A" }));
    const view = await render(tree());
    expect((await screen.findAllByText("Account A")).length).toBeGreaterThan(0);
    expect(
      client.getQueryData(mockOrderQueryKey("ref-1", "user-a"))
    ).toMatchObject({ eventName: "Account A" });

    auth.authState.user = { id: "user-b", isAnonymous: false };
    mockOrder.mockResolvedValueOnce(
      savedOrder({ eventName: "Account B", state: "paid", paymentStage: null })
    );
    await act(async () => {
      view.rerender(tree());
    });

    expect((await screen.findAllByText("Account B")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Account A")).toBeNull();
    expect(
      client.getQueryData(mockOrderQueryKey("ref-1", "user-b"))
    ).toMatchObject({ eventName: "Account B" });
  });
});

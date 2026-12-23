import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";

import { EventDetailScreen } from "../EventDetail";
import { OrderScreen } from "../Order";

jest.mock("@orpc/client", () => ({
  isDefinedError: (error: { defined?: boolean }) => error?.defined === true,
}));

const mockRefetch = jest.fn();
const mockNavigate = jest.fn();
const mockTrack = jest.fn();
const mockOpenAuth = jest.fn();
const mockOpenBrowser = jest.fn();
const mockEventRefetch = jest.fn();

let mockFocused = true;
let mockOrderError: Error | null = null;
let mockOrderDropped = false;
let mockEventError: Error | null = null;
let mockEventDropped = false;

type OrderState =
  | "pending"
  | "paid"
  | "expired"
  | "cancelled"
  | "refunded"
  | "failed";

type Order = {
  reference: string;
  orderReference: string | null;
  state: OrderState;
  eventId: string;
  eventName: string;
  sessionId: string;
  sessionAt: string;
  items: Array<{ type: string; quantity: number; unitPriceMinor: number }>;
  amountMinor: number;
  currency: string;
  refundedMinor: number;
  pointsAwarded: number;
  createdAt: string;
};

const order = (overrides: Partial<Order> = {}): Order => ({
  reference: "ref-1",
  orderReference: "ord-1",
  state: "pending",
  eventId: "evt-1",
  eventName: "Lagos Live",
  sessionId: "sess-1",
  sessionAt: "2026-12-01T19:00:00.000Z",
  items: [{ type: "tier-1", quantity: 2, unitPriceMinor: 500_000 }],
  amountMinor: 1_000_000,
  currency: "NGN",
  refundedMinor: 0,
  pointsAwarded: 0,
  createdAt: "2026-11-17T10:00:00.000Z",
  resumeCheckout: null,
  ...overrides,
});

let mockOrder: Order = order();

const mockEvent = {
  id: "evt-1",
  title: "Lagos Live",
  description: "A show",
  venue: "Eko Centre",
  city: "Lagos",
  imageUrl: null,
  startsAt: "2026-12-01T19:00:00.000Z",
  endsAt: null,
  currency: "NGN",
  fromPriceMinor: 500_000,
  free: false,
  onSale: true,
  pointsFrom: 150,
  sessions: [
    {
      id: "sess-1",
      eventId: "evt-1",
      startsAt: "2026-12-01T19:00:00.000Z",
      endsAt: null,
      currency: "NGN",
      fromPriceMinor: 500_000,
      revision: "rev-7",
    },
  ],
};

jest.mock("@react-navigation/native", () => ({
  useIsFocused: () => mockFocused,
  useNavigation: () => ({ navigate: mockNavigate }),
  useRoute: () => ({ params: { id: "evt-1", reference: "ref-1" } }),
}));

jest.mock("@tanstack/react-query", () => ({
  useQuery: (options: { input?: Record<string, unknown> }) => {
    const input = options.input ?? {};
    if ("reference" in input) {
      return {
        data: mockOrderDropped ? undefined : mockOrder,
        error: mockOrderError,
        isError: mockOrderError !== null,
        isPending: false,
        refetch: mockRefetch,
      };
    }
    return {
      data: mockEventDropped ? undefined : mockEvent,
      error: mockEventError,
      isError: mockEventError !== null,
      isPending: false,
      refetch: mockEventRefetch,
    };
  },
  useQueryClient: () => ({
    getQueriesData: () => [],
    prefetchQuery: jest.fn(),
  }),
}));

jest.mock("#/lib/orpc", () => ({
  orpc: {
    events: {
      get: { queryOptions: (options: unknown) => options },
      inventory: { queryOptions: (options: unknown) => options },
      order: { queryOptions: (options: unknown) => options },
    },
  },
}));

jest.mock("#/lib/discoverAnalyticsClient", () => ({
  trackDiscover: (...args: unknown[]) => mockTrack(...args),
}));

jest.mock("#/lib/trackLegacyLink", () => ({ trackLegacyTabLink: jest.fn() }));

jest.mock("#/state/route-state", () => ({ useTabBarHeight: () => 83 }));
jest.mock("#/components/heroui/icon", () => ({ Icon: () => null }));

jest.mock("expo-linking", () => ({
  createURL: (path: string) => `news-spend://${path}`,
}));

jest.mock("expo-web-browser", () => ({
  openAuthSessionAsync: (...args: unknown[]) => mockOpenAuth(...args),
  openBrowserAsync: (...args: unknown[]) => mockOpenBrowser(...args),
}));

jest.mock("#/components", () => ({ ScreenHeader: () => null }));
jest.mock("#/components/heroui/image", () => ({ Image: () => null }));
jest.mock("#/components/heroui/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => {
    const { View } = require("react-native");
    return <View>{children}</View>;
  },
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
  }: {
    children: React.ReactNode;
    isDisabled?: boolean;
    onPress?: () => void;
  }) => (
    <Pressable disabled={isDisabled} onPress={onPress}>
      {children}
    </Pressable>
  );
  Button.Label = ({ children }: { children: React.ReactNode }) => (
    <Text>{children}</Text>
  );
  return { Button };
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockFocused = true;
  mockOrderError = null;
  mockOrderDropped = false;
  mockEventError = null;
  mockEventDropped = false;
  mockOrder = order();
  mockOpenAuth.mockResolvedValue({ type: "success" });
});

afterEach(() => {
  jest.useRealTimers();
});

describe("OrderScreen", () => {
  it("shows the confirming copy while the order is pending", async () => {
    await render(<OrderScreen />);

    expect(screen.getByText("Confirming your payment with Shows")).toBeTruthy();
  });

  it("shows what was bought while the payment is still confirming", async () => {
    await render(<OrderScreen />);

    // The line total and the order total.
    expect(screen.getAllByText("₦10,000")).toHaveLength(2);
    expect(screen.getByText("Total · 2 tickets")).toBeTruthy();
    expect(screen.getByText("ref-1")).toBeTruthy();
    // Nothing to do yet: no button competes with the wait.
    expect(screen.queryByText("View event")).toBeNull();
    expect(screen.queryByText("Try again")).toBeNull();
  });

  it("lets a buyer who closed checkout early continue it", async () => {
    mockOrder = order({
      resumeCheckout: {
        url: "https://shows.test/checkout/1",
        expiresAt: "2026-11-17T10:15:00.000Z",
      },
    });

    await render(<OrderScreen />);

    expect(screen.getByText("Waiting for Shows")).toBeTruthy();
    await fireEvent.press(screen.getByText("Continue checkout"));
    await waitFor(() =>
      expect(mockOpenAuth).toHaveBeenCalledWith(
        "https://shows.test/checkout/1",
        "news-spend://"
      )
    );
    // The return is only a signal: the order is read again.
    await waitFor(() => expect(mockRefetch).toHaveBeenCalled());
  });

  it("sends a buyer back to the event to try again after a dead end", async () => {
    mockOrder = order({ state: "expired" });

    await render(<OrderScreen />);

    expect(screen.getByText("This checkout expired")).toBeTruthy();
    await fireEvent.press(screen.getByText("Try again"));
    expect(mockNavigate).toHaveBeenCalledWith("EventDetail", { id: "evt-1" });
  });

  it("offers the event, not a retry, once tickets are confirmed", async () => {
    mockOrder = order({ state: "paid" });

    await render(<OrderScreen />);

    expect(screen.getByText("View event")).toBeTruthy();
    expect(screen.queryByText("Try again")).toBeNull();
  });

  it("shows the points once the order is paid, without a fake open", async () => {
    mockOrder = order({ state: "paid", pointsAwarded: 150 });

    const view = await render(<OrderScreen />);
    view.rerender(<OrderScreen />);

    expect(screen.getByText("+150 Dream Points")).toBeTruthy();
    expect(mockTrack).not.toHaveBeenCalled();
  });

  it("shows the reversal and no positive points after a refund", async () => {
    mockOrder = order({
      state: "refunded",
      refundedMinor: 500_000,
      pointsAwarded: 150,
    });

    await render(<OrderScreen />);

    expect(screen.getByText("Refunded ₦5,000")).toBeTruthy();
    expect(screen.queryByText("+150 Dream Points")).toBeNull();
  });

  it("stops polling once the order is paid", async () => {
    const view = await render(<OrderScreen />);

    await act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(mockRefetch).toHaveBeenCalledTimes(1);

    mockOrder = order({ state: "paid", pointsAwarded: 100 });
    await act(() => {
      view.rerender(<OrderScreen />);
    });

    await act(() => {
      jest.advanceTimersByTime(20_000);
    });
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("stops polling when the screen loses focus", async () => {
    const view = await render(<OrderScreen />);

    await act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(mockRefetch).toHaveBeenCalledTimes(1);

    mockFocused = false;
    await act(() => {
      view.rerender(<OrderScreen />);
    });

    await act(() => {
      jest.advanceTimersByTime(15_000);
    });
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("keeps a pending order on screen when a poll fails", async () => {
    const view = await render(<OrderScreen />);
    expect(screen.getByText("Confirming your payment with Shows")).toBeTruthy();

    mockOrderError = new Error("network");
    await act(() => {
      view.rerender(<OrderScreen />);
    });

    expect(screen.getByText("Confirming your payment with Shows")).toBeTruthy();
    expect(screen.queryByText("We couldn't load this order")).toBeNull();
  });

  it("offers a retry for a failed load instead of calling it not found", async () => {
    mockOrderDropped = true;
    mockOrderError = new Error("network");

    await render(<OrderScreen />);

    expect(screen.getByText("We couldn't load this order")).toBeTruthy();
    expect(screen.queryByText("Order not found")).toBeNull();

    await fireEvent.press(screen.getByText("Retry"));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("shows not-found copy only for a NOT_FOUND response", async () => {
    mockOrderDropped = true;
    mockOrderError = Object.assign(new Error("Order not found"), {
      code: "NOT_FOUND",
      defined: true,
    });

    await render(<OrderScreen />);

    expect(screen.getByText("Order not found")).toBeTruthy();
    expect(screen.queryByText("Retry")).toBeNull();
  });

  it("asks a signed-out buyer to sign in rather than calling it a failure", async () => {
    mockOrderDropped = true;
    mockOrderError = Object.assign(new Error("Unauthorized"), {
      code: "UNAUTHORIZED",
      defined: true,
    });

    await render(<OrderScreen />);

    expect(screen.getByText("Sign in to see this order")).toBeTruthy();
    expect(screen.queryByText("We couldn't load this order")).toBeNull();

    await fireEvent.press(screen.getByText("Sign in"));
    expect(mockNavigate).toHaveBeenCalledWith("SignIn", { redirect: true });
  });
});

describe("EventDetail load states", () => {
  it("offers a retry instead of not-found when the event fails to load", async () => {
    mockEventDropped = true;
    mockEventError = new Error("network");

    await render(<EventDetailScreen />);

    expect(screen.getByText("We couldn't load this event")).toBeTruthy();
    expect(screen.queryByText("Event not found")).toBeNull();

    await fireEvent.press(screen.getByText("Retry"));
    expect(mockEventRefetch).toHaveBeenCalledTimes(1);
  });

  it("shows not-found copy only for a NOT_FOUND response", async () => {
    mockEventDropped = true;
    mockEventError = Object.assign(new Error("Event not found"), {
      code: "NOT_FOUND",
      defined: true,
    });

    await render(<EventDetailScreen />);

    expect(screen.getByText("Event not found")).toBeTruthy();
    expect(screen.queryByText("Retry")).toBeNull();
  });
});

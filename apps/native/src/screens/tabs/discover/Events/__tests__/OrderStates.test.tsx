import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react-native";
import type { AppStateStatus } from "react-native";
import { AppState, Linking, ScrollView } from "react-native";

import { EventDetailScreen } from "../EventDetail";
import { OrderScreen } from "../Order";

jest.mock("@orpc/client", () => ({
  isDefinedError: (error: { defined?: boolean }) => error?.defined === true,
}));

const mockRefetch = jest.fn();
const mockNavigate = jest.fn();
const mockDispatch = jest.fn();
const mockResume = jest.fn();
let mockResumeOptions: Record<string, unknown> | undefined;
const mockOpenAuth = jest.fn();
const mockContactSupport = jest.fn();
const mockTrack = jest.fn();
const mockEventRefetch = jest.fn();

let mockFocused = true;
let mockOrderError: Error | null = null;
let mockOrderDropped = false;
let mockEventError: Error | null = null;
let mockEventDropped = false;
let appStateListener: ((state: AppStateStatus) => void) | null = null;

type OrderState =
  | "pending"
  | "paid"
  | "expired"
  | "cancelled"
  | "refunded"
  | "failed";

type OrderItem = {
  type: string;
  name?: string | null;
  quantity: number;
  unitPriceMinor: number;
};

type Order = {
  reference: string;
  orderReference: string | null;
  state: OrderState;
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
  items: OrderItem[];
  amountMinor: number | null;
  currency: string;
  refundedMinor: number;
  pointsAwarded: number;
  pointsReversed: number;
  createdAt: string;
  resumeCheckout: { url: string; expiresAt: string } | null;
};

const order = (overrides: Partial<Order> = {}): Order => ({
  reference: "ref-1",
  orderReference: "ord-1",
  state: "pending",
  paymentStage: "checking",
  payBy: null,
  eventId: "evt-1",
  eventName: "Lagos Live",
  eventCancelled: false,
  venue: "Eko Centre",
  address: "12 Broad Street, Lagos",
  imageUrl: null,
  endsAt: null,
  timezone: "Africa/Lagos",
  sessionId: "sess-1",
  sessionAt: "2026-12-01T19:00:00.000Z",
  items: [
    { type: "tier-1", name: "Regular", quantity: 2, unitPriceMinor: 500_000 },
  ],
  amountMinor: 1_000_000,
  currency: "NGN",
  refundedMinor: 0,
  pointsAwarded: 0,
  pointsReversed: 0,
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

const mockNavigation = {
  navigate: mockNavigate,
  dispatch: mockDispatch,
};

jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/routers"),
  useIsFocused: () => mockFocused,
  useNavigation: () => mockNavigation,
  useRoute: () => ({ params: { id: "evt-1", reference: "ref-1" } }),
}));

jest.mock("#/state/auth", () => ({
  authState: { user: { id: "user-1", isAnonymous: false } },
}));
jest.mock("valtio", () => ({
  useSnapshot: (state: unknown) => state,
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
        isPlaceholderData: false,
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
  useMutation: (options: {
    mutationFn: (input: { reference: string }) => unknown;
  }) => ({
    mutateAsync: (input: { reference: string }) => options.mutationFn(input),
  }),
  useQueryClient: () => ({
    getQueryData: () => undefined,
    getQueriesData: () => [],
    prefetchQuery: jest.fn(),
  }),
}));

jest.mock("#/lib/orpc", () => ({
  orpc: {
    events: {
      get: { queryOptions: (options: unknown) => options },
      inventory: { queryOptions: (options: unknown) => options },
      orders: {
        key: () => [["events", "orders"], {}],
      },
      order: {
        queryKey: ({ input }: { input: unknown }) => ["events", "order", input],
        queryOptions: (options: unknown) => options,
      },
      resume: {
        mutationOptions: (options: Record<string, unknown> = {}) => {
          mockResumeOptions = options;
          return {
            mutationFn: (input: { reference: string }) => mockResume(input),
            ...options,
          };
        },
      },
    },
  },
}));

jest.mock("#/lib/discoverAnalyticsClient", () => ({
  trackDiscover: (...args: unknown[]) => mockTrack(...args),
}));

jest.mock("#/lib/trackLegacyLink", () => ({ trackLegacyTabLink: jest.fn() }));

jest.mock(
  "#/features/tabs/settings/screens/support/faq/contactSupport",
  () => ({
    contactSupport: (...args: unknown[]) => mockContactSupport(...args),
  })
);

jest.mock("#/state/route-state", () => ({ useTabBarHeight: () => 83 }));
jest.mock("#/components/heroui/icon", () => ({ Icon: () => null }));

jest.mock("expo-linking", () => ({
  createURL: (path: string) => `news-spend://${path}`,
}));

jest.mock("expo-web-browser", () => ({
  openAuthSessionAsync: (...args: unknown[]) => mockOpenAuth(...args),
  openBrowserAsync: jest.fn(),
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

const deferred = <T,>() => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const RESUME_LINK = {
  reference: "ref-1",
  checkoutUrl: "https://shows.test/resume/1",
  expiresAt: "2099-01-01T10:15:00.000Z",
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockFocused = true;
  mockOrderError = null;
  mockOrderDropped = false;
  mockEventError = null;
  mockEventDropped = false;
  mockOrder = order();
  mockRefetch.mockResolvedValue(undefined);
  mockOpenAuth.mockResolvedValue({ type: "success" });
  mockResume.mockResolvedValue(RESUME_LINK);
  mockResumeOptions = undefined;
  mockContactSupport.mockResolvedValue(undefined);
  appStateListener = null;
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation((_type, listener) => {
      appStateListener = listener as (state: AppStateStatus) => void;
      return { remove: jest.fn() } as unknown as ReturnType<
        typeof AppState.addEventListener
      >;
    });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("OrderScreen states", () => {
  it("shows an unpaid order with Continue payment and Change tickets", async () => {
    mockOrder = order({
      paymentStage: "unpaid",
      payBy: "2099-01-01T10:15:00.000Z",
    });
    await render(<OrderScreen />);

    expect(screen.getByText("Not paid yet")).toBeTruthy();
    expect(screen.getByText(/You can finish until/)).toBeTruthy();
    expect(screen.getByText("Continue payment")).toBeTruthy();
    expect(screen.getByText("Change tickets")).toBeTruthy();
  });

  it("says Shows is checking and offers My tickets and Continue payment", async () => {
    mockOrder = order({ paymentStage: "checking" });
    await render(<OrderScreen />);

    expect(screen.getByText("Shows is checking your payment")).toBeTruthy();
    expect(
      screen.getByText(
        "Bank transfers can take longer. If you've paid, please don't pay again. We'll notify you when it's confirmed. You can find this order in My tickets."
      )
    ).toBeTruthy();
    expect(screen.getByText("My tickets")).toBeTruthy();
    expect(screen.getByText("Haven't paid yet? Continue payment")).toBeTruthy();
    expect(screen.queryByText("Continue payment")).toBeNull();
  });

  it("confirms a paid order with View receipt and no entry code", async () => {
    mockOrder = order({ state: "paid", paymentStage: null });
    await render(<OrderScreen />);

    expect(screen.getAllByText("Your tickets are confirmed")).toHaveLength(1);
    expect(screen.getByText("View receipt")).toBeTruthy();
    expect(screen.queryByText("Show entry code")).toBeNull();
    expect(screen.queryByText(/entry code|QR|barcode/i)).toBeNull();
  });

  it.each([
    "expired",
    "failed",
    "cancelled",
  ] as const)("shows an ended order (%s) with Try again and Contact support", async (state) => {
    mockOrder = order({ state, paymentStage: null });
    await render(<OrderScreen />);

    expect(screen.getAllByText("This order wasn't completed")).toHaveLength(1);
    expect(
      screen.getByText(
        "No tickets were issued. If money left your account, contact us with reference ord-1 before trying again."
      )
    ).toBeTruthy();
    expect(screen.getByText("Try again")).toBeTruthy();
    expect(screen.getByText("Contact support")).toBeTruthy();
  });

  it("shows a cancelled event with Contact support and no way to buy", async () => {
    mockOrder = order({
      state: "pending",
      paymentStage: "unpaid",
      eventCancelled: true,
    });
    await render(<OrderScreen />);

    expect(screen.getAllByText("Event cancelled")).toHaveLength(1);
    expect(
      screen.getByText(
        "If money left your account, contact us with reference ord-1."
      )
    ).toBeTruthy();
    expect(screen.getByText("Contact support")).toBeTruthy();
    expect(screen.queryByText("Try again")).toBeNull();
    expect(screen.queryByText("Change tickets")).toBeNull();
  });

  it("shows a refunded order with View receipt", async () => {
    mockOrder = order({
      state: "refunded",
      paymentStage: null,
      refundedMinor: 500_000,
    });
    await render(<OrderScreen />);

    expect(screen.getAllByText("Refunded ₦5,000")).toHaveLength(1);
    expect(screen.getByText("These tickets are no longer valid.")).toBeTruthy();
    expect(screen.getByText("View receipt")).toBeTruthy();
  });

  it("keeps a partly refunded order a ticket and mentions the refund", async () => {
    mockOrder = order({
      state: "paid",
      paymentStage: null,
      refundedMinor: 500_000,
    });
    await render(<OrderScreen />);

    expect(screen.getByText("Your tickets are confirmed")).toBeTruthy();
    expect(screen.getByText("₦5,000 refunded")).toBeTruthy();
    expect(screen.getByText("View receipt")).toBeTruthy();
  });

  it("shows what was bought while the payment is still confirming", async () => {
    await render(<OrderScreen />);

    expect(screen.getAllByText("2 × Regular").length).toBeGreaterThan(0);
    expect(screen.getAllByText("₦10,000").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Subtotal · 2 tickets")).toBeTruthy();
    expect(screen.getByText("ord-1")).toBeTruthy();
  });

  it("changes a pending order to paid in place", async () => {
    const view = await render(<OrderScreen />);
    expect(screen.getByText("Shows is checking your payment")).toBeTruthy();

    mockOrder = order({
      state: "paid",
      paymentStage: null,
      pointsAwarded: 150,
    });
    await act(async () => {
      view.rerender(<OrderScreen />);
    });

    expect(screen.getByText("Your tickets are confirmed")).toBeTruthy();
    expect(screen.getByText("View receipt")).toBeTruthy();
    expect(screen.queryByText("Shows is checking your payment")).toBeNull();
    expect(screen.getByText("+150 Dream Points")).toBeTruthy();
  });

  it("shows the points once the order is paid", async () => {
    mockOrder = order({
      state: "paid",
      paymentStage: null,
      pointsAwarded: 150,
    });
    await render(<OrderScreen />);

    expect(screen.getByText("+150 Dream Points")).toBeTruthy();
    expect(mockTrack).not.toHaveBeenCalled();
  });

  it("shows reversed points after a refund and no positive points", async () => {
    mockOrder = order({
      state: "refunded",
      paymentStage: null,
      refundedMinor: 500_000,
      pointsAwarded: 150,
      pointsReversed: 150,
    });
    await render(<OrderScreen />);

    expect(
      screen.getByText("Dream Points from this ticket: Removed")
    ).toBeTruthy();
    expect(screen.queryByText("+150 Dream Points")).toBeNull();
  });

  it("shows neither points line when no points were reversed", async () => {
    mockOrder = order({
      state: "refunded",
      paymentStage: null,
      refundedMinor: 500_000,
      pointsAwarded: 150,
      pointsReversed: 0,
    });
    await render(<OrderScreen />);

    expect(screen.queryByText(/Dream Points/)).toBeNull();
  });
});

describe("OrderScreen actions", () => {
  it.each([
    [
      "Continue payment",
      order({ paymentStage: "unpaid", payBy: "2099-01-01T10:15:00.000Z" }),
    ],
    ["View receipt", order({ state: "paid", paymentStage: null })],
  ])("%s calls resume, opens Shows, then refetches", async (label, value) => {
    mockOrder = value;
    await render(<OrderScreen />);
    await fireEvent.press(screen.getByText(label));

    await waitFor(() =>
      expect(mockResume).toHaveBeenCalledWith({ reference: "ref-1" })
    );
    await waitFor(() =>
      expect(mockOpenAuth).toHaveBeenCalledWith(
        "https://shows.test/resume/1",
        "news-spend://",
        { preferEphemeralSession: true }
      )
    );
    await waitFor(() => expect(mockRefetch).toHaveBeenCalled());
  });

  it("keeps the ticket on screen and explains when resume fails", async () => {
    mockOrder = order({ state: "paid", paymentStage: null });
    mockResume.mockRejectedValue(new Error("network"));
    await render(<OrderScreen />);
    await fireEvent.press(screen.getByText("View receipt"));

    expect(
      await screen.findByText("We couldn't open Shows. Please try again.")
    ).toBeTruthy();
    expect(screen.getByText("Your tickets are confirmed")).toBeTruthy();
    expect(screen.getAllByText("Lagos Live").length).toBeGreaterThan(0);
    expect(mockOpenAuth).not.toHaveBeenCalled();
    await waitFor(() => expect(mockRefetch).toHaveBeenCalled());
  });

  it("uses the network always for resume so offline fails instead of pausing", async () => {
    mockOrder = order({ state: "paid", paymentStage: null });
    await render(<OrderScreen />);

    expect(mockResumeOptions).toMatchObject({ networkMode: "always" });
  });

  it("does not open the browser after leaving while the link loads", async () => {
    mockOrder = order({ state: "paid", paymentStage: null });
    const pending = deferred<typeof RESUME_LINK>();
    mockResume.mockReturnValue(pending.promise);
    const view = await render(<OrderScreen />);
    await fireEvent.press(screen.getByText("View receipt"));
    await waitFor(() => expect(mockResume).toHaveBeenCalled());

    await act(async () => {
      mockFocused = false;
      view.rerender(<OrderScreen />);
    });
    await act(async () => pending.resolve(RESUME_LINK));

    expect(mockOpenAuth).not.toHaveBeenCalled();
  });

  it("does not open the browser after unmounting while the link loads", async () => {
    mockOrder = order({ state: "paid", paymentStage: null });
    const pending = deferred<typeof RESUME_LINK>();
    mockResume.mockReturnValue(pending.promise);
    const view = await render(<OrderScreen />);
    await fireEvent.press(screen.getByText("View receipt"));
    await waitFor(() => expect(mockResume).toHaveBeenCalled());

    await view.unmount();
    await act(async () => pending.resolve(RESUME_LINK));

    expect(mockOpenAuth).not.toHaveBeenCalled();
  });

  it("disables both buttons and spins the pressed one while the link loads", async () => {
    mockOrder = order({
      paymentStage: "unpaid",
      payBy: "2099-01-01T10:15:00.000Z",
    });
    const pending = deferred<typeof RESUME_LINK>();
    mockResume.mockReturnValue(pending.promise);
    await render(<OrderScreen />);
    await fireEvent.press(screen.getByText("Continue payment"));

    const primary = screen.getByRole("button", { name: "Continue payment" });
    const secondary = screen.getByRole("button", { name: "Change tickets" });
    expect(primary.props.accessibilityState).toMatchObject({
      disabled: true,
      busy: true,
    });
    expect(secondary.props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(within(primary).getByTestId("order-busy-spinner")).toBeTruthy();
    expect(within(secondary).queryByTestId("order-busy-spinner")).toBeNull();

    await act(async () => pending.resolve(RESUME_LINK));
    expect(screen.queryByText("Continue payment")).toBeTruthy();
  });

  it("spins the secondary button when it was the one pressed", async () => {
    mockOrder = order({ paymentStage: "checking" });
    const pending = deferred<typeof RESUME_LINK>();
    mockResume.mockReturnValue(pending.promise);
    await render(<OrderScreen />);
    await fireEvent.press(
      screen.getByText("Haven't paid yet? Continue payment")
    );

    const secondary = screen.getByRole("button", {
      name: "Haven't paid yet? Continue payment",
    });
    expect(secondary.props.accessibilityState).toMatchObject({
      disabled: true,
      busy: true,
    });
    const primary = screen.getByRole("button", { name: "My tickets" });
    expect(primary.props.accessibilityState).toMatchObject({ disabled: true });
    expect(within(secondary).getByTestId("order-busy-spinner")).toBeTruthy();
    expect(within(primary).queryByTestId("order-busy-spinner")).toBeNull();

    await act(async () => pending.resolve(RESUME_LINK));
  });

  it("scrolls a refunded order's View receipt to the receipt's layout", async () => {
    const scrollTo = jest
      .spyOn(ScrollView.prototype, "scrollTo")
      .mockImplementation(() => {});
    mockOrder = order({
      state: "refunded",
      paymentStage: null,
      refundedMinor: 500_000,
    });
    await render(<OrderScreen />);
    await fireEvent(screen.getByTestId("order-receipt"), "layout", {
      nativeEvent: { layout: { x: 0, y: 420, width: 320, height: 240 } },
    });
    await fireEvent.press(screen.getByText("View receipt"));

    expect(scrollTo).toHaveBeenCalledWith({ y: 404, animated: true });
  });

  it("reveals the receipt without resuming for a refunded order", async () => {
    mockOrder = order({
      state: "refunded",
      paymentStage: null,
      refundedMinor: 500_000,
    });
    await render(<OrderScreen />);
    await fireEvent.press(screen.getByText("View receipt"));

    expect(mockResume).not.toHaveBeenCalled();
    expect(screen.getByText("Receipt")).toBeTruthy();
    expect(screen.getByText("ord-1")).toBeTruthy();
  });

  it("never resumes a cancelled event from View receipt", async () => {
    mockOrder = order({
      state: "cancelled",
      paymentStage: null,
      eventCancelled: true,
      refundedMinor: 500_000,
    });
    await render(<OrderScreen />);
    await fireEvent.press(screen.getByText("View receipt"));

    expect(mockResume).not.toHaveBeenCalled();
    expect(screen.getByText("Event cancelled")).toBeTruthy();
  });

  it.each([
    [
      "Change tickets",
      order({
        paymentStage: "unpaid",
        payBy: "2099-01-01T10:15:00.000Z",
        items: [
          {
            type: "tier-1",
            name: "Regular",
            quantity: 1,
            unitPriceMinor: 500_000,
          },
          {
            type: "tier-2",
            name: "VIP",
            quantity: 2,
            unitPriceMinor: 1_000_000,
          },
        ],
      }),
    ],
    [
      "Try again",
      order({
        state: "expired",
        paymentStage: null,
        items: [
          {
            type: "tier-1",
            name: "Regular",
            quantity: 1,
            unitPriceMinor: 500_000,
          },
          {
            type: "tier-2",
            name: "VIP",
            quantity: 2,
            unitPriceMinor: 1_000_000,
          },
        ],
      }),
    ],
  ])("%s replaces this screen with Get tickets and the order's choices", async (label, value) => {
    mockOrder = value;
    await render(<OrderScreen />);
    await fireEvent.press(screen.getByText(label));

    const action = mockDispatch.mock.calls.find(
      ([called]) => called?.type === "REPLACE"
    )?.[0];
    expect(action).toMatchObject({
      type: "REPLACE",
      payload: {
        name: "GetTickets",
        params: {
          id: "evt-1",
          sessionId: "sess-1",
          quantities: { "tier-1": 1, "tier-2": 2 },
        },
      },
    });
  });

  it("opens My tickets from the checking state", async () => {
    await render(<OrderScreen />);
    await fireEvent.press(screen.getByText("My tickets"));

    const dispatched = mockDispatch.mock.calls[0]?.[0];
    const action =
      typeof dispatched === "function"
        ? dispatched({ routes: [{ name: "Order", key: "order" }] })
        : dispatched;
    expect(action).toMatchObject({
      type: "NAVIGATE",
      payload: expect.objectContaining({ name: "MyTickets" }),
    });
  });

  it("pops back to an existing My tickets instead of opening a duplicate", async () => {
    await render(<OrderScreen />);
    await fireEvent.press(screen.getByText("My tickets"));

    const dispatched = mockDispatch.mock.calls[0]?.[0];
    const action =
      typeof dispatched === "function"
        ? dispatched({
            routes: [
              { name: "DiscoverHome", key: "home" },
              { name: "MyTickets", key: "tickets" },
              { name: "Order", key: "order" },
            ],
          })
        : dispatched;
    expect(action).toMatchObject({
      type: "POP_TO",
      payload: expect.objectContaining({ name: "MyTickets" }),
    });
  });

  it("uses the existing contact support action", async () => {
    mockOrder = order({ state: "expired", paymentStage: null });
    await render(<OrderScreen />);
    await fireEvent.press(screen.getByText("Contact support"));

    expect(mockContactSupport).toHaveBeenCalled();
  });

  it.each([
    [
      "Continue payment",
      order({ paymentStage: "unpaid", payBy: "2099-01-01T10:15:00.000Z" }),
    ],
    ["View receipt", order({ state: "paid", paymentStage: null })],
  ])("starts one resume request for a double tap on %s", async (label, value) => {
    mockOrder = value;
    const pending = deferred<typeof RESUME_LINK>();
    mockResume.mockReturnValue(pending.promise);
    await render(<OrderScreen />);

    const button = screen.getByText(label);
    await fireEvent.press(button);
    await fireEvent.press(button);

    expect(mockResume).toHaveBeenCalledTimes(1);
    await act(async () => pending.resolve(RESUME_LINK));
  });

  it("opens the phone's maps with the venue and address", async () => {
    const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    mockOrder = order({ state: "paid", paymentStage: null });
    await render(<OrderScreen />);
    await fireEvent.press(screen.getByText("Directions"));

    expect(openURL).toHaveBeenCalledWith(
      expect.stringContaining(
        encodeURIComponent("Eko Centre, 12 Broad Street, Lagos")
      )
    );
  });

  it("shows Directions with only an address, and never without either", async () => {
    const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    mockOrder = order({
      state: "paid",
      paymentStage: null,
      venue: null,
      address: "12 Broad Street, Lagos",
    });
    const view = await render(<OrderScreen />);
    await fireEvent.press(screen.getByText("Directions"));
    expect(openURL).toHaveBeenCalledWith(
      expect.stringContaining(encodeURIComponent("12 Broad Street, Lagos"))
    );

    mockOrder = order({
      state: "paid",
      paymentStage: null,
      venue: null,
      address: null,
    });
    await act(async () => {
      view.rerender(<OrderScreen />);
    });
    expect(screen.queryByText("Directions")).toBeNull();
  });

  it("lists tickets, total, refund and a selectable reference in the receipt", async () => {
    mockOrder = order({
      state: "paid",
      paymentStage: null,
      refundedMinor: 500_050,
    });
    await render(<OrderScreen />);

    expect(screen.getByText("Receipt")).toBeTruthy();
    expect(screen.getAllByText("2 × Regular").length).toBeGreaterThan(0);
    expect(screen.getByText("Total · 2 tickets")).toBeTruthy();
    expect(screen.getByText("Refund")).toBeTruthy();
    expect(screen.getByText("₦5,000.50")).toBeTruthy();
    expect(screen.getByText("ord-1").props.selectable).toBe(true);
  });

  it.each([
    ["paid", order({ state: "paid", paymentStage: null }), "Receipt"],
    [
      "partly refunded",
      order({ state: "paid", paymentStage: null, refundedMinor: 500_000 }),
      "Receipt",
    ],
    [
      "refunded",
      order({ state: "refunded", paymentStage: null, refundedMinor: 500_000 }),
      "Receipt",
    ],
    [
      "cancelled event",
      order({
        state: "cancelled",
        paymentStage: null,
        eventCancelled: true,
      }),
      "Order details",
    ],
  ])("titles the section for a %s order", async (_name, value, heading) => {
    mockOrder = value;
    await render(<OrderScreen />);

    expect(screen.getByText(heading)).toBeTruthy();
    expect(screen.getByText("ord-1")).toBeTruthy();
  });

  it.each([
    ["pending", order({ paymentStage: "checking" })],
    ["expired", order({ state: "expired", paymentStage: null })],
  ])("titles the section Order details for a %s order", async (_name, value) => {
    mockOrder = value;
    await render(<OrderScreen />);

    expect(screen.getByText("Order details")).toBeTruthy();
    expect(screen.queryByText("Receipt")).toBeNull();
  });

  it("shows a Fees row when the amount is higher than the ticket lines", async () => {
    mockOrder = order({
      state: "paid",
      paymentStage: null,
      amountMinor: 1_050_000,
    });
    await render(<OrderScreen />);

    expect(screen.getByText("Fees")).toBeTruthy();
    const fees = screen.getByText("Fees").parent;
    expect(fees && within(fees).getByText("₦500")).toBeTruthy();
    const total = screen.getByText("Total · 2 tickets").parent;
    expect(total && within(total).getByText("₦10,500")).toBeTruthy();
  });

  it("totals the ticket lines when the amount is null", async () => {
    mockOrder = order({
      state: "paid",
      paymentStage: null,
      amountMinor: null,
    });
    await render(<OrderScreen />);

    expect(screen.queryByText("Fees")).toBeNull();
    const total = screen.getByText("Total · 2 tickets").parent;
    expect(total && within(total).getByText("₦10,000")).toBeTruthy();
  });

  it("renders an old order with no ticket names, venue or image", async () => {
    mockOrder = order({
      state: "paid",
      paymentStage: null,
      venue: null,
      address: null,
      imageUrl: null,
      items: [
        { type: "tier-1", name: null, quantity: 2, unitPriceMinor: 500_000 },
      ],
    });
    await render(<OrderScreen />);

    expect(screen.getAllByText("Lagos Live").length).toBeGreaterThan(0);
    expect(screen.getAllByText("2 × Ticket").length).toBeGreaterThan(0);
    expect(screen.queryByText("Directions")).toBeNull();
    expect(screen.getByText("ord-1")).toBeTruthy();
  });
});

describe("OrderScreen polling", () => {
  it("stops polling once the order is paid", async () => {
    const view = await render(<OrderScreen />);

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(mockRefetch).toHaveBeenCalledTimes(1);

    mockOrder = order({
      state: "paid",
      paymentStage: null,
      pointsAwarded: 100,
    });
    await act(async () => {
      view.rerender(<OrderScreen />);
    });

    await act(async () => {
      jest.advanceTimersByTime(20_000);
    });
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("times the next poll from the last response", async () => {
    const response = deferred<void>();
    mockRefetch.mockReturnValueOnce(response.promise);
    await render(<OrderScreen />);

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(mockRefetch).toHaveBeenCalledTimes(1);

    await act(async () => {
      jest.advanceTimersByTime(15_000);
    });
    expect(mockRefetch).toHaveBeenCalledTimes(1);

    await act(async () => {
      response.resolve();
    });
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(mockRefetch).toHaveBeenCalledTimes(2);
  });

  it("stops polling when the screen loses focus", async () => {
    const view = await render(<OrderScreen />);

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(mockRefetch).toHaveBeenCalledTimes(1);

    mockFocused = false;
    await act(async () => {
      view.rerender(<OrderScreen />);
    });

    await act(async () => {
      jest.advanceTimersByTime(15_000);
    });
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("polls only while the app is in the foreground", async () => {
    await render(<OrderScreen />);

    await act(async () => {
      appStateListener?.("background");
    });
    await act(async () => {
      jest.advanceTimersByTime(15_000);
    });
    expect(mockRefetch).not.toHaveBeenCalled();

    await act(async () => {
      appStateListener?.("active");
    });
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it("keeps a pending order on screen when a poll fails", async () => {
    const view = await render(<OrderScreen />);
    expect(screen.getByText("Shows is checking your payment")).toBeTruthy();

    mockOrderError = new Error("network");
    await act(async () => {
      view.rerender(<OrderScreen />);
    });

    expect(screen.getByText("Shows is checking your payment")).toBeTruthy();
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

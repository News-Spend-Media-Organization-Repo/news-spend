import { StackRouter } from "@react-navigation/routers";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import type { ReactNode } from "react";

import { GetTicketsScreen } from "../GetTickets";
import type { TicketTier } from "../selection";

jest.mock("@orpc/client", () => ({
  isDefinedError: (error: { defined?: boolean }) => error?.defined === true,
}));

const mockNavigate = jest.fn();
const mockDispatched = jest.fn();
const mockCheckout = jest.fn();
const mockBookingDetails = jest.fn();
const mockGet = jest.fn();
const mockInventory = jest.fn();
const mockOpenAuth = jest.fn();

let mockUser: { id: string; isAnonymous?: boolean } | null = null;
let mockParams: Record<string, unknown> = {};
let mockRoutes: Array<{ key: string; name: string; params?: object }> = [];

const mockNavigation = {
  navigate: mockNavigate,
  dispatch: (action: unknown) =>
    mockDispatched(
      typeof action === "function"
        ? action({ routes: mockRoutes, index: mockRoutes.length - 1 })
        : action
    ),
};

jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/routers"),
  useNavigation: () => mockNavigation,
  useRoute: () => ({ key: "get-tickets", params: mockParams }),
}));

jest.mock("#/lib/orpc", () => {
  const query = (name: string, load: (input: unknown) => unknown) => ({
    key: ({ input }: { input?: unknown } = {}) =>
      input === undefined ? [name] : [name, input],
    queryKey: () => [name],
    queryOptions: ({ input, ...rest }: { input?: unknown } = {}) => ({
      queryKey: input === undefined ? [name] : [name, input],
      queryFn: () => load(input),
      ...rest,
    }),
  });
  return {
    orpc: {
      events: {
        list: { key: () => ["list"] },
        get: query("get", (input) => mockGet(input)),
        inventory: query("inventory", (input) => mockInventory(input)),
        bookingDetails: query("bookingDetails", () => mockBookingDetails()),
        checkout: {
          mutationOptions: (options: object) => ({
            mutationFn: (input: unknown) => mockCheckout(input),
            ...options,
          }),
        },
      },
    },
  };
});

jest.mock("valtio", () => ({ useSnapshot: () => ({ user: mockUser }) }));
jest.mock("#/state/auth", () => ({ authState: {} }));
jest.mock("#/state/route-state", () => ({ useTabBarHeight: () => 83 }));
jest.mock("expo-linking", () => ({ createURL: () => "news-spend://" }));
jest.mock("expo-web-browser", () => ({
  openAuthSessionAsync: (...args: unknown[]) => mockOpenAuth(...args),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}));
jest.mock("#/components/heroui/icon", () => ({ Icon: () => null }));
jest.mock("#/components", () => ({ ScreenHeader: () => null }));
jest.mock("#/components/heroui/image", () => ({ Image: () => null }));
jest.mock("#/components/heroui/screen", () => ({
  Screen: ({ children }: { children: ReactNode }) => children,
}));
// Every `heroui-native/*` path without a mock file of its own is this module.
jest.mock("heroui-native", () => {
  const { Text } = require("react-native");
  const Pass = ({ children }: { children: ReactNode }) => children;
  const BottomSheet = ({
    children,
    isOpen,
  }: {
    children: ReactNode;
    isOpen: boolean;
  }) => (isOpen ? children : null);
  BottomSheet.Portal = Pass;
  BottomSheet.Overlay = () => null;
  BottomSheet.Content = Pass;
  BottomSheet.Title = Text;
  BottomSheet.Description = Text;
  return {
    ...jest.requireActual("heroui-native"),
    BottomSheet,
    Skeleton: () => null,
    useBottomSheetAwareHandlers: () => ({}),
  };
});

const session = (overrides = {}) => ({
  id: "fri",
  eventId: "evt-1",
  // Friday 16 January, 7:00 PM in Lagos.
  startsAt: "2099-01-16T18:00:00.000Z",
  endsAt: null as string | null,
  timezone: "Africa/Lagos",
  salesOpen: true,
  revision: "7" as string | null,
  ...overrides,
});
const friday = session();
const saturday = session({ id: "sat", startsAt: "2099-01-17T18:00:00.000Z" });

const event = (overrides = {}) => ({
  id: "evt-1",
  title: "Lagos Live",
  venue: "Eko Centre",
  city: "Lagos",
  startsAt: friday.startsAt,
  endsAt: null as string | null,
  onSale: true,
  sessions: [friday],
  ...overrides,
});

const regular = (overrides: Partial<TicketTier> = {}): TicketTier => ({
  id: "regular",
  name: "Regular",
  priceMinor: 500_000,
  available: 50,
  soldOut: false,
  ...overrides,
});
const vip = (overrides: Partial<TicketTier> = {}) =>
  regular({ id: "vip", name: "VIP", priceMinor: 1_500_000, ...overrides });

let stock: Record<string, TicketTier[]> = {};
let client: QueryClient;

const failure = (code: string, message = code) =>
  Object.assign(new Error(message), { code, defined: true });
const deferred = <T,>() => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
const inventoryOf = (tiers: TicketTier[]) => ({
  tiers,
  soldOut: tiers.every((tier) => tier.soldOut),
});

const tree = () => (
  <QueryClientProvider client={client}>
    <GetTicketsScreen route={{ params: { id: "evt-1" } }} />
  </QueryClientProvider>
);
const show = async (ready = "Regular") => {
  const view = await render(tree());
  await screen.findByText(ready);
  return view;
};
const add = (name: string) =>
  fireEvent.press(screen.getByLabelText(new RegExp(`^Add one ${name},`)));
const payButton = (label = "Pay on Shows") =>
  screen.getByRole("button", { name: label });
const pay = (label?: string) => fireEvent.press(payButton(label));
const pickSaturday = () =>
  fireEvent.press(screen.getByLabelText("Saturday 17 January, 7:00 PM"));
const wentToOrder = (reference = "ref-1") =>
  waitFor(() =>
    expect(mockDispatched).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "REPLACE",
        payload: { name: "Order", params: { reference } },
      })
    )
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockUser = { id: "user-1", isAnonymous: false };
  mockParams = { id: "evt-1" };
  mockRoutes = [
    { key: "event", name: "EventDetail" },
    { key: "get-tickets", name: "GetTickets" },
  ];
  stock = { fri: [regular()], sat: [regular()] };
  client = new QueryClient({
    // Unused data is kept 5 minutes by default, and that timer keeps Jest running.
    defaultOptions: {
      queries: { retry: false, gcTime: Number.POSITIVE_INFINITY },
      mutations: { retry: false, gcTime: Number.POSITIVE_INFINITY },
    },
  });
  mockGet.mockImplementation(async () => event());
  mockInventory.mockImplementation(async ({ sessionId }) =>
    inventoryOf(stock[sessionId] ?? [])
  );
  mockBookingDetails.mockResolvedValue({
    email: "ada@example.com",
    name: "Ada Sample",
    needsName: false,
    needsPhone: false,
  });
  mockCheckout.mockResolvedValue({
    reference: "ref-1",
    checkoutUrl: "https://shows.test/checkout/1",
    expiresAt: "2099-01-01T10:15:00.000Z",
    returnUrl: "https://cms.staging.test/events/return",
    reused: false,
  });
  mockOpenAuth.mockResolvedValue({ type: "success" });
});

afterEach(() => {
  client.clear();
});

describe("choosing", () => {
  it("picks the first date on sale that has not started", async () => {
    mockGet.mockResolvedValue(
      event({
        sessions: [
          session({
            id: "started",
            startsAt: new Date(Date.now() - 3_600_000).toISOString(),
          }),
          session({ id: "closed", salesOpen: false }),
          saturday,
        ],
      })
    );
    await show();

    expect(
      screen.getByLabelText("Saturday 17 January, 7:00 PM").props
        .accessibilityState
    ).toMatchObject({ checked: true });
    expect(screen.getByText("Sat 17 Jan, 7:00 PM")).toBeTruthy();
  });

  it("shows no picker for one date, and one type starts at 1", async () => {
    await show();

    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByText("1 × Regular")).toBeTruthy();
    expect(screen.getAllByText("₦5,000").length).toBeGreaterThan(1);
    expect(
      screen.getByText("Plus a payment fee, shown before you pay")
    ).toBeTruthy();
  });

  it("starts several types at 0 and sends every chosen line", async () => {
    stock.fri = [regular(), vip()];
    await show();
    expect(payButton().props.accessibilityState?.disabled).toBe(true);

    await add("Regular");
    await add("Regular");
    await add("VIP");
    expect(screen.getByText("2 × Regular, 1 × VIP")).toBeTruthy();
    expect(screen.getAllByText("₦25,000").length).toBeGreaterThan(0);
    await pay();

    await wentToOrder();
    expect(mockCheckout).toHaveBeenCalledWith({
      eventId: "evt-1",
      sessionId: "fri",
      sessionRevision: "7",
      tickets: [
        { type: "regular", quantity: 2 },
        { type: "vip", quantity: 1 },
      ],
      booking: undefined,
    });
  });

  it("names the type and count on each stepper and stops at four", async () => {
    await show();
    for (let taps = 0; taps < 5; taps += 1) {
      await fireEvent.press(screen.getByLabelText(/^Add one Regular/));
    }

    expect(screen.getByLabelText("Add one Regular, 4 selected")).toBeTruthy();
    expect(
      screen.getByLabelText("Remove one Regular, 4 selected")
    ).toBeTruthy();
  });

  it("counts what is left only at 20 or fewer", async () => {
    stock.fri = [
      regular({ available: 21 }),
      vip({ available: 20 }),
      regular({ id: "table", name: "Table", available: 0, soldOut: true }),
    ];
    await show();

    expect(screen.getByText("Only 20 left")).toBeTruthy();
    expect(screen.queryByText("Only 21 left")).toBeNull();
    expect(screen.getByText("Sold out")).toBeTruthy();
    expect(screen.queryByLabelText(/^Add one Table/)).toBeNull();
  });

  it("says Free, without a fee, for a free order", async () => {
    stock.fri = [regular({ priceMinor: 0 })];
    await show();

    expect(screen.getAllByText("Free").length).toBeGreaterThan(1);
    expect(screen.queryByText(/payment fee/)).toBeNull();
    expect(payButton("Get tickets")).toBeTruthy();
  });

  it("never calls an empty choice free", async () => {
    stock.fri = [regular(), vip()];
    await show();

    expect(screen.queryByText("Free")).toBeNull();
  });

  it("fills in the choices it was opened with", async () => {
    mockGet.mockResolvedValue(event({ sessions: [friday, saturday] }));
    mockParams = { id: "evt-1", sessionId: "sat", quantities: { regular: 3 } };
    await show();

    expect(screen.getByText("Sat 17 Jan, 7:00 PM")).toBeTruthy();
    expect(screen.getByText("3 × Regular")).toBeTruthy();
  });

  it("empties a date that is no longer on sale instead of moving it", async () => {
    mockGet.mockResolvedValue(
      event({ sessions: [session({ salesOpen: false }), saturday] })
    );
    mockParams = { id: "evt-1", sessionId: "fri", quantities: { regular: 1 } };
    await show("Friday is no longer on sale");

    expect(screen.getByText("Choose a date")).toBeTruthy();
    expect(payButton().props.accessibilityState?.disabled).toBe(true);
    await pickSaturday();
    expect(await screen.findByText("1 × Regular")).toBeTruthy();
    expect(screen.queryByText("Friday is no longer on sale")).toBeNull();
  });
});

describe("changing date", () => {
  beforeEach(() => {
    mockGet.mockResolvedValue(event({ sessions: [friday, saturday] }));
    stock.fri = [regular(), vip()];
  });

  it("keeps what fits and names a type that sold out", async () => {
    stock.sat = [regular({ available: 0, soldOut: true }), vip()];
    await show();
    await add("Regular");
    await add("VIP");
    await pickSaturday();

    expect(
      await screen.findByText("Regular just sold out for Saturday")
    ).toBeTruthy();
    expect(screen.getByText("1 × VIP")).toBeTruthy();
  });

  it("says how many are left rather than sold out", async () => {
    stock.sat = [regular({ available: 1 }), vip()];
    await show();
    await add("Regular");
    await add("Regular");
    await pickSaturday();

    expect(
      await screen.findByText("Only 1 Regular left for Saturday")
    ).toBeTruthy();
    expect(screen.getByText("Choose again")).toBeTruthy();
  });

  it("names a type the new date does not have, and picks nothing else", async () => {
    stock.sat = [vip()];
    await show();
    await add("Regular");
    await pickSaturday();

    expect(
      await screen.findByText("Regular isn't available for Saturday")
    ).toBeTruthy();
    expect(screen.queryByText(/× VIP/)).toBeNull();
    expect(payButton().props.accessibilityState?.disabled).toBe(true);
  });

  it("keeps Pay disabled while the new prices load", async () => {
    const loading = deferred<ReturnType<typeof inventoryOf>>();
    mockInventory.mockImplementation(({ sessionId }) =>
      sessionId === "sat"
        ? loading.promise
        : Promise.resolve(inventoryOf(stock.fri as TicketTier[]))
    );
    await show();
    await add("Regular");
    await pickSaturday();

    expect(screen.getByText("Checking prices…")).toBeTruthy();
    expect(payButton().props.accessibilityState?.disabled).toBe(true);
    await pay();
    expect(mockCheckout).not.toHaveBeenCalled();

    await act(async () => loading.resolve(inventoryOf([regular()])));
    await waitFor(() =>
      expect(payButton().props.accessibilityState?.disabled).toBeFalsy()
    );
    await pay();
    await wentToOrder();
    expect(mockCheckout.mock.calls[0][0].sessionId).toBe("sat");
  });

  it("offers a retry when the new prices fail, with Pay disabled", async () => {
    mockInventory.mockImplementation(({ sessionId }) =>
      sessionId === "sat"
        ? Promise.reject(new Error("network"))
        : Promise.resolve(inventoryOf(stock.fri as TicketTier[]))
    );
    await show();
    await add("Regular");
    await pickSaturday();

    const retry = await screen.findByText("Retry");
    expect(payButton().props.accessibilityState?.disabled).toBe(true);

    mockInventory.mockResolvedValue(inventoryOf([regular()]));
    await fireEvent.press(retry);
    expect(await screen.findByText("1 × Regular")).toBeTruthy();
  });

  it("does not trust prices saved long ago until they are refreshed", async () => {
    const loading = deferred<ReturnType<typeof inventoryOf>>();
    client.setQueryData(
      ["inventory", { eventId: "evt-1", sessionId: "fri", revision: "7" }],
      inventoryOf([regular({ priceMinor: 100 })]),
      { updatedAt: Date.now() - 3_600_000 }
    );
    mockInventory.mockReturnValue(loading.promise);
    await show();

    expect(payButton().props.accessibilityState?.disabled).toBe(true);
    await act(async () => loading.resolve(inventoryOf([regular()])));
    expect(await screen.findByText("1 × Regular")).toBeTruthy();
  });
});

describe("signing in", () => {
  it.each([
    ["a guest", { id: "guest", isAnonymous: true }],
    ["someone signed out", null],
  ])("asks %s to sign in, and keeps the choices", async (_who, user) => {
    mockUser = user;
    const view = await show();
    await add("Regular");
    await pay();

    expect(screen.getByText("Sign in to get your tickets")).toBeTruthy();
    expect(mockCheckout).not.toHaveBeenCalled();
    expect(mockBookingDetails).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText("Sign in"));
    expect(mockNavigate).toHaveBeenCalledWith("SignIn", { redirect: true });
    expect(screen.queryByText("Sign in to get your tickets")).toBeNull();

    // Signing in empties the query cache underneath this screen.
    mockUser = { id: "user-1", isAnonymous: false };
    await act(() => client.clear());
    await view.rerender(tree());

    expect(await screen.findByText("Booking as ada@example.com")).toBeTruthy();
    expect(await screen.findByText("2 × Regular")).toBeTruthy();
    await waitFor(() =>
      expect(payButton().props.accessibilityState?.disabled).toBeFalsy()
    );
    await pay();
    await wentToOrder();
  });

  it("asks again when the server no longer knows the buyer", async () => {
    mockCheckout.mockRejectedValue(failure("FORBIDDEN"));
    await show();
    await pay();

    expect(await screen.findByText("Sign in to get your tickets")).toBeTruthy();
  });

  it("fetches booking details again for a different account", async () => {
    const view = await show();
    expect(await screen.findByText("Booking as ada@example.com")).toBeTruthy();

    const next = deferred<object>();
    mockBookingDetails.mockReturnValue(next.promise);
    mockUser = { id: "user-2", isAnonymous: false };
    await view.rerender(tree());
    expect(screen.queryByText("Booking as ada@example.com")).toBeNull();

    await act(async () =>
      next.resolve({
        email: "bola@example.com",
        name: "Bola",
        needsName: false,
        needsPhone: false,
      })
    );
    expect(await screen.findByText("Booking as bola@example.com")).toBeTruthy();
  });
});

describe("booking details", () => {
  const needs = (needsName: boolean, needsPhone: boolean) =>
    mockBookingDetails.mockResolvedValue({
      email: "ada@example.com",
      name: null,
      needsName,
      needsPhone,
    });

  it.each([
    [false, true, { phone: "0803 123 4567" }],
    [true, false, { name: "Ada Sample" }],
    [true, true, { name: "Ada Sample", phone: "0803 123 4567" }],
  ])("asks only for what is missing (name %s, phone %s)", async (name, phone, booking) => {
    needs(name, phone);
    await show();
    await pay();
    await screen.findByText("Who's the booking for?");
    expect(mockCheckout).not.toHaveBeenCalled();

    const nameField = screen.queryByLabelText("First and last name");
    const phoneField = screen.queryByLabelText("Phone number");
    expect(nameField !== null).toBe(name);
    expect(phoneField !== null).toBe(phone);
    if (nameField) {
      await fireEvent.changeText(nameField, "Ada Sample");
    }
    if (phoneField) {
      await fireEvent.changeText(phoneField, "0803 123 4567");
    }
    await fireEvent.press(screen.getByText("Save and pay"));

    await wentToOrder();
    expect(mockCheckout).toHaveBeenCalledWith(
      expect.objectContaining({ booking })
    );
  });

  it("catches a one-word name before asking the server", async () => {
    needs(true, false);
    await show();
    await pay();
    await fireEvent.changeText(
      await screen.findByLabelText("First and last name"),
      "Ada"
    );
    await fireEvent.press(screen.getByText("Save and pay"));

    expect(
      screen.getByText("Enter both your first and last name.")
    ).toBeTruthy();
    expect(mockCheckout).not.toHaveBeenCalled();
  });

  it("reopens the sheet on the detail the server refused", async () => {
    needs(false, true);
    mockCheckout.mockRejectedValueOnce(
      failure(
        "BAD_REQUEST",
        "Add a phone number to your account to buy tickets."
      )
    );
    await show();
    await pay();
    await fireEvent.changeText(
      await screen.findByLabelText("Phone number"),
      "0803123456x"
    );
    await fireEvent.press(screen.getByText("Save and pay"));

    expect(
      await screen.findByText("Enter a valid phone number, like 0803 123 4567.")
    ).toBeTruthy();
    expect(screen.getByLabelText("Phone number").props.value).toBe(
      "0803123456x"
    );
    expect(mockOpenAuth).not.toHaveBeenCalled();
    expect(
      screen.queryByText("We couldn't start checkout. Please try again.")
    ).toBeNull();
  });

  it("lets the server say what is missing when the details won't load", async () => {
    mockBookingDetails.mockRejectedValue(new Error("network"));
    mockCheckout.mockRejectedValueOnce(
      failure("BAD_REQUEST", "Add your first and last name to buy tickets.")
    );
    await show();
    await pay();

    expect(await screen.findByLabelText("First and last name")).toBeTruthy();
    expect(screen.queryByLabelText("Phone number")).toBeNull();
  });
});

describe("stock changes at checkout", () => {
  beforeEach(() => {
    mockCheckout.mockRejectedValue(failure("INSUFFICIENT_STOCK"));
  });

  it("refetches, clears the affected type and names it", async () => {
    stock.fri = [regular(), vip()];
    await show();
    await add("Regular");
    await add("VIP");
    stock.fri = [regular({ available: 0, soldOut: true }), vip()];
    const before = mockInventory.mock.calls.length;
    await pay();

    expect(
      await screen.findByText("Regular just sold out for Friday")
    ).toBeTruthy();
    expect(mockInventory.mock.calls.length).toBeGreaterThan(before);
    expect(screen.getByText("1 × VIP")).toBeTruthy();
    expect(mockOpenAuth).not.toHaveBeenCalled();
  });

  it("clears the choice when the refetched stock does not explain it", async () => {
    // Stock reads are cached for a few seconds on the server.
    await show();
    await add("Regular");
    await pay();

    expect(
      await screen.findByText("Those tickets are no longer available")
    ).toBeTruthy();
    expect(screen.getByText("Choose again")).toBeTruthy();
    expect(payButton().props.accessibilityState?.disabled).toBe(true);
  });

  it("empties a date that closed during checkout", async () => {
    mockGet.mockResolvedValueOnce(event({ sessions: [friday, saturday] }));
    await show();
    mockGet.mockResolvedValue(
      event({ sessions: [session({ salesOpen: false }), saturday] })
    );
    await pay();

    expect(await screen.findByText("Friday is no longer on sale")).toBeTruthy();
    expect(screen.getByText("Choose a date")).toBeTruthy();
  });
});

describe("leaving for Shows", () => {
  it("opens the app's own checkout session and replaces this screen", async () => {
    await show();
    await pay();

    await wentToOrder();
    expect(mockOpenAuth).toHaveBeenCalledWith(
      "https://shows.test/checkout/1",
      "news-spend://",
      { preferEphemeralSession: true }
    );
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("shows the order even when the browser is dismissed", async () => {
    mockOpenAuth.mockResolvedValue({ type: "dismiss" });
    await show();
    await pay();

    await wentToOrder();
    expect(screen.queryByText(/Checkout closed/)).toBeNull();
  });

  it("shows the order when the browser cannot open", async () => {
    mockOpenAuth.mockRejectedValue(new Error("no browser"));
    await show();
    await pay();

    await wentToOrder();
  });

  it("goes straight to an order the buyer already had", async () => {
    mockCheckout.mockResolvedValue({
      reference: "ref-1",
      checkoutUrl: "https://shows.test/checkout/1",
      reused: true,
    });
    await show();
    await pay();

    await wentToOrder();
    expect(mockOpenAuth).not.toHaveBeenCalled();
  });

  it("uses the raw reference so the in-app lookup matches", async () => {
    mockCheckout.mockResolvedValue({
      reference: "ref/1?x",
      checkoutUrl: "https://shows.test/checkout/1",
      reused: false,
    });
    await show();
    await pay();

    await wentToOrder("ref/1?x");
  });

  it("does not add a second order screen when the return link came first", async () => {
    mockOpenAuth.mockImplementation(async () => {
      mockRoutes = [
        ...mockRoutes,
        { key: "order", name: "Order", params: { reference: "ref-1" } },
      ];
      return { type: "success" };
    });
    await show();
    await pay();

    await waitFor(() => expect(mockDispatched).toHaveBeenCalledTimes(1));
    const action = mockDispatched.mock.calls[0][0];
    expect(action.type).toBe("RESET");
    expect(action.payload.index).toBe(1);
    expect(
      action.payload.routes.map((route: { key: string }) => route.key)
    ).toEqual(["event", "order"]);

    // The real router accepts it, so Back from the order is the event.
    const router = StackRouter({});
    const routeNames = ["EventDetail", "GetTickets", "Order"];
    const state = router.getRehydratedState(
      { routes: mockRoutes, index: 2 },
      { routeNames, routeParamList: {}, routeGetIdList: {} }
    );
    const next = router.getStateForAction(
      state,
      { ...action, source: "get-tickets" },
      { routeNames, routeParamList: {}, routeGetIdList: {} }
    );
    expect(next?.routes.map(({ name }) => name)).toEqual([
      "EventDetail",
      "Order",
    ]);
  });

  it("drops every route above an order already in the stack", async () => {
    mockOpenAuth.mockImplementation(async () => {
      mockRoutes = [
        ...mockRoutes,
        { key: "order", name: "Order", params: { reference: "ref-1" } },
        { key: "sign-in", name: "SignIn" },
        { key: "details", name: "SomeSheet" },
      ];
      return { type: "success" };
    });
    await show();
    await pay();

    await waitFor(() => expect(mockDispatched).toHaveBeenCalledTimes(1));
    const action = mockDispatched.mock.calls[0][0];
    expect(action.type).toBe("RESET");
    expect(
      action.payload.routes.map((route: { key: string }) => route.key)
    ).toEqual(["event", "order"]);
  });

  it("only says checkout closed when there is no order to show", async () => {
    mockCheckout.mockResolvedValue({
      reference: "",
      checkoutUrl: "https://shows.test/checkout/1",
      reused: false,
    });
    await show();
    await pay();

    expect(
      await screen.findByText(
        "Checkout closed. You can try again whenever you're ready."
      )
    ).toBeTruthy();
    expect(mockDispatched).not.toHaveBeenCalled();
  });

  it("starts one checkout for a double tap", async () => {
    const starting = deferred<object>();
    mockCheckout.mockReturnValue(starting.promise);
    await show();
    await screen.findByText("Booking as ada@example.com");
    const button = payButton();
    await act(() => {
      fireEvent.press(button);
      fireEvent.press(button);
    });
    await waitFor(() => expect(mockCheckout).toHaveBeenCalled());
    await fireEvent.press(payButton());

    expect(mockCheckout).toHaveBeenCalledTimes(1);
    // What is being paid for cannot change underneath the request.
    await add("Regular");
    expect(screen.getByText("1 × Regular")).toBeTruthy();
    await act(async () =>
      starting.resolve({ reference: "ref-1", checkoutUrl: "x", reused: true })
    );
  });

  it("opens nothing once the buyer has left the screen", async () => {
    const starting = deferred<object>();
    mockCheckout.mockReturnValue(starting.promise);
    const view = await show();
    await pay();
    await waitFor(() => expect(mockCheckout).toHaveBeenCalled());
    await view.unmount();
    await act(async () =>
      starting.resolve({
        reference: "ref-1",
        checkoutUrl: "https://shows.test/checkout/1",
        reused: false,
      })
    );

    expect(mockOpenAuth).not.toHaveBeenCalled();
    expect(mockDispatched).not.toHaveBeenCalled();
  });

  it("offers a retry with the same selection after a failure", async () => {
    mockCheckout.mockRejectedValueOnce(new Error("network"));
    await show();
    await pay();
    expect(
      await screen.findByText("We couldn't start checkout. Please try again.")
    ).toBeTruthy();
    await waitFor(() =>
      expect(payButton().props.accessibilityState?.disabled).toBeFalsy()
    );
    await pay();

    await wentToOrder();
    expect(mockCheckout.mock.calls[1]).toEqual(mockCheckout.mock.calls[0]);
  });

  it("says to wait after too many attempts", async () => {
    mockCheckout.mockRejectedValue(failure("TOO_MANY_REQUESTS"));
    await show();
    await pay();

    expect(
      await screen.findByText(
        "Too many tries. Please wait a minute and try again."
      )
    ).toBeTruthy();
  });

  it("treats an unknown BAD_REQUEST as a failed start", async () => {
    mockCheckout.mockRejectedValue(
      failure("BAD_REQUEST", "Something the app does not know")
    );
    await show();
    await pay();

    expect(
      await screen.findByText("We couldn't start checkout. Please try again.")
    ).toBeTruthy();
    expect(screen.queryByText("Who's the booking for?")).toBeNull();
    expect(mockOpenAuth).not.toHaveBeenCalled();
  });
});

describe("a choice that changes before paying", () => {
  beforeEach(() => {
    stock.fri = [regular(), vip()];
  });

  it("closes the details sheet and sends nothing when Save and pay sees a new choice", async () => {
    mockBookingDetails.mockResolvedValue({
      email: "ada@example.com",
      name: null,
      needsName: true,
      needsPhone: false,
    });
    await show();
    await add("Regular");
    await pay();
    await screen.findByText("Who's the booking for?");

    await add("Regular");
    await fireEvent.changeText(
      screen.getByLabelText("First and last name"),
      "Ada Sample"
    );
    await fireEvent.press(screen.getByText("Save and pay"));

    expect(
      await screen.findByText(
        "Your tickets changed. Check the total and try again."
      )
    ).toBeTruthy();
    expect(screen.queryByText("Who's the booking for?")).toBeNull();
    expect(mockCheckout).not.toHaveBeenCalled();
  });

  it("does not open the details sheet over a total that changed while it was requested", async () => {
    const details = deferred<object>();
    mockBookingDetails.mockReturnValue(details.promise);
    await show();
    await add("Regular");
    await pay();
    await waitFor(() => expect(mockBookingDetails).toHaveBeenCalled());

    stock.fri = [regular({ priceMinor: 700_000 })];
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["inventory"] });
    });
    await screen.findAllByText("₦7,000");
    await act(async () =>
      details.resolve({
        email: "ada@example.com",
        name: null,
        needsName: true,
        needsPhone: false,
      })
    );

    expect(
      await screen.findByText(
        "Your tickets changed. Check the total and try again."
      )
    ).toBeTruthy();
    expect(screen.queryByText("Who's the booking for?")).toBeNull();
    expect(mockCheckout).not.toHaveBeenCalled();
  });
});

describe("loading the event", () => {
  it("offers a retry when the event fails to load", async () => {
    mockGet.mockRejectedValueOnce(new Error("network"));
    await show("We couldn't load this event");
    await fireEvent.press(screen.getByText("Retry"));

    expect(await screen.findByText("Regular")).toBeTruthy();
  });

  it.each([
    ["Sold out", event({ onSale: false })],
    [
      "Ended",
      event({
        endsAt: new Date(Date.now() - 3_600_000).toISOString(),
      }),
    ],
    ["Not on sale", event({ sessions: [session({ salesOpen: false })] })],
  ])("disables the button and shows %s when the event is closed", async (label, closed) => {
    mockGet.mockResolvedValue(closed);
    await render(tree());

    await screen.findByText(label);
    const button = payButton(label);
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getAllByText(label)).toHaveLength(1);
    expect(screen.queryByText("Pick tickets to continue")).toBeNull();
    expect(screen.queryByText("Pay on Shows")).toBeNull();
    expect(screen.queryByText("Get tickets")).toBeNull();
    await pay(label);
    expect(mockCheckout).not.toHaveBeenCalled();
  });

  it("disables the button and explains in the summary when the date has no revision", async () => {
    mockGet.mockResolvedValue(
      event({ sessions: [session({ revision: null })] })
    );
    await render(tree());

    await screen.findByText("Regular");
    expect(
      screen.getAllByText("This date can't be booked right now")
    ).toHaveLength(1);
    const button = payButton("Pay on Shows");
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.queryByText("Pick tickets to continue")).toBeNull();
    await pay("Pay on Shows");
    expect(mockCheckout).not.toHaveBeenCalled();
  });

  it("keeps the free normal label when the date has no revision", async () => {
    stock.fri = [regular({ priceMinor: 0 })];
    mockGet.mockResolvedValue(
      event({ sessions: [session({ revision: null })] })
    );
    await render(tree());

    await screen.findAllByText("Free");
    expect(
      screen.getByText("This date can't be booked right now")
    ).toBeTruthy();
    expect(payButton("Get tickets").props.accessibilityState).toMatchObject({
      disabled: true,
    });
  });
});

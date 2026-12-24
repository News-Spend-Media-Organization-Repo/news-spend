import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";

import { EventDetailScreen } from "../EventDetail";

jest.mock("@orpc/client", () => ({
  isDefinedError: (error: { defined?: boolean }) => error?.defined === true,
}));

const mockNavigate = jest.fn();
const DAY = 24 * 60 * 60 * 1000;
const from = (days: number) => new Date(Date.now() + days * DAY).toISOString();

const session = (overrides = {}) => ({
  id: "sess-1",
  eventId: "evt-1",
  startsAt: "2099-01-16T18:00:00.000Z",
  endsAt: null as string | null,
  timezone: "Africa/Lagos",
  salesOpen: true,
  revision: "7",
  ...overrides,
});

const event = (overrides = {}) => ({
  id: "evt-1",
  title: "Lagos Live",
  description: "A long evening of music",
  venue: "Eko Centre",
  city: "Lagos",
  imageUrl: null,
  startsAt: "2099-01-16T18:00:00.000Z",
  endsAt: null as string | null,
  fromPriceMinor: 500_000 as number | null,
  onSale: true,
  pointsFrom: 150,
  sessions: [session()],
  ...overrides,
});

let mockEvent = event();
let mockPlaceholder = false;
const mockInventory = {
  tiers: [
    {
      id: "regular",
      name: "Regular",
      priceMinor: 700_000,
      available: 9,
      soldOut: false,
    },
  ],
  soldOut: false,
};

jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
  useRoute: () => ({ params: { id: "evt-1" } }),
}));
jest.mock("@tanstack/react-query", () => ({
  useQuery: (options: { input: object }) => ({
    // The page must not show prices per type, even when they are there.
    data: "eventId" in options.input ? mockInventory : mockEvent,
    error: null,
    isPending: false,
    isPlaceholderData: mockPlaceholder,
    refetch: jest.fn(),
  }),
  useMutation: () => ({ isPending: false }),
  useQueryClient: () => ({
    getQueriesData: () => [],
    prefetchQuery: jest.fn(),
  }),
}));
jest.mock("#/lib/orpc", () => ({
  orpc: {
    events: {
      checkout: { mutationOptions: () => ({}) },
      get: { queryOptions: (options: unknown) => options },
      inventory: { queryOptions: (options: unknown) => options },
    },
  },
}));
jest.mock("#/state/auth", () => ({ authState: {} }));
jest.mock("valtio", () => ({ useSnapshot: () => ({ user: null }) }));
jest.mock("expo-web-browser", () => ({}));
jest.mock("#/state/route-state", () => ({ useTabBarHeight: () => 83 }));
jest.mock("#/components/heroui/icon", () => ({ Icon: () => null }));
jest.mock("#/components", () => ({ ScreenHeader: () => null }));
jest.mock("#/components/heroui/image", () => ({ Image: () => null }));
jest.mock("#/components/heroui/screen", () => ({
  Screen: ({ children }: { children: ReactNode }) => children,
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockEvent = event();
  mockPlaceholder = false;
});

describe("EventDetail", () => {
  it("cuts a long description to four lines until Read more", async () => {
    await render(<EventDetailScreen />);
    const description = () => screen.getByTestId("event-description");

    expect(description().props.numberOfLines).toBe(4);
    await fireEvent(
      screen.getByTestId("event-description-measure", {
        includeHiddenElements: true,
      }),
      "textLayout",
      { nativeEvent: { lines: [{}, {}, {}, {}, {}] } }
    );
    await fireEvent.press(screen.getByText("Read more"));

    expect(description().props.numberOfLines).toBeUndefined();
    expect(screen.queryByText("Read more")).toBeNull();
  });

  it("offers no Read more when the whole description fits", async () => {
    await render(<EventDetailScreen />);

    expect(screen.queryByText("Read more")).toBeNull();
  });

  it("opens Get tickets for this event", async () => {
    await render(<EventDetailScreen />);

    expect(screen.getByText("₦5,000")).toBeTruthy();
    await fireEvent.press(screen.getByText("Get tickets"));

    expect(mockNavigate).toHaveBeenCalledWith("GetTickets", { id: "evt-1" });
  });

  it.each([
    ["Sold out", event({ onSale: false })],
    ["Ended", event({ endsAt: from(-1) })],
    // A date with no end time counts as over 24 hours after it starts.
    [
      "Ended",
      event({
        startsAt: from(-2),
        sessions: [session({ startsAt: from(-2) })],
      }),
    ],
    ["Not on sale", event({ sessions: [session({ salesOpen: false })] })],
  ])("disables the button and says %s", async (label, closed) => {
    mockEvent = closed;
    await render(<EventDetailScreen />);

    expect(screen.queryByText("Get tickets")).toBeNull();
    await fireEvent.press(screen.getByText(label));
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("keeps an event open while its last date is still ahead", async () => {
    mockEvent = event({
      startsAt: from(-3),
      sessions: [
        session({ startsAt: from(-3) }),
        session({ id: "sess-2", startsAt: from(2) }),
      ],
    });
    await render(<EventDetailScreen />);

    expect(screen.getByText("Get tickets")).toBeTruthy();
  });

  it("leaves dates and ticket types to Get tickets", async () => {
    mockEvent = event({
      sessions: [
        session(),
        session({ id: "sess-2", startsAt: "2099-01-17T18:00:00.000Z" }),
      ],
    });
    await render(<EventDetailScreen />);

    expect(screen.getByText("2 dates · Fri 16 Jan to Sat 17 Jan")).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByText("Tickets")).toBeNull();
    expect(screen.queryByText("Regular")).toBeNull();
  });

  it("shows the time on the event's own clock", async () => {
    mockEvent = event({ sessions: [session({ timezone: "Asia/Tokyo" })] });
    await render(<EventDetailScreen />);

    expect(screen.getByText("Saturday 17 January, 3:00 AM")).toBeTruthy();
  });
});

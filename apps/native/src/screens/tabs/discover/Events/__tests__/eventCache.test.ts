import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react-native";
import { createElement, type ReactNode } from "react";
import { listedEvent, usePrefetchSessionInventory } from "../eventCache";

jest.mock("#/lib/orpc", () => ({
  orpc: {
    events: {
      list: { key: () => ["events", "list"] },
      inventory: {
        queryOptions: ({ input }: { input: Record<string, unknown> }) => ({
          queryKey: ["events", "inventory", input],
          queryFn: () => mockInventory(input),
        }),
      },
    },
  },
}));

const mockInventory = jest.fn(async () => ({ tiers: [], soldOut: false }));

const row = {
  id: "evt-1",
  title: "Three-day food festival",
  description: null,
  venue: "Lagos event centre",
  city: "Lagos",
  category: null,
  imageUrl: null,
  startsAt: "2026-12-02T17:00:00Z",
  endsAt: null,
  currency: "NGN",
  fromPriceMinor: 500_000,
  free: false,
  onSale: true,
  pointsFrom: 150,
};

/** Unused data is kept 5 minutes by default, and that timer keeps Jest running. */
const testClient = () =>
  new QueryClient({
    defaultOptions: { queries: { gcTime: Number.POSITIVE_INFINITY } },
  });

describe("listedEvent", () => {
  it("finds an event in any cached list page, with no sessions yet", () => {
    const client = testClient();
    client.setQueryData(["events", "list", { limit: 20 }], {
      pages: [
        { data: [{ ...row, id: "other" }], nextCursor: "c" },
        null,
        { data: [row], nextCursor: null },
      ],
      pageParams: [undefined, "c", "d"],
    });

    expect(listedEvent(client, "evt-1")).toEqual({ ...row, sessions: [] });
  });

  it("returns nothing when the list never loaded the event", () => {
    expect(listedEvent(testClient(), "evt-1")).toBeUndefined();
  });
});

describe("usePrefetchSessionInventory", () => {
  it("loads each date's prices, capped at six", async () => {
    const client = testClient();
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children);
    const sessions = Array.from({ length: 8 }, (_, index) => ({
      id: `sess-${index}`,
      revision: "1",
    }));

    await renderHook(() => usePrefetchSessionInventory("evt-1", sessions), {
      wrapper,
    });

    expect(mockInventory).toHaveBeenCalledTimes(6);
    expect(mockInventory).toHaveBeenCalledWith({
      eventId: "evt-1",
      sessionId: "sess-0",
      revision: "1",
    });
  });

  it("waits until the sessions are known", async () => {
    mockInventory.mockClear();
    const client = testClient();
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children);

    await renderHook(() => usePrefetchSessionInventory("evt-1", undefined), {
      wrapper,
    });

    expect(mockInventory).not.toHaveBeenCalled();
  });
});

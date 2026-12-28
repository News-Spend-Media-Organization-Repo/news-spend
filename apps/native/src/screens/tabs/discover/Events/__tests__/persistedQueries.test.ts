import { dehydrate, QueryClient } from "@tanstack/react-query";

import { shouldPersistQuery } from "#/lib/persistedQueries";

jest.mock("#/lib/orpc", () => ({
  orpc: {
    events: {
      bookingDetails: {
        queryKey: () => [["events", "bookingDetails"], { type: "query" }],
      },
    },
  },
}));

/** Unused data is kept 5 minutes by default, and that timer keeps Jest running. */
const testClient = () =>
  new QueryClient({
    defaultOptions: { queries: { gcTime: Number.POSITIVE_INFINITY } },
  });

describe("shouldPersistQuery", () => {
  it("keeps booking details out of the persisted cache", async () => {
    const client = testClient();
    await client.fetchQuery({
      queryKey: [["events", "bookingDetails"], { type: "query" }, "user-1"],
      queryFn: async () => ({ email: "ada@example.com", name: "Ada Sample" }),
    });
    await client.fetchQuery({
      queryKey: ["events", "list"],
      queryFn: async () => [],
    });

    const state = dehydrate(client, {
      shouldDehydrateQuery: shouldPersistQuery,
    });

    expect(state.queries.map((query) => query.queryKey)).toEqual([
      ["events", "list"],
    ]);
  });

  it("keeps the default success rule for every other query", async () => {
    const client = testClient();
    await expect(
      client.fetchQuery({
        queryKey: ["events", "fails"],
        queryFn: async () => {
          throw new Error("network");
        },
      })
    ).rejects.toThrow("network");
    await client.fetchQuery({
      queryKey: ["events", "ok"],
      queryFn: async () => 1,
    });

    const state = dehydrate(client, {
      shouldDehydrateQuery: shouldPersistQuery,
    });

    expect(state.queries.map((query) => query.queryKey)).toEqual([
      ["events", "ok"],
    ]);
  });
});

import type { QueryClient } from "@tanstack/react-query";

jest.mock("@sentry/react-native", () => ({ setUser: jest.fn() }));
jest.mock("#/lib/authClient", () => ({
  authClient: { getSession: jest.fn(), signOut: jest.fn() },
}));
jest.mock("#/lib/tanstackQuery", () => {
  const { QueryClient } = jest.requireActual("@tanstack/react-query");
  return { queryClient: new QueryClient() };
});
jest.mock("#/utils/storage", () => ({
  storage: { getString: jest.fn(), set: jest.fn(), remove: jest.fn() },
}));
jest.mock("#/utils/clientPersister", () => ({
  QUERY_CACHE_STORAGE_KEY: "reactQuery",
}));

import { authState, hydrateAuth, logout, setAuthSession } from "../auth";

const mockQueryClient = jest.requireMock("#/lib/tanstackQuery")
  .queryClient as QueryClient;
const mockAuthClient = jest.requireMock("#/lib/authClient").authClient;
const mockStorage = jest.requireMock("#/utils/storage").storage;

const user = (id: string, isAnonymous = false) =>
  ({ id, isAnonymous, email: `${id}@example.com` }) as never;

const ORDER_KEY = [
  ["events", "order"],
  { input: { reference: "ref-1" }, type: "query" },
  "user-a",
];
const ORDERS_KEY = [["events", "orders"], {}, "upcoming", "user-a"];

const seedTickets = () => {
  mockQueryClient.setQueryData(ORDER_KEY, { reference: "ref-1" });
  mockQueryClient.setQueryData(ORDERS_KEY, { pages: [], pageParams: [] });
};

const clearedState = () => ({
  order: mockQueryClient.getQueryData(ORDER_KEY),
  orders: mockQueryClient.getQueryData(ORDERS_KEY),
  disk: mockStorage.remove.mock.calls.some(
    (call: unknown[]) => call[0] === "reactQuery"
  ),
});

beforeEach(() => {
  jest.clearAllMocks();
  mockQueryClient.clear();
  mockStorage.getString.mockReturnValue(null);
  mockAuthClient.getSession.mockResolvedValue({ data: null, error: null });
  mockAuthClient.signOut.mockResolvedValue({ data: {}, error: null });
  authState.session = null;
  authState.user = null;
  authState.status = "signOut";
});

afterEach(() => {
  mockQueryClient.clear();
});

describe("clearing the cached account data", () => {
  it("removes order and orders from memory and disk on sign-out", async () => {
    setAuthSession({ user: user("user-a") } as never, "signIn");
    seedTickets();
    jest.clearAllMocks();

    await logout();

    expect(clearedState()).toEqual({
      order: undefined,
      orders: undefined,
      disk: true,
    });
    expect(
      mockStorage.remove.mock.calls.filter(
        (call: unknown[]) => call[0] === "reactQuery"
      )
    ).toHaveLength(1);
    expect(authState.user).toBeNull();
  });

  it("still clears memory and disk when the server sign-out fails", async () => {
    setAuthSession({ user: user("user-a") } as never, "signIn");
    seedTickets();
    jest.clearAllMocks();
    mockAuthClient.signOut.mockResolvedValue({
      error: new Error("network"),
    });

    await logout();

    expect(clearedState()).toEqual({
      order: undefined,
      orders: undefined,
      disk: true,
    });
    expect(authState.user).toBeNull();
  });

  it("clears once when logout succeeds through its sign-out callback", async () => {
    setAuthSession({ user: user("user-a") } as never, "signIn");
    seedTickets();
    jest.clearAllMocks();
    mockAuthClient.signOut.mockImplementation(
      async (options: { fetchOptions?: { onSuccess?: () => void } }) => {
        options.fetchOptions?.onSuccess?.();
        return { data: {}, error: null };
      }
    );

    await logout();

    expect(clearedState()).toEqual({
      order: undefined,
      orders: undefined,
      disk: true,
    });
    expect(
      mockStorage.remove.mock.calls.filter(
        (call: unknown[]) => call[0] === "reactQuery"
      )
    ).toHaveLength(1);
    expect(authState.user).toBeNull();
  });

  it("clears once when logout is called while already signed out", async () => {
    seedTickets();
    jest.clearAllMocks();

    await logout();

    expect(clearedState()).toEqual({
      order: undefined,
      orders: undefined,
      disk: true,
    });
    expect(
      mockStorage.remove.mock.calls.filter(
        (call: unknown[]) => call[0] === "reactQuery"
      )
    ).toHaveLength(1);
  });

  it("clears when a session expires", () => {
    setAuthSession({ user: user("user-a") } as never, "signIn");
    seedTickets();
    jest.clearAllMocks();

    setAuthSession(null, "signOut");

    expect(clearedState()).toEqual({
      order: undefined,
      orders: undefined,
      disk: true,
    });
  });

  it("clears when a guest upgrades to an account", () => {
    setAuthSession({ user: user("guest-1", true) } as never, "signIn");
    seedTickets();
    jest.clearAllMocks();

    setAuthSession({ user: user("user-b") } as never, "signIn");

    expect(clearedState()).toEqual({
      order: undefined,
      orders: undefined,
      disk: true,
    });
  });

  it("keeps the cache when the same account refreshes its session", () => {
    setAuthSession({ user: user("user-a") } as never, "signIn");
    seedTickets();
    jest.clearAllMocks();

    setAuthSession({ user: user("user-a") } as never, "signIn");

    expect(mockQueryClient.getQueryData(ORDER_KEY)).toBeTruthy();
    expect(mockQueryClient.getQueryData(ORDERS_KEY)).toBeTruthy();
    expect(mockStorage.remove).not.toHaveBeenCalledWith("reactQuery");
  });

  it("keeps the cache when a signed-out visitor hydrates with no session", async () => {
    seedTickets();
    jest.clearAllMocks();

    await hydrateAuth();

    expect(mockQueryClient.getQueryData(ORDER_KEY)).toBeTruthy();
    expect(mockQueryClient.getQueryData(ORDERS_KEY)).toBeTruthy();
    expect(mockStorage.remove).not.toHaveBeenCalledWith("reactQuery");
  });

  it("clears once when sign-out is repeated", () => {
    setAuthSession({ user: user("user-a") } as never, "signIn");
    seedTickets();
    jest.clearAllMocks();

    setAuthSession(null, "signOut");
    setAuthSession(null, "signOut");

    expect(clearedState()).toEqual({
      order: undefined,
      orders: undefined,
      disk: true,
    });
    expect(
      mockStorage.remove.mock.calls.filter(
        (call: unknown[]) => call[0] === "reactQuery"
      )
    ).toHaveLength(1);
  });

  it("clears when switching from one account to another", () => {
    setAuthSession({ user: user("user-a") } as never, "signIn");
    seedTickets();
    jest.clearAllMocks();

    setAuthSession({ user: user("user-b") } as never, "signIn");

    expect(clearedState()).toEqual({
      order: undefined,
      orders: undefined,
      disk: true,
    });
  });
});

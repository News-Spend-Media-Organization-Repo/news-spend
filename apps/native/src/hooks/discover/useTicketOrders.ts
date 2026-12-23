import {
  type InfiniteData,
  type QueryClient,
  useInfiniteQuery,
} from "@tanstack/react-query";
import { useSnapshot } from "valtio";
import { orpc, type RouterOutputs } from "#/lib/orpc";
import { authState } from "#/state/auth";
import { flattenPages } from "#/utils/flattenPages";

export type OrdersWhen = "upcoming" | "past";
export type TicketOrder = RouterOutputs["events"]["orders"]["data"][number];
export type TicketOrdersPage = RouterOutputs["events"]["orders"];

/** The account id is part of the key so another account never sees it. */
export function ticketOrdersQueryKey(when: OrdersWhen, buyerId: string | null) {
  return [...orpc.events.orders.key(), when, buyerId];
}

/** Server order is kept; only references repeated across shifted pages go. */
export function flattenTicketOrders(
  pages: readonly (TicketOrdersPage | null | undefined)[] | undefined
): TicketOrder[] {
  const seen = new Set<string>();
  const orders: TicketOrder[] = [];
  for (const order of flattenPages(pages, (page) => page.data)) {
    if (seen.has(order.reference)) {
      continue;
    }
    seen.add(order.reference);
    orders.push(order);
  }
  return orders;
}

/** A list row for the order screen's placeholder, from this account's cache. */
export function findListedOrder(
  queryClient: QueryClient,
  buyerId: string | null,
  reference: string
): TicketOrder | undefined {
  for (const when of ["upcoming", "past"] as const) {
    const data = queryClient.getQueryData<InfiniteData<TicketOrdersPage>>(
      ticketOrdersQueryKey(when, buyerId)
    );
    const found = flattenTicketOrders(data?.pages).find(
      (order) => order.reference === reference
    );
    if (found) {
      return found;
    }
  }
}

export function useTicketOrders(when: OrdersWhen) {
  const { user } = useSnapshot(authState);
  const buyerId = user && !user.isAnonymous ? user.id : null;

  return useInfiniteQuery(
    orpc.events.orders.infiniteOptions({
      input: (page: number) => ({ when, page }),
      initialPageParam: 1,
      getNextPageParam: (lastPage) => lastPage.nextPage ?? undefined,
      queryKey: ticketOrdersQueryKey(when, buyerId),
      gcTime: Number.POSITIVE_INFINITY,
      enabled: buyerId !== null,
      // Offline, fail and show the saved list rather than pausing forever.
      networkMode: "always",
    })
  );
}

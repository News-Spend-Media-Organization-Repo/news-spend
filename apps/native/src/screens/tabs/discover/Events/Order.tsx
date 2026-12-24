import { isDefinedError, type ORPCError } from "@orpc/client";
import {
  CommonActions,
  StackActions,
  useIsFocused,
  useNavigation,
  useRoute,
} from "@react-navigation/native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  View,
} from "react-native";
import { useSnapshot } from "valtio";
import { ScreenHeader } from "#/components";
import { Button } from "#/components/heroui/button";
import { Icon } from "#/components/heroui/icon";
import { Screen } from "#/components/heroui/screen";
import { Text } from "#/components/heroui/text";
import { contactSupport } from "#/features/tabs/settings/screens/support/faq/contactSupport";
import { findListedOrder } from "#/hooks/discover/useTicketOrders";
import { MapPinIcon } from "#/lib/icons";
import { orpc, type RouterOutputs } from "#/lib/orpc";
import { authState } from "#/state/auth";
import { useTabBarHeight } from "#/state/route-state";
import { formatNaira } from "./EventRow";
import { formatEventDate } from "./eventDate";
import { openCheckout } from "./openCheckout";
import {
  type OrderAction,
  type OrderView,
  orderView,
  refundAmount,
  supportReference,
} from "./orderView";
import { ticketsLabel } from "./selection";
import { TicketCard } from "./TicketCard";

/** The order is read every five seconds while Shows is still confirming it. */
const POLL_MS = 5000;
const RESUME_FAILED = "We couldn't open Shows. Please try again.";

type Order = RouterOutputs["events"]["order"];

/** First-load failure: not-found only when the API said so. */
function OrderLoadFailure({
  error,
  onRetry,
  onSignIn,
}: {
  error: Error | ORPCError<string, unknown> | null;
  onRetry: () => void;
  onSignIn: () => void;
}) {
  if (isDefinedError(error) && error.code === "UNAUTHORIZED") {
    return (
      <View className="flex-1 items-center justify-center gap-2 px-6">
        <Text className="font-semibold text-lg">Sign in to see this order</Text>
        <Text className="text-center text-muted text-sm">
          This order is tied to your account.
        </Text>
        <Button className="mt-2" onPress={onSignIn}>
          <Button.Label>Sign in</Button.Label>
        </Button>
      </View>
    );
  }

  const notFound = isDefinedError(error) && error.code === "NOT_FOUND";

  return (
    <View className="flex-1 items-center justify-center gap-2 px-6">
      <Text className="font-semibold text-lg">
        {notFound ? "Order not found" : "We couldn't load this order"}
      </Text>
      <Text className="text-center text-muted text-sm">
        {notFound
          ? "This order may belong to another account."
          : "Check your connection and try again."}
      </Text>
      {notFound ? null : (
        <Button className="mt-2" onPress={onRetry}>
          <Button.Label>Retry</Button.Label>
        </Button>
      )}
    </View>
  );
}

function Row({
  label,
  children,
  strong = false,
}: {
  label: string;
  children: ReactNode;
  strong?: boolean;
}) {
  const weight = strong ? "font-semibold" : "";
  return (
    <View className="flex-row items-start justify-between gap-4 py-2">
      <Text className={`text-sm ${strong ? "" : "text-muted"} ${weight}`}>
        {label}
      </Text>
      <Text className={`flex-1 text-right text-sm ${weight}`}>{children}</Text>
    </View>
  );
}

function mapsUrl(venue: string | null, address: string | null): string {
  const query = encodeURIComponent([venue, address].filter(Boolean).join(", "));
  if (Platform.OS === "ios") {
    return `maps:0,0?q=${query}`;
  }
  if (Platform.OS === "android") {
    return `geo:0,0?q=${query}`;
  }
  return `https://maps.google.com/?q=${query}`;
}

function Directions({
  venue,
  address,
}: {
  venue: string | null;
  address: string | null;
}) {
  if (!(venue || address)) {
    return null;
  }

  return (
    <Pressable
      accessibilityLabel="Directions"
      accessibilityRole="button"
      className="min-h-11 flex-row items-center gap-3 rounded-2xl border border-border bg-background px-4 py-3"
      onPress={() => {
        Linking.openURL(mapsUrl(venue, address)).catch(() => null);
      }}
    >
      <Icon name={MapPinIcon} size={20} />
      <View className="flex-1 gap-0.5">
        {venue ? (
          <Text accessible={false} className="font-semibold text-sm">
            {venue}
          </Text>
        ) : null}
        {address ? (
          <Text accessible={false} className="text-muted text-sm">
            {address}
          </Text>
        ) : null}
        <Text accessible={false} className="font-semibold text-sm">
          Directions
        </Text>
      </View>
    </Pressable>
  );
}

/** What was bought: on screen in every state, with a refund whenever there is one. */
function Receipt({
  order,
  onLayout,
}: {
  order: Order;
  onLayout: (event: { nativeEvent: { layout: { y: number } } }) => void;
}) {
  const tickets = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const when = order.sessionAt
    ? formatEventDate(order.sessionAt, order.timezone, "long")
    : null;
  const linesTotal = order.items.reduce(
    (sum, item) => sum + item.unitPriceMinor * item.quantity,
    0
  );
  const fees =
    order.amountMinor !== null && order.amountMinor > linesTotal
      ? order.amountMinor - linesTotal
      : 0;
  const amount = order.amountMinor ?? linesTotal;
  const heading =
    order.state === "paid" || order.refundedMinor > 0
      ? "Receipt"
      : "Order details";
  const totalLabel = `${order.state === "pending" ? "Subtotal" : "Total"} · ${tickets} ${tickets === 1 ? "ticket" : "tickets"}`;

  return (
    <View
      className="rounded-2xl border border-border bg-background px-4 py-2"
      onLayout={onLayout}
      testID="order-receipt"
    >
      <Text className="py-2 font-semibold text-base">{heading}</Text>
      {order.eventName ? <Row label="Event">{order.eventName}</Row> : null}
      {when ? <Row label="Date">{when}</Row> : null}
      {order.items.map((item) => (
        <Row
          key={item.type}
          label={`${item.quantity} × ${item.name ?? "Ticket"}`}
        >
          {formatNaira(item.unitPriceMinor * item.quantity)}
        </Row>
      ))}
      {fees > 0 ? <Row label="Fees">{formatNaira(fees)}</Row> : null}
      <View className="my-1 border-border border-t" />
      <Row label={totalLabel} strong>
        {formatNaira(amount)}
      </Row>
      {order.refundedMinor > 0 ? (
        <Row label="Refund" strong>
          {refundAmount(order)}
        </Row>
      ) : null}
      <View className="flex-row items-center justify-between gap-4 py-2">
        <Text className="text-muted text-sm">Reference</Text>
        <Text className="flex-1 text-right text-sm tabular-nums" selectable>
          {supportReference(order)}
        </Text>
      </View>
    </View>
  );
}

const ACTION_LABEL: Record<OrderAction, string> = {
  continuePayment: "Continue payment",
  changeTickets: "Change tickets",
  tryAgain: "Try again",
  contactSupport: "Contact support",
  myTickets: "My tickets",
  receipt: "View receipt",
};

function actionLabel(action: OrderAction, view: OrderView): string {
  return action === "continuePayment" && view.primary !== "continuePayment"
    ? "Haven't paid yet? Continue payment"
    : ACTION_LABEL[action];
}

function OrderActions({
  view,
  notice,
  busyAction,
  savedOnly,
  onAction,
}: {
  view: OrderView;
  notice: string | null;
  busyAction: OrderAction | null;
  savedOnly: boolean;
  onAction: (action: OrderAction) => void;
}) {
  const tabBarHeight = useTabBarHeight();
  const secondary = view.secondary;
  const busy = busyAction !== null;
  const disabledFor = (action: OrderAction) =>
    busy ||
    (savedOnly && (action === "continuePayment" || action === "receipt"));
  const state = (action: OrderAction) => ({
    disabled: disabledFor(action),
    busy: busyAction === action,
  });

  return (
    <View
      className="gap-2 border-border border-t bg-background px-4 pt-3"
      style={{ paddingBottom: Platform.OS === "ios" ? tabBarHeight + 8 : 12 }}
    >
      {notice ? (
        <Text className="text-center text-muted text-sm">{notice}</Text>
      ) : null}
      <Button
        accessibilityState={state(view.primary)}
        className="h-auto min-h-12 py-3"
        isDisabled={disabledFor(view.primary)}
        onPress={() => onAction(view.primary)}
      >
        {busyAction === view.primary ? (
          <ActivityIndicator color="white" testID="order-busy-spinner" />
        ) : null}
        <Button.Label>{actionLabel(view.primary, view)}</Button.Label>
      </Button>
      {secondary ? (
        <Button
          accessibilityState={state(secondary)}
          className="h-auto min-h-12 py-3"
          isDisabled={disabledFor(secondary)}
          onPress={() => onAction(secondary)}
          variant="ghost"
        >
          {busyAction === secondary ? (
            <ActivityIndicator testID="order-busy-spinner" />
          ) : null}
          <Button.Label>{actionLabel(secondary, view)}</Button.Label>
        </Button>
      ) : null}
    </View>
  );
}

export function OrderScreen() {
  const { reference } = useRoute("Order").params;
  const navigation = useNavigation("Order");
  // Sign-in lives in the root stack; this screen's own navigator has no such
  // screen.
  const rootNavigation = useNavigation();
  const isFocused = useIsFocused();
  const queryClient = useQueryClient();
  const { user } = useSnapshot(authState);
  const buyerId = user && !user.isAnonymous ? user.id : null;
  const [appActive, setAppActive] = useState(
    AppState.currentState !== "background" &&
      AppState.currentState !== "inactive"
  );
  const saved = findListedOrder(queryClient, buyerId, reference);
  const orderQuery = useQuery(
    orpc.events.order.queryOptions({
      input: { reference },
      queryKey: [
        ...orpc.events.order.queryKey({ input: { reference } }),
        buyerId,
      ],
      placeholderData: saved,
      networkMode: "always",
    })
  );
  const resumeMutation = useMutation(
    // Offline, fail now: a paused request leaves the button locked.
    orpc.events.resume.mutationOptions({ networkMode: "always" })
  );
  const definitiveError =
    isDefinedError(orderQuery.error) &&
    (orderQuery.error.code === "UNAUTHORIZED" ||
      orderQuery.error.code === "NOT_FOUND");
  const failedWithSaved =
    orderQuery.isError &&
    !orderQuery.data &&
    Boolean(saved) &&
    !definitiveError;
  const order = orderQuery.data ?? (failedWithSaved ? saved : undefined);
  const savedOnly =
    Boolean(saved) && (orderQuery.isPlaceholderData || failedWithSaved);
  const pending = order?.state === "pending";
  const { refetch } = orderQuery;
  const resuming = useRef(false);
  const focused = useRef(isFocused);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const receiptY = useRef<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<OrderAction | null>(null);

  useEffect(() => {
    focused.current = isFocused;
  }, [isFocused]);

  useEffect(
    () => () => {
      focused.current = false;
    },
    []
  );

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      setAppActive(next === "active");
    });
    return () => subscription.remove();
  }, []);

  // Poll while Shows is confirming, only while this screen is focused and the
  // app is in front. The next poll is timed from the last response so a slow
  // request does not stack another on top of it.
  useEffect(() => {
    if (!(pending && isFocused && appActive)) {
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      timer = setTimeout(async () => {
        if (cancelled) {
          return;
        }
        try {
          await refetch();
        } finally {
          if (!cancelled) {
            schedule();
          }
        }
      }, POLL_MS);
    };
    schedule();
    return () => {
      cancelled = true;
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    };
  }, [pending, isFocused, appActive, refetch]);

  if (orderQuery.isPending) {
    return (
      <Screen statusBarStyle="light">
        <ScreenHeader title="Order" />
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator />
        </View>
      </Screen>
    );
  }

  // A failed poll must not replace an order already on screen; only a
  // first-load failure with nothing to show falls back to the error state.
  if (!order) {
    return (
      <Screen statusBarStyle="light">
        <ScreenHeader title="Order" />
        <OrderLoadFailure
          error={orderQuery.error}
          onRetry={() => orderQuery.refetch()}
          onSignIn={() => rootNavigation.navigate("SignIn", { redirect: true })}
        />
      </Screen>
    );
  }

  const view = orderView(order);
  const date = order.sessionAt
    ? formatEventDate(order.sessionAt, order.timezone, "card")
    : null;
  const day = order.sessionAt
    ? formatEventDate(order.sessionAt, order.timezone, "day")
    : null;
  const tickets = order.items.length > 0 ? ticketsLabel(order.items) : null;

  const openShows = async (action: OrderAction) => {
    if (resuming.current) {
      return;
    }
    resuming.current = true;
    setBusyAction(action);
    setNotice(null);
    try {
      const link = await resumeMutation.mutateAsync({ reference });
      if (!focused.current) {
        return;
      }
      const opened = await openCheckout(link.checkoutUrl).then(
        () => true,
        () => false
      );
      if (opened) {
        if (!focused.current) {
          return;
        }
      } else if (focused.current) {
        setNotice(RESUME_FAILED);
      }
      await refetch().catch(() => null);
    } catch {
      if (focused.current) {
        setNotice(RESUME_FAILED);
      }
      await refetch().catch(() => null);
    } finally {
      resuming.current = false;
      setBusyAction(null);
    }
  };

  const scrollToReceipt = () => {
    const y = receiptY.current;
    if (y !== null) {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 16), animated: true });
    }
  };

  const replaceWithGetTickets = () => {
    if (!order.eventId) {
      return;
    }
    navigation.dispatch(
      StackActions.replace("GetTickets", {
        id: order.eventId,
        ...(order.sessionId ? { sessionId: order.sessionId } : {}),
        quantities: Object.fromEntries(
          order.items.map((item) => [item.type, item.quantity])
        ),
      })
    );
  };

  const onAction = (action: OrderAction) => {
    if (savedOnly && (action === "continuePayment" || action === "receipt")) {
      return;
    }
    switch (action) {
      case "continuePayment":
        if (order.state === "pending" && !order.eventCancelled) {
          openShows("continuePayment");
        }
        return;
      case "receipt":
        if (order.state === "paid" && !order.eventCancelled) {
          openShows("receipt");
        } else {
          scrollToReceipt();
        }
        return;
      case "changeTickets":
      case "tryAgain":
        replaceWithGetTickets();
        return;
      case "contactSupport":
        contactSupport();
        return;
      case "myTickets":
        navigation.dispatch((state) => {
          const existing = state.routes.some(
            ({ name }) => name === "MyTickets"
          );
          return existing
            ? StackActions.popTo("MyTickets")
            : CommonActions.navigate("MyTickets");
        });
        return;
      default:
        return;
    }
  };

  return (
    <Screen statusBarStyle="light">
      <ScreenHeader title={order.eventName ?? "Order"} />

      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-4 px-4 pt-5"
        contentContainerStyle={{ paddingBottom: 24 }}
        ref={scrollRef}
      >
        {failedWithSaved ? (
          <Text className="text-center text-muted text-sm">
            We couldn't refresh this ticket. Showing your saved copy.
          </Text>
        ) : null}
        <TicketCard
          date={date}
          day={day}
          imageUrl={order.imageUrl}
          muted={view.muted}
          status={view.title}
          tickets={tickets}
          title={order.eventName ?? "Ticket"}
          venue={order.venue}
        >
          <View className="gap-3 pt-2">
            {view.body ? (
              <Text className="text-muted text-sm">{view.body}</Text>
            ) : null}

            {order.pointsReversed > 0 ? (
              <View className="rounded-2xl bg-s-75 px-4 py-3">
                <Text className="font-semibold text-base text-s-500">
                  Dream Points from this ticket: Removed
                </Text>
              </View>
            ) : order.state === "paid" && order.pointsAwarded > 0 ? (
              <View className="rounded-2xl bg-s-75 px-4 py-3">
                <Text className="font-semibold text-base text-s-500">
                  +{order.pointsAwarded} Dream Points
                </Text>
                <Text className="text-sm">Added to your balance.</Text>
              </View>
            ) : null}
          </View>
        </TicketCard>

        <Directions address={order.address} venue={order.venue} />
        <Receipt
          onLayout={(event) => {
            receiptY.current = event.nativeEvent.layout.y;
          }}
          order={order}
        />
      </ScrollView>

      <OrderActions
        busyAction={busyAction}
        notice={notice}
        onAction={onAction}
        savedOnly={savedOnly}
        view={view}
      />
    </Screen>
  );
}

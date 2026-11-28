import { isDefinedError, type ORPCError } from "@orpc/client";
import {
  useIsFocused,
  useNavigation,
  useRoute,
} from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns/format";
import * as WebBrowser from "expo-web-browser";
import { type ReactNode, useEffect } from "react";
import { ActivityIndicator, Platform, ScrollView, View } from "react-native";
import { ScreenHeader } from "#/components";
import { Button } from "#/components/heroui/button";
import { Icon } from "#/components/heroui/icon";
import { Screen } from "#/components/heroui/screen";
import { Text } from "#/components/heroui/text";
import {
  ArrowCounterClockwiseIcon,
  CheckCircleIcon,
  XCircleIcon,
} from "#/lib/icons";
import { orpc, type RouterOutputs } from "#/lib/orpc";
import { useTabBarHeight } from "#/state/route-state";
import { toInstant } from "#/utils/toInstant";
import { formatNaira } from "./EventRow";

/** The order is read every five seconds while Shows is still confirming it. */
const POLL_MS = 5000;

type Order = RouterOutputs["events"]["order"];

/**
 * Copy for the states that end the order without tickets. `pending`, `paid`
 * and `refunded` carry details of their own and are rendered separately.
 */
const CLOSED_COPY = {
  expired: {
    title: "This checkout expired",
    body: "No payment was taken. Pick another ticket to try again.",
  },
  cancelled: {
    title: "This order was cancelled",
    body: "No payment was taken.",
  },
  failed: {
    title: "This payment did not go through",
    body: "No tickets were issued. You can try again from the event.",
  },
} as const;

function closedCopy(state: Order["state"]) {
  return state === "expired" || state === "cancelled" || state === "failed"
    ? CLOSED_COPY[state]
    : null;
}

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

type StatusProps = {
  tone: "progress" | "success" | "neutral" | "danger";
  icon?: typeof CheckCircleIcon;
  title: string;
  body?: string | null;
};

const TONE = {
  progress: { box: "bg-surface border border-border", ink: "text-foreground" },
  success: { box: "bg-success-soft", ink: "text-success-soft-foreground" },
  neutral: { box: "bg-surface border border-border", ink: "text-foreground" },
  danger: { box: "bg-danger-soft", ink: "text-danger-soft-foreground" },
} as const;

/**
 * The order's state at the top of the screen: the one thing the buyer came
 * back to learn, stated before any detail.
 */
function OrderStatus({ tone, icon, title, body }: StatusProps) {
  const { box, ink } = TONE[tone];

  return (
    <View
      accessibilityLiveRegion="polite"
      className={`flex-row items-start gap-3 rounded-2xl px-4 py-4 ${box}`}
    >
      {icon ? (
        <Icon className={ink} name={icon} size={24} weight="fill" />
      ) : (
        <ActivityIndicator />
      )}
      <View className="flex-1 gap-1">
        <Text className={`font-semibold text-base ${ink}`}>{title}</Text>
        {body ? <Text className="text-muted text-sm">{body}</Text> : null}
      </View>
    </View>
  );
}

function statusFor(order: Order): StatusProps {
  switch (order.state) {
    case "pending":
      // Shows has not confirmed anything yet. While the checkout link still
      // works, the buyer may simply have closed it early, so say both.
      return order.resumeCheckout
        ? {
            tone: "progress",
            title: "Waiting for Shows",
            body: `If you didn't finish checking out, continue below before ${format(toInstant(order.resumeCheckout.expiresAt), "h:mm a")}. Paid already? This updates on its own.`,
          }
        : {
            tone: "progress",
            title: "Confirming your payment with Shows",
            body: "This updates on its own. You can leave this screen and come back.",
          };
    case "paid":
      return {
        tone: "success",
        icon: CheckCircleIcon,
        title: "Your tickets are confirmed",
      };
    case "refunded":
      return {
        tone: "neutral",
        icon: ArrowCounterClockwiseIcon,
        title:
          order.refundedMinor > 0
            ? `Refunded ${formatNaira(order.refundedMinor)}`
            : "This order was refunded",
        body: "The tickets on this order are no longer valid.",
      };
    default: {
      const closed = closedCopy(order.state);
      return {
        tone: order.state === "failed" ? "danger" : "neutral",
        icon: XCircleIcon,
        title: closed?.title ?? "This order is closed",
        body: closed?.body ?? null,
      };
    }
  }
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

/** What was bought: shown in every state, so a pending order is not a blank. */
function OrderSummary({ order }: { order: Order }) {
  const sessionAt = order.sessionAt ? toInstant(order.sessionAt) : null;
  const when =
    sessionAt && Number.isFinite(sessionAt.getTime())
      ? format(sessionAt, "EEE d MMM yyyy · h:mm a")
      : null;
  const tickets = order.items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <View className="rounded-2xl border border-border bg-surface px-4 py-2">
      {order.eventName ? <Row label="Event">{order.eventName}</Row> : null}
      {when ? <Row label="Date">{when}</Row> : null}
      {order.items.map((item) => (
        <Row
          key={item.type}
          label={`${item.quantity} × ${formatNaira(item.unitPriceMinor)}`}
        >
          {formatNaira(item.unitPriceMinor * item.quantity)}
        </Row>
      ))}
      <View className="my-1 border-border border-t" />
      <Row
        label={`Total · ${tickets} ${tickets === 1 ? "ticket" : "tickets"}`}
        strong
      >
        {formatNaira(order.amountMinor ?? 0)}
      </Row>
      <View className="flex-row items-center justify-between gap-4 py-2">
        <Text className="text-muted text-sm">Reference</Text>
        <Text className="flex-1 text-right text-sm tabular-nums" selectable>
          {order.reference}
        </Text>
      </View>
    </View>
  );
}

/**
 * The next step, pinned above the tab bar like the event's checkout bar:
 * back to the event to buy again after a dead end, or to see it after a sale.
 */
function OrderActions({
  order,
  onOpenEvent,
  onResume,
}: {
  order: Order;
  onOpenEvent: () => void;
  onResume: (url: string) => void;
}) {
  const tabBarHeight = useTabBarHeight();
  const resume = order.state === "pending" ? order.resumeCheckout : null;
  if (!(resume || (order.eventId && order.state !== "pending"))) {
    return null;
  }
  const retry = closedCopy(order.state) !== null;

  return (
    <View
      className="border-border border-t bg-background px-4 pt-3"
      style={{ paddingBottom: Platform.OS === "ios" ? tabBarHeight + 8 : 12 }}
    >
      {resume ? (
        <Button onPress={() => onResume(resume.url)}>
          <Button.Label>Continue checkout</Button.Label>
        </Button>
      ) : (
        <Button onPress={onOpenEvent} variant={retry ? "primary" : "secondary"}>
          <Button.Label>{retry ? "Try again" : "View event"}</Button.Label>
        </Button>
      )}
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
  const orderQuery = useQuery(
    orpc.events.order.queryOptions({ input: { reference } })
  );
  const order = orderQuery.data;
  const pending = order?.state === "pending";
  const { refetch } = orderQuery;

  // Poll while Shows is confirming, but only while this screen is the one
  // being looked at: a background poll burns the order rate limit for nothing.
  useEffect(() => {
    if (!(pending && isFocused)) {
      return;
    }
    const interval = setInterval(() => {
      refetch();
    }, POLL_MS);
    return () => clearInterval(interval);
  }, [pending, isFocused, refetch]);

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

  return (
    <Screen statusBarStyle="light">
      <ScreenHeader title={order.eventName ?? "Order"} />

      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-4 px-4 pt-5"
        contentContainerStyle={{ paddingBottom: 24 }}
      >
        <OrderStatus {...statusFor(order)} />

        {order.state === "paid" && order.pointsAwarded > 0 ? (
          <View className="rounded-2xl bg-s-75 px-4 py-3">
            <Text className="font-semibold text-base text-s-500">
              +{order.pointsAwarded} Dream Points
            </Text>
            <Text className="text-sm">Added to your balance.</Text>
          </View>
        ) : null}

        <OrderSummary order={order} />
      </ScrollView>

      <OrderActions
        onOpenEvent={() => {
          if (order.eventId) {
            navigation.navigate("EventDetail", { id: order.eventId });
          }
        }}
        onResume={async (url) => {
          // Shows resumes the same purchase; the return is only a signal, so
          // the order is read again rather than trusted.
          await WebBrowser.openBrowserAsync(url);
          refetch();
        }}
        order={order}
      />
    </Screen>
  );
}

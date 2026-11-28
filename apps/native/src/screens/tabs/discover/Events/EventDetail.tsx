import { isDefinedError, type ORPCError } from "@orpc/client";
import { useNavigation, useRoute } from "@react-navigation/native";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { format } from "date-fns/format";
import * as WebBrowser from "expo-web-browser";
import { Skeleton } from "heroui-native/skeleton";
import { useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { useSnapshot } from "valtio";
import { ScreenHeader } from "#/components";
import { Button } from "#/components/heroui/button";
import { Icon } from "#/components/heroui/icon";
import { Image } from "#/components/heroui/image";
import { Screen } from "#/components/heroui/screen";
import { Text } from "#/components/heroui/text";
import { CalendarIcon, MapPinIcon } from "#/lib/icons";
import { orpc } from "#/lib/orpc";
import { authState } from "#/state/auth";
import { useTabBarHeight } from "#/state/route-state";
import { toInstant } from "#/utils/toInstant";
import { listedEvent, usePrefetchSessionInventory } from "./eventCache";
import {
  formatPrice,
  type TicketChoice,
  TicketSelection,
  type TicketTier,
  tierAvailable,
  tierQuantityLimit,
} from "./TicketSelection";

/**
 * `isDefinedError` narrows a typed error; a caught value is `unknown`, which
 * narrows to `never`. This keeps the code readable after the guard.
 */
function isDefinedOrpcError(
  error: unknown
): error is ORPCError<string, unknown> {
  return isDefinedError(error);
}

type CheckoutArgs = {
  eventId: string;
  session: { id: string; revision: string | null } | undefined;
  choice: TicketChoice | null;
  tier: TicketTier | undefined;
  soldOut: boolean;
  /** Runs when Shows reports the selection went out of stock mid-checkout. */
  onUnavailable: () => void;
};

/**
 * The checkout action, kept apart from the screen's rendering so the detail
 * component stays small. A guest is sent to the root stack's sign-in and comes
 * back here; a signed-in buyer opens Shows' hosted checkout.
 */
function useEventCheckout({
  eventId,
  session,
  choice,
  tier,
  soldOut,
  onUnavailable,
}: CheckoutArgs) {
  const navigation = useNavigation("EventDetail");
  // Sign-in lives in the root stack; this screen's own navigator only has the
  // Discover screens and Order.
  const rootNavigation = useNavigation();
  const { user } = useSnapshot(authState);
  const [notice, setNotice] = useState<string | null>(null);
  const startCheckout = useMutation(orpc.events.checkout.mutationOptions());

  const canContinue =
    choice !== null &&
    tier !== undefined &&
    tierAvailable(tier) &&
    choice.quantity <= tierQuantityLimit(tier) &&
    !soldOut &&
    session?.revision != null;

  const onContinue = async () => {
    if (!(choice && tier && session?.revision)) {
      return;
    }

    if (!user || user.isAnonymous) {
      rootNavigation.navigate("SignIn", { redirect: true });
      return;
    }

    setNotice(null);
    try {
      const checkout = await startCheckout.mutateAsync({
        eventId,
        sessionId: session.id,
        sessionRevision: session.revision,
        tickets: [{ type: choice.tierId, quantity: choice.quantity }],
      });
      await WebBrowser.openAuthSessionAsync(
        checkout.checkoutUrl,
        checkout.returnUrl,
        // Without this Expo treats the https callback as a custom scheme,
        // which can never match the server's universal link.
        { preferUniversalLinks: true }
      );
      // Shows returns to the static return link, so the session's own outcome
      // says nothing about the order: the order screen reports what happened.
      if (!checkout.reference) {
        setNotice("Checkout closed. You can try again whenever you're ready.");
        return;
      }
      navigation.navigate("Order", { reference: checkout.reference });
    } catch (error) {
      if (isDefinedOrpcError(error) && error.code === "BAD_REQUEST") {
        setNotice(
          error.message || "Add a phone number to your account to buy tickets."
        );
        return;
      }
      if (isDefinedOrpcError(error) && error.code === "INSUFFICIENT_STOCK") {
        setNotice("Those tickets are no longer available");
        onUnavailable();
        return;
      }
      setNotice("We couldn't start checkout. Please try again.");
    }
  };

  return {
    canContinue,
    notice,
    onContinue,
    resetNotice: () => setNotice(null),
    starting: startCheckout.isPending,
  };
}

type EventSession = {
  id: string;
  startsAt: string;
  revision: string | null;
};

function validDate(value: string) {
  const date = toInstant(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

/**
 * The event's when, phrased for what the buyer has to decide: one session is
 * a date, several are a range they will choose from below.
 */
function whenLabel(startsAt: string, sessions: EventSession[]) {
  const dates = sessions
    .map((session) => validDate(session.startsAt))
    .filter((date): date is Date => date !== null);

  if (dates.length > 1) {
    const first = dates[0] as Date;
    const last = dates.at(-1) as Date;
    return `${dates.length} dates · ${format(first, "EEE d MMM")} – ${format(last, "EEE d MMM")}`;
  }

  const only = dates[0] ?? validDate(startsAt);
  return only ? format(only, "EEEE d MMMM · h:mm a") : null;
}

function Fact({
  icon,
  children,
}: {
  icon: typeof MapPinIcon;
  children: string;
}) {
  return (
    <View className="flex-row items-center gap-2">
      <Icon className="text-muted" name={icon} size={16} />
      <Text className="flex-1 text-muted text-sm">{children}</Text>
    </View>
  );
}

type SessionPickerProps = {
  sessions: EventSession[];
  selectedId: string | null;
  onSelect: (id: string) => void;
};

/**
 * Dates as a row of cards, the way a calendar strip reads: weekday, day,
 * month and time at a glance, the chosen one filled. A list of identical
 * text rows hid which date was picked and what the choice even was.
 */
function SessionPicker({ sessions, selectedId, onSelect }: SessionPickerProps) {
  return (
    <View className="gap-3 pt-6">
      <Text className="px-4 font-semibold text-lg">Choose a date</Text>
      <ScrollView
        accessibilityRole="radiogroup"
        contentContainerClassName="gap-2 px-4"
        horizontal
        showsHorizontalScrollIndicator={false}
      >
        {sessions.map((session) => {
          const date = validDate(session.startsAt);
          if (!date) {
            return null;
          }
          const selected = session.id === selectedId;
          const ink = selected ? "text-white" : "text-foreground";
          const quiet = selected ? "text-white/75" : "text-muted";

          return (
            <Pressable
              accessibilityLabel={format(date, "EEEE d MMMM, h:mm a")}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              className={
                selected
                  ? "w-20 items-center gap-0.5 rounded-2xl border border-p-500 bg-p-500 py-3"
                  : "w-20 items-center gap-0.5 rounded-2xl border border-border py-3 active:bg-surface"
              }
              key={session.id}
              onPress={() => onSelect(session.id)}
            >
              <Text className={`font-medium text-xs uppercase ${quiet}`}>
                {format(date, "EEE")}
              </Text>
              <Text className={`font-bold text-2xl tabular-nums ${ink}`}>
                {format(date, "d")}
              </Text>
              <Text className={`text-xs ${quiet}`}>{format(date, "MMM")}</Text>
              <Text className={`pt-1 font-medium text-xs ${ink}`}>
                {format(date, "h:mm a")}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

type TicketsSectionProps = {
  inventory: { tiers: TicketTier[]; soldOut: boolean } | undefined;
  pending: boolean;
  /** Showing the previous date's tickets while this date's prices load. */
  stale: boolean;
  error: boolean;
  onRetry: () => void;
  choice: TicketChoice | null;
  onChange: (choice: TicketChoice) => void;
};

function TicketsSection({
  inventory,
  pending,
  stale,
  error,
  onRetry,
  choice,
  onChange,
}: TicketsSectionProps) {
  return (
    <View className="gap-3 pt-6">
      <View className="flex-row items-center gap-2 px-4">
        <Text className="font-semibold text-lg">Tickets</Text>
        {stale ? (
          <ActivityIndicator
            accessibilityLabel="Updating prices"
            size="small"
          />
        ) : null}
      </View>

      {pending ? (
        // Shaped like a ticket card, so the real one replaces it in place.
        <View accessibilityLabel="Loading tickets" className="px-4">
          <View className="flex-row items-center justify-between rounded-2xl border border-border px-4 py-4">
            <Skeleton className="h-4 w-36 rounded-md" />
            <Skeleton className="h-4 w-16 rounded-md" />
          </View>
        </View>
      ) : error ? (
        <View className="flex-row items-center justify-between px-4">
          <Text className="text-muted text-sm">
            Prices are unavailable right now.
          </Text>
          <Button onPress={onRetry} size="sm" variant="ghost">
            <Button.Label>Retry</Button.Label>
          </Button>
        </View>
      ) : inventory && inventory.tiers.length > 0 ? (
        // While another date's prices load, its old tiers stay in place
        // (dimmed, not tappable) so the screen does not jump.
        <View
          className={stale ? "opacity-50" : undefined}
          pointerEvents={stale ? "none" : "auto"}
        >
          <TicketSelection
            choice={choice}
            onChange={onChange}
            tiers={inventory.tiers}
          />
        </View>
      ) : (
        <Text className="px-4 text-muted text-sm">
          {inventory?.soldOut
            ? "Sold out for this date."
            : "No tickets on sale yet."}
        </Text>
      )}
    </View>
  );
}

type CheckoutBarProps = {
  checking: boolean;
  summary: string | null;
  totalMinor: number | null;
  notice: string | null;
  canContinue: boolean;
  starting: boolean;
  onContinue: () => void;
};

/**
 * Pinned above the tab bar so the buy action never scrolls away or sits
 * under the bar. iOS draws the native bar over content, so the bar's height
 * is added as clearance there.
 */
function CheckoutBar({
  checking,
  summary,
  totalMinor,
  notice,
  canContinue,
  starting,
  onContinue,
}: CheckoutBarProps) {
  const tabBarHeight = useTabBarHeight();

  return (
    <View
      className="gap-2 border-border border-t bg-background px-4 pt-3"
      style={{
        paddingBottom: Platform.OS === "ios" ? tabBarHeight + 8 : 12,
      }}
    >
      {notice ? (
        <Text className="text-center text-muted text-sm">{notice}</Text>
      ) : null}
      <View className="flex-row items-center gap-4">
        <View className="flex-1">
          {totalMinor == null ? (
            <Text className="text-muted text-sm">
              {checking ? "Checking prices…" : "Pick tickets to continue"}
            </Text>
          ) : (
            <>
              <Text className="font-bold text-lg tabular-nums">
                {formatPrice(totalMinor)}
              </Text>
              {summary ? (
                <Text className="text-muted text-xs" numberOfLines={1}>
                  {summary}
                </Text>
              ) : null}
            </>
          )}
        </View>
        <Button
          className="min-w-36"
          isDisabled={!canContinue || starting}
          onPress={onContinue}
        >
          {starting ? <ActivityIndicator color="white" /> : null}
          <Button.Label>Get tickets</Button.Label>
        </Button>
      </View>
    </View>
  );
}

type OverviewEvent = {
  title: string;
  venue: string | null;
  city: string | null;
  description: string | null;
  imageUrl: string | null;
  startsAt: string;
  sessions: EventSession[];
};

function EventOverview({ event }: { event: OverviewEvent }) {
  const startsAt = validDate(event.startsAt);
  const when = whenLabel(event.startsAt, event.sessions);

  return (
    <>
      {event.imageUrl ? (
        <Image
          accessibilityIgnoresInvertColors
          className="w-full bg-surface"
          contentFit="cover"
          source={{ uri: event.imageUrl }}
          style={{ aspectRatio: 16 / 9 }}
        />
      ) : (
        <View className="w-full items-center justify-center bg-p-500 py-10">
          {startsAt ? (
            <>
              <Text className="font-bold text-4xl text-white">
                {format(startsAt, "d")}
              </Text>
              <Text className="text-base text-white uppercase">
                {format(startsAt, "MMMM")}
              </Text>
            </>
          ) : null}
        </View>
      )}

      <View className="gap-2 px-4 pt-5">
        <Text className="font-bold text-2xl">{event.title}</Text>
        <View className="gap-1.5 pt-1">
          {event.venue || event.city ? (
            <Fact icon={MapPinIcon}>
              {[event.venue, event.city].filter(Boolean).join(", ")}
            </Fact>
          ) : null}
          {when ? <Fact icon={CalendarIcon}>{when}</Fact> : null}
        </View>
        {event.description ? (
          <Text className="pt-2 text-base leading-6">{event.description}</Text>
        ) : null}
      </View>
    </>
  );
}

function EventUnavailable({
  pending,
  error,
  onRetry,
}: {
  pending: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  if (pending) {
    return (
      <Screen statusBarStyle="light">
        <ScreenHeader title="Event" />
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator />
        </View>
      </Screen>
    );
  }

  const notFound = isDefinedOrpcError(error) && error.code === "NOT_FOUND";

  return (
    <Screen statusBarStyle="light">
      <ScreenHeader title="Event" />
      <View className="flex-1 items-center justify-center gap-2 px-6">
        <Text className="font-semibold text-lg">
          {notFound ? "Event not found" : "We couldn't load this event"}
        </Text>
        <Text className="text-center text-muted text-sm">
          {notFound
            ? "This event may no longer be on sale."
            : "Check your connection and try again."}
        </Text>
        {notFound ? null : (
          <Button className="mt-2" onPress={onRetry}>
            <Button.Label>Retry</Button.Label>
          </Button>
        )}
      </View>
    </Screen>
  );
}

export function EventDetailScreen() {
  const { id } = useRoute("EventDetail").params;
  const [sessionId, setSessionId] = useState<string | null>(null);
  // `undefined` means the buyer has not touched the tickets yet, so a lone
  // tier may be picked for them; `null` means a choice was cleared on purpose
  // (it went out of stock) and must stay cleared.
  const [pickedChoice, setChoice] = useState<TicketChoice | null | undefined>(
    undefined
  );

  const queryClient = useQueryClient();
  const eventQuery = useQuery({
    ...orpc.events.get.queryOptions({ input: { id } }),
    // Draw what the list already knows (name, image, venue, date) at once;
    // dates and tickets follow when the full event arrives.
    placeholderData: () => listedEvent(queryClient, id),
  });
  const event = eventQuery.data;
  const eventLoading = eventQuery.isPlaceholderData;
  usePrefetchSessionInventory(id, eventLoading ? undefined : event?.sessions);
  const selectedSessionId = sessionId ?? event?.sessions[0]?.id ?? null;
  const selectedSession = event?.sessions.find(
    (candidate) => candidate.id === selectedSessionId
  );

  const inventoryQuery = useQuery({
    ...orpc.events.inventory.queryOptions({
      input: {
        eventId: id,
        sessionId: selectedSessionId ?? undefined,
        revision: selectedSession?.revision ?? undefined,
      },
    }),
    enabled: event !== undefined && !eventLoading,
    placeholderData: keepPreviousData,
  });
  // `shownInventory` may still be the previous date's while this one loads;
  // only `inventory` (this date's) drives the choice, total and checkout.
  const shownInventory = inventoryQuery.data;
  const stale = inventoryQuery.isPlaceholderData;
  const inventory = stale ? undefined : shownInventory;

  // With one ticket type on sale there is nothing to choose: start with one
  // of it selected so the buyer goes straight to quantity and checkout.
  const availableTiers = inventory?.tiers.filter(tierAvailable) ?? [];
  const onlyTier =
    inventory?.tiers.length === 1 && availableTiers.length === 1
      ? availableTiers[0]
      : undefined;
  const choice =
    pickedChoice === undefined
      ? onlyTier
        ? { tierId: onlyTier.id, quantity: 1 }
        : null
      : pickedChoice;

  const selectedTier = inventory?.tiers.find(
    (tier) => tier.id === choice?.tierId
  );
  const { canContinue, notice, onContinue, resetNotice, starting } =
    useEventCheckout({
      eventId: id,
      session: selectedSession,
      choice,
      tier: selectedTier,
      soldOut: inventory?.soldOut === true,
      onUnavailable: () => {
        setChoice(null);
        inventoryQuery.refetch();
      },
    });

  const totalMinor =
    choice && selectedTier ? choice.quantity * selectedTier.priceMinor : null;

  if (!event) {
    return (
      <EventUnavailable
        error={eventQuery.error}
        onRetry={() => eventQuery.refetch()}
        pending={eventQuery.isPending}
      />
    );
  }

  const sessionDate = selectedSession
    ? validDate(selectedSession.startsAt)
    : null;
  const summary = [
    sessionDate ? format(sessionDate, "EEE d MMM · h:mm a") : null,
    choice
      ? `${choice.quantity} ${choice.quantity === 1 ? "ticket" : "tickets"}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Screen statusBarStyle="light">
      <ScreenHeader title={event.title} />

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 24 }}
      >
        <EventOverview event={event} />

        {event.sessions.length > 1 ? (
          <SessionPicker
            onSelect={(next) => {
              setSessionId(next);
              setChoice(undefined);
              resetNotice();
            }}
            selectedId={selectedSessionId}
            sessions={event.sessions}
          />
        ) : null}

        <TicketsSection
          choice={choice}
          error={inventoryQuery.isError}
          inventory={shownInventory}
          onChange={setChoice}
          onRetry={() => inventoryQuery.refetch()}
          pending={eventLoading || inventoryQuery.isPending}
          stale={stale}
        />

        {event.pointsFrom > 0 ? (
          <View className="mx-4 mt-5 rounded-xl bg-s-75 px-4 py-3">
            <Text className="text-sm">
              Earn about {event.pointsFrom} Dream Points with this ticket.
            </Text>
          </View>
        ) : null}
      </ScrollView>

      <CheckoutBar
        canContinue={canContinue}
        checking={stale}
        notice={notice}
        onContinue={onContinue}
        starting={starting}
        summary={summary || null}
        totalMinor={totalMinor}
      />
    </Screen>
  );
}

import {
  type StaticScreenProps,
  useNavigation,
  useRoute,
} from "@react-navigation/native";
import { Skeleton } from "heroui-native/skeleton";
import { useEffect } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  ScrollView,
  View,
} from "react-native";
import { ScreenHeader } from "#/components";
import { Button } from "#/components/heroui/button";
import { Screen } from "#/components/heroui/screen";
import { Text } from "#/components/heroui/text";
import { BookingDetailsSheet } from "./BookingDetailsSheet";
import { BottomBar } from "./BottomBar";
import { DatePicker } from "./DatePicker";
import { EventUnavailable } from "./EventUnavailable";
import { formatEventDate } from "./eventDate";
import { SignInSheet } from "./SignInSheet";
import { formatPrice, ticketsLabel, totalMinor } from "./selection";
import { TicketCard } from "./TicketCard";
import { TicketSteppers } from "./TicketSteppers";
import { useCheckout } from "./useCheckout";
import { type TicketChoiceParams, useTicketChoice } from "./useTicketChoice";

type Props = StaticScreenProps<TicketChoiceParams>;

/** The date's ticket types, or why there are none to choose from. */
function Tickets({
  choice,
  locked,
}: {
  choice: ReturnType<typeof useTicketChoice>;
  locked: boolean;
}) {
  const { shownTiers, settled } = choice;

  if (choice.sessions && !choice.session) {
    return null;
  }
  if (choice.failed) {
    return (
      <View className="flex-row items-center justify-between gap-3 px-4">
        <Text className="flex-1 text-muted text-sm">
          Prices are unavailable right now.
        </Text>
        <Button
          className="h-auto min-h-11"
          onPress={choice.retryPrices}
          variant="ghost"
        >
          <Button.Label>Retry</Button.Label>
        </Button>
      </View>
    );
  }
  if (!shownTiers) {
    return (
      // Shaped like a ticket type, so the real one replaces it in place.
      <View accessibilityLabel="Loading tickets" accessible className="px-4">
        <View className="flex-row items-center justify-between rounded-2xl border border-border bg-surface px-4 py-6">
          <Skeleton className="h-4 w-36 rounded-md" />
          <Skeleton className="h-4 w-16 rounded-md" />
        </View>
      </View>
    );
  }
  if (shownTiers.length === 0) {
    return (
      <Text className="px-4 text-muted text-sm">No tickets on sale yet.</Text>
    );
  }
  return (
    <View className={settled ? undefined : "opacity-50"}>
      <TicketSteppers
        disabled={locked || !settled}
        onChange={choice.changeQuantity}
        quantities={choice.quantities}
        tiers={shownTiers}
      />
    </View>
  );
}

export function GetTicketsScreen(_props: Props) {
  const { params } = useRoute("GetTickets");
  // Sign-in lives in the root stack; this screen's own navigator has no such
  // screen.
  const rootNavigation = useNavigation();
  const choice = useTicketChoice(params);
  const { event, eventQuery, session, sessions, quantities, closed } = choice;
  const open = choice.settled && closed === null;

  const tiers = choice.shownTiers ?? [];
  const lines = tiers.flatMap((tier) => {
    const quantity = quantities[tier.id];
    return quantity ? [{ name: tier.name, quantity }] : [];
  });
  // While another date's prices load, no total on screen is the right one.
  const total = open && lines.length > 0 ? totalMinor(quantities, tiers) : null;
  const allFree =
    tiers.length > 0 && tiers.every(({ priceMinor }) => priceMinor === 0);
  const free = total === null ? allFree : total === 0;
  const noRevision =
    session && !session.revision ? "This date can't be booked right now" : null;
  const disabled =
    total === null ||
    closed !== null ||
    noRevision !== null ||
    !session?.revision;

  const checkout = useCheckout({
    eventId: params.id,
    session: open && session ? session : undefined,
    quantities,
    total,
    onStockChanged: choice.recheckStock,
  });
  const { step, closeStep, details } = checkout;
  const starting = step === "starting";
  const busy = disabled || starting;

  // A sheet over a choice that just changed would pay for something the buyer
  // has not seen, so it closes and the card explains.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new notice closes it
  useEffect(() => {
    if (choice.notice) {
      closeStep();
      AccessibilityInfo.announceForAccessibility(choice.notice);
    }
  }, [choice.notice]);
  useEffect(() => {
    if (checkout.notice) {
      AccessibilityInfo.announceForAccessibility(checkout.notice);
    }
  }, [checkout.notice]);

  if (!event) {
    return (
      <EventUnavailable
        error={eventQuery.error}
        onRetry={() => eventQuery.refetch()}
        pending={eventQuery.isPending}
        title="Get tickets"
      />
    );
  }

  const startsAt = session?.startsAt ?? null;
  const date = startsAt
    ? formatEventDate(startsAt, session?.timezone ?? null, "card")
    : sessions
      ? "Choose a date"
      : null;
  const emptied = choice.notice !== null && lines.length === 0;
  const checking =
    closed === null &&
    !choice.settled &&
    !choice.failed &&
    !(sessions && !session);

  return (
    <Screen screenClassName="bg-background" statusBarStyle="light">
      <ScreenHeader title="Get tickets" />

      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-4 pt-4"
        contentContainerStyle={{ paddingBottom: 24 }}
      >
        <View className="px-4">
          <TicketCard
            artwork={false}
            date={date}
            status={closed ? null : choice.notice}
            tickets={
              lines.length > 0
                ? ticketsLabel(lines)
                : emptied
                  ? "Choose again"
                  : "Choose tickets"
            }
            title={event.title}
            venue={[event.venue, event.city].filter(Boolean).join(", ") || null}
          >
            {total === null ? null : (
              <>
                <View className="flex-row items-center justify-between gap-3">
                  <Text className="font-semibold text-base">Tickets</Text>
                  <Text className="font-semibold text-base tabular-nums">
                    {formatPrice(total)}
                  </Text>
                </View>
                {free ? null : (
                  <Text className="text-muted text-sm">
                    Plus a payment fee, shown before you pay
                  </Text>
                )}
              </>
            )}
          </TicketCard>
        </View>

        {closed ? null : (
          <>
            {sessions && (sessions.length > 1 || !session) ? (
              <DatePicker
                disabled={starting}
                onSelect={(next) => {
                  choice.selectSession(next);
                  checkout.clearNotice();
                }}
                selectedId={session?.id ?? null}
                sessions={sessions}
              />
            ) : null}
            <Tickets choice={choice} locked={starting} />
          </>
        )}

        {checkout.email ? (
          <Text className="px-4 text-muted text-sm">
            {`Booking as ${checkout.email}`}
          </Text>
        ) : null}
      </ScrollView>

      <BottomBar
        notice={checkout.notice}
        summary={
          closed ? null : noRevision ? (
            <Text className="text-muted text-sm">{noRevision}</Text>
          ) : total === null ? (
            <Text className="text-muted text-sm">
              {checking ? "Checking prices…" : "Pick tickets to continue"}
            </Text>
          ) : (
            <Text className="font-bold text-lg tabular-nums">
              {formatPrice(total)}
            </Text>
          )
        }
      >
        <Button
          accessibilityRole="button"
          accessibilityState={{
            disabled: busy,
            busy: starting,
          }}
          className="h-auto min-h-12 min-w-36 py-3"
          isDisabled={busy}
          onPress={() => {
            checkout.pay();
          }}
        >
          {starting ? <ActivityIndicator color="white" /> : null}
          <Button.Label>
            {closed ?? (free ? "Get tickets" : "Pay on Shows")}
          </Button.Label>
        </Button>
      </BottomBar>

      <SignInSheet
        isOpen={step === "signIn"}
        onClose={closeStep}
        onCreateAccount={() => {
          closeStep();
          rootNavigation.navigate("SignUp");
        }}
        onSignIn={() => {
          closeStep();
          rootNavigation.navigate("SignIn", { redirect: true });
        }}
      />
      <BookingDetailsSheet
        fields={details.fields}
        isOpen={step === "details"}
        // Another account must not inherit what the last buyer typed.
        key={checkout.buyerId}
        onClose={closeStep}
        onSave={(booking) => {
          checkout.pay(booking);
        }}
        refused={details.refused}
      />
    </Screen>
  );
}

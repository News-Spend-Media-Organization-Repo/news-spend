import {
  CommonActions,
  StackActions,
  useNavigation,
  useRoute,
} from "@react-navigation/native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useSnapshot } from "valtio";
import { orpc } from "#/lib/orpc";
import { authState } from "#/state/auth";
import type { EventSession } from "./eventSales";
import { openCheckout } from "./openCheckout";
import { isDefinedOrpcError } from "./orpcError";
import type { Quantities } from "./selection";

export type BookingField = "name" | "phone";
export type Booking = { name?: string; phone?: string };
type Step = "idle" | "signIn" | "details" | "starting";

const FAILED = "We couldn't start checkout. Please try again.";
const TOO_MANY = "Too many tries. Please wait a minute and try again.";
const CLOSED = "Checkout closed. You can try again whenever you're ready.";
const CHANGED = "Your tickets changed. Check the total and try again.";

type ChoiceSnapshot = {
  sessionId: string;
  revision: string;
  quantities: string;
  total: number | null;
};

function quantitiesKey(quantities: Quantities): string {
  return JSON.stringify(
    Object.entries(quantities).sort(([left], [right]) =>
      left.localeCompare(right)
    )
  );
}

function sameChoice(
  left: ChoiceSnapshot | null,
  right: ChoiceSnapshot | null
): boolean {
  return Boolean(
    left &&
      right &&
      left.sessionId === right.sessionId &&
      left.revision === right.revision &&
      left.quantities === right.quantities &&
      left.total === right.total
  );
}

/**
 * Which booking detail a checkout was refused for. Both use the BAD_REQUEST
 * code, so the server's fixed message is all that tells them apart.
 */
function refusedField(message: string): BookingField | null {
  if (message.includes("phone number")) {
    return "phone";
  }
  return message.includes("last name") ? "name" : null;
}

type Args = {
  eventId: string;
  /** Left out until this date's own prices are known: nothing is sent. */
  session: EventSession | undefined;
  quantities: Quantities;
  /** What the buyer is looking at: null until a date's prices are settled. */
  total: number | null;
  /** Shows no longer sells the selection as asked. */
  onStockChanged: () => void;
};

/**
 * Everything between tapping Pay and the order screen. The server makes a retry
 * safe: it finds this buyer's unfinished order for the same date and tickets
 * and returns it, so the app must send an unchanged selection unchanged.
 */
export function useCheckout({
  eventId,
  session,
  quantities,
  total,
  onStockChanged,
}: Args) {
  const navigation = useNavigation("GetTickets");
  const { key: routeKey } = useRoute("GetTickets");
  const queryClient = useQueryClient();
  const { user } = useSnapshot(authState);
  const buyerId = user && !user.isAnonymous ? user.id : null;

  const [step, setStep] = useState<Step>("idle");
  const [notice, setNotice] = useState<string | null>(null);
  const [fields, setFields] = useState<BookingField[]>([]);
  const [refused, setRefused] = useState<BookingField | null>(null);

  // State is a render behind, too late to stop the second of two quick taps.
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const bookingQuery = useQuery(
    orpc.events.bookingDetails.queryOptions({
      // Per account and never kept, so one buyer cannot see another's details.
      queryKey: [...orpc.events.bookingDetails.queryKey(), buyerId],
      gcTime: 0,
      retry: false,
      networkMode: "always",
      enabled: buyerId !== null,
    })
  );
  const startCheckout = useMutation(
    // Offline, fail now: a paused request would open the browser much later.
    orpc.events.checkout.mutationOptions({ networkMode: "always" })
  );

  const choiceNow = (): ChoiceSnapshot | null =>
    session?.revision
      ? {
          sessionId: session.id,
          revision: session.revision,
          quantities: quantitiesKey(quantities),
          total,
        }
      : null;
  const latestChoice = useRef<ChoiceSnapshot | null>(null);
  latestChoice.current = choiceNow();
  const tappedChoice = useRef<ChoiceSnapshot | null>(null);

  const closeForChange = () => {
    tappedChoice.current = null;
    setStep("idle");
    setNotice(CHANGED);
  };

  /**
   * The order takes this screen's place, so Back goes to the event. The return
   * link may have opened that order already; then only this screen is removed.
   */
  const showOrder = (reference: string) =>
    navigation.dispatch((state) => {
      const openedIndex = state.routes.findIndex(
        ({ name, params }) =>
          name === "Order" &&
          (params as { reference?: string } | undefined)?.reference ===
            reference
      );
      if (openedIndex === -1) {
        return StackActions.replace("Order", { reference });
      }
      const openedKey = state.routes[openedIndex]?.key;
      const routes = state.routes
        .slice(0, openedIndex + 1)
        .filter(({ key }) => key !== routeKey);
      return CommonActions.reset({
        ...state,
        routes,
        index: routes.findIndex(({ key }) => key === openedKey),
      });
    });

  const askFor = (missing: BookingField[], wrong: BookingField | null) => {
    setFields(missing);
    setRefused(wrong);
    setStep("details");
  };

  const onFailure = (error: unknown, booking: Booking | undefined) => {
    // A phone number may have been saved before the rest failed.
    bookingQuery.refetch();
    const code = isDefinedOrpcError(error) ? error.code : null;
    const message = error instanceof Error ? error.message : "";

    if (code === "UNAUTHORIZED" || code === "FORBIDDEN") {
      setStep("signIn");
      return;
    }
    const field = code === "BAD_REQUEST" ? refusedField(message) : null;
    if (field) {
      if (!sameChoice(tappedChoice.current, latestChoice.current)) {
        closeForChange();
        return;
      }
      const asked = booking ? fields : [];
      askFor(
        asked.includes(field) ? asked : [...asked, field],
        booking?.[field] ? field : null
      );
      return;
    }
    if (code === "INSUFFICIENT_STOCK" || code === "NOT_FOUND") {
      onStockChanged();
      return;
    }
    // The event may have moved on since it was loaded; retry with the latest.
    queryClient.invalidateQueries({
      queryKey: orpc.events.get.key({ input: { id: eventId } }),
    });
    setNotice(code === "TOO_MANY_REQUESTS" ? TOO_MANY : FAILED);
  };

  const pay = async (booking?: Booking) => {
    const tickets = Object.entries(quantities).map(([type, quantity]) => ({
      type,
      quantity,
    }));
    if (inFlight.current) {
      return;
    }
    const choice = choiceNow();
    if (!(choice && session?.revision) || tickets.length === 0) {
      // Prices are being checked again: show that instead of a sheet over it.
      setStep("idle");
      return;
    }
    if (buyerId === null) {
      setStep("signIn");
      return;
    }
    if (booking) {
      if (!sameChoice(tappedChoice.current, choice)) {
        closeForChange();
        return;
      }
    } else {
      tappedChoice.current = choice;
    }

    inFlight.current = true;
    setNotice(null);
    setStep("starting");
    try {
      if (!booking) {
        // Without an answer, go on: checkout itself says what is missing.
        const details =
          bookingQuery.data ?? (await bookingQuery.refetch()).data;
        if (!mounted.current) {
          return;
        }
        if (!sameChoice(tappedChoice.current, latestChoice.current)) {
          closeForChange();
          return;
        }
        if (details?.needsName || details?.needsPhone) {
          askFor(
            [
              ...(details.needsName ? (["name"] as const) : []),
              ...(details.needsPhone ? (["phone"] as const) : []),
            ],
            null
          );
          return;
        }
      }
      if (!sameChoice(tappedChoice.current, latestChoice.current)) {
        closeForChange();
        return;
      }

      const checkout = await startCheckout.mutateAsync({
        eventId,
        sessionId: session.id,
        sessionRevision: session.revision,
        tickets,
        booking,
      });
      if (!mounted.current) {
        return;
      }
      if (!checkout.reused) {
        // However this ends, the order exists and its screen says where it
        // stands. A browser that will not open can be tried again there.
        await openCheckout(checkout.checkoutUrl).catch(() => null);
      }
      if (!mounted.current) {
        return;
      }
      if (checkout.reference) {
        showOrder(checkout.reference);
      } else {
        setNotice(CLOSED);
      }
    } catch (error) {
      if (mounted.current) {
        onFailure(error, booking);
      }
    } finally {
      inFlight.current = false;
      setStep((current) => (current === "starting" ? "idle" : current));
    }
  };

  return {
    pay,
    step,
    /** Closes a sheet. A checkout already under way is left alone. */
    closeStep: () =>
      setStep((current) => (current === "starting" ? current : "idle")),
    notice,
    clearNotice: () => setNotice(null),
    buyerId,
    /** What the details sheet asks for, and which answer was refused. */
    details: { fields, refused },
    email: bookingQuery.data?.email || null,
  };
}

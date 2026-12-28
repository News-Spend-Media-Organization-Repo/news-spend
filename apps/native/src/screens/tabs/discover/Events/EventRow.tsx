import { PressableFeedback } from "heroui-native/pressable-feedback";
import { useWindowDimensions, View } from "react-native";
import { Image } from "#/components/heroui/image";
import { Text } from "#/components/heroui/text";
import type { RouterOutputs } from "#/lib/orpc";
import { toInstant } from "#/utils/toInstant";
import { formatEventDate, formatEventSpan } from "./eventDate";
import { Artwork, TearLine } from "./TicketParts";

export type EventRowEvent = RouterOutputs["events"]["list"]["data"][number];

type EventRowProps = {
  event: EventRowEvent;
  onPress: () => void;
  /** A short row for lists that mix events with other things. */
  compact?: boolean;
};

const LAGOS = "Africa/Lagos";

/** Text this much larger than usual gets two lines for venue and date. */
const STACK_AT_FONT_SCALE = 1.3;

/** Minor units are kobo; the app shows whole naira. */
export function formatNaira(minor: number): string {
  return `₦${Math.round(minor / 100).toLocaleString("en-NG")}`;
}

/** Whether the event can still be bought: Shows sales flag and its end time. */
function hasEnded(event: EventRowEvent, now = Date.now()): boolean {
  if (!event.onSale) {
    return true;
  }
  if (!event.endsAt) {
    return false;
  }
  const ends = toInstant(event.endsAt);
  return Number.isFinite(ends.getTime()) && ends.getTime() < now;
}

/** "From ₦5,000", "Free", "Ended", or nothing when the price is unknown. */
export function eventPrice(event: EventRowEvent): string | null {
  if (hasEnded(event)) {
    return "Ended";
  }
  if (event.free) {
    return "Free";
  }
  return event.fromPriceMinor == null
    ? null
    : `From ${formatNaira(event.fromPriceMinor)}`;
}

/** What a screen reader says for a whole event. */
export function eventLabel(event: EventRowEvent): string {
  return [
    event.title,
    event.venue,
    formatEventSpan(event.startsAt, event.endsAt ?? null, LAGOS),
    eventPrice(event),
    event.pointsFrom > 0 ? "Earn Dream Points" : null,
  ]
    .filter(Boolean)
    .join(", ");
}

export function EventRow({ event, onPress, compact = false }: EventRowProps) {
  const stacked = useWindowDimensions().fontScale > STACK_AT_FONT_SCALE;
  const day = formatEventDate(event.startsAt, LAGOS, "day");
  const date = formatEventSpan(event.startsAt, event.endsAt ?? null, LAGOS);
  const subtitle = [event.venue, date].filter(Boolean).join(" · ");
  const price = eventPrice(event);
  const showPoints = event.pointsFrom > 0;
  const label = eventLabel(event);

  if (compact) {
    return (
      <PressableFeedback
        accessibilityLabel={label}
        accessibilityRole="button"
        onPress={onPress}
      >
        <View
          className="flex-row gap-3 border-border border-b px-3 py-3"
          testID="event-row-compact"
        >
          <View
            accessibilityElementsHidden
            className="size-16 items-center justify-center overflow-hidden rounded-lg bg-p-500"
            importantForAccessibility="no-hide-descendants"
          >
            {event.imageUrl ? (
              <Image
                className="size-16"
                contentFit="cover"
                source={{ uri: event.imageUrl }}
              />
            ) : (
              <Text className="text-center font-bold text-sm text-white">
                {day}
              </Text>
            )}
          </View>
          <View className="flex-1 justify-between gap-1">
            <Text
              accessible={false}
              className="font-medium text-base"
              numberOfLines={stacked ? 2 : 1}
            >
              {event.title}
            </Text>
            {subtitle ? (
              <Text
                accessible={false}
                className="text-muted text-sm"
                numberOfLines={stacked ? 2 : 1}
              >
                {subtitle}
              </Text>
            ) : null}
            <View className="flex-row flex-wrap items-center justify-between gap-x-3">
              {price ? (
                <Text accessible={false} className="font-semibold text-sm">
                  {price}
                </Text>
              ) : null}
              {showPoints ? (
                <Text accessible={false} className="text-muted text-xs">
                  Earn Dream Points
                </Text>
              ) : null}
            </View>
          </View>
        </View>
      </PressableFeedback>
    );
  }

  return (
    <PressableFeedback
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
    >
      <View className="mx-4 mb-3 overflow-hidden rounded-2xl border border-border bg-surface">
        <Artwork day={day} imageUrl={event.imageUrl ?? null} muted={false} />
        <View className="gap-1 px-4 pt-3 pb-1.5">
          <Text
            accessible={false}
            className="font-bold text-lg"
            numberOfLines={2}
          >
            {event.title}
          </Text>
          {subtitle ? (
            <Text
              accessible={false}
              className="text-muted text-sm"
              numberOfLines={stacked ? 2 : 1}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
        <TearLine />
        <View className="flex-row items-center justify-between px-4 pt-1.5 pb-4">
          {price ? (
            <Text accessible={false} className="font-semibold text-base">
              {price}
            </Text>
          ) : (
            <View />
          )}
          {showPoints ? (
            <Text accessible={false} className="text-muted text-xs">
              Earn Dream Points
            </Text>
          ) : null}
        </View>
      </View>
    </PressableFeedback>
  );
}

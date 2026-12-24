import { PressableFeedback } from "heroui-native/pressable-feedback";
import { useWindowDimensions, View } from "react-native";
import { Text } from "#/components/heroui/text";
import type { RouterOutputs } from "#/lib/orpc";
import { toInstant } from "#/utils/toInstant";
import { formatEventDate, formatEventSpan } from "./eventDate";
import { Artwork, TearLine } from "./TicketParts";

export type EventRowEvent = RouterOutputs["events"]["list"]["data"][number];

type EventRowProps = {
  event: EventRowEvent;
  onPress: () => void;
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

export function EventRow({ event, onPress }: EventRowProps) {
  const stacked = useWindowDimensions().fontScale > STACK_AT_FONT_SCALE;
  const day = formatEventDate(event.startsAt, LAGOS, "day");
  const date = formatEventSpan(event.startsAt, event.endsAt ?? null, LAGOS);
  const subtitle = [event.venue, date].filter(Boolean).join(" · ");
  const price = hasEnded(event)
    ? "Ended"
    : event.free
      ? "Free"
      : event.fromPriceMinor == null
        ? null
        : `From ${formatNaira(event.fromPriceMinor)}`;
  const showPoints = event.pointsFrom > 0;
  const label = [
    event.title,
    event.venue,
    date,
    price,
    showPoints ? "Earn Dream Points" : null,
  ]
    .filter(Boolean)
    .join(", ");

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

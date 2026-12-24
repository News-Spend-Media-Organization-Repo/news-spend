import { type ReactNode, useEffect, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { Icon } from "#/components/heroui/icon";
import { Image } from "#/components/heroui/image";
import { Text } from "#/components/heroui/text";
import { TicketIcon } from "#/lib/icons";

const GREY = 0.75;
const FADE_MS = 400;

/** Text this much larger than usual gets a line each for date and tickets. */
const STACK_AT_FONT_SCALE = 1.3;

/**
 * The event's picture, or a navy panel with its date. The grey sits under the
 * panel's text so that stays readable.
 */
function Artwork({
  imageUrl,
  day,
  muted,
}: {
  imageUrl: string | null;
  day: string | null;
  muted: boolean;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = imageUrl !== null && imageUrl !== failedUrl;

  const reducedMotion = useReducedMotion();
  const grey = useSharedValue(muted ? GREY : 0);
  const greyStyle = useAnimatedStyle(() => ({ opacity: grey.value }));

  useEffect(() => {
    const target = muted ? GREY : 0;
    if (grey.value === target) {
      return;
    }
    grey.value = reducedMotion
      ? target
      : withTiming(target, { duration: FADE_MS });
  }, [muted, reducedMotion, grey]);

  return (
    <View
      accessibilityElementsHidden
      className="min-h-32 items-center justify-center bg-p-500"
      importantForAccessibility="no-hide-descendants"
    >
      {showImage ? (
        <Image
          accessibilityIgnoresInvertColors
          className="absolute inset-0"
          contentFit="cover"
          onError={() => setFailedUrl(imageUrl)}
          source={{ uri: imageUrl }}
        />
      ) : null}
      <Animated.View
        className="absolute inset-0 bg-gray-500"
        pointerEvents="none"
        style={greyStyle}
        testID="ticket-artwork-muted"
      />
      {showImage ? null : day ? (
        <Text className="px-4 py-3 text-center font-bold text-4xl text-white">
          {day}
        </Text>
      ) : (
        <Icon color="white" name={TicketIcon} size={40} />
      )}
    </View>
  );
}

function Field({
  label,
  value,
  stacked,
}: {
  label: string;
  value: string;
  stacked: boolean;
}) {
  return (
    // Sharing the width only makes sense side by side; stacked, it would
    // collapse the field's height.
    <View className={stacked ? "gap-0.5" : "flex-1 gap-0.5"}>
      <Text accessible={false} className="text-muted text-xs">
        {label}
      </Text>
      <Text accessible={false} className="font-semibold text-sm">
        {value}
      </Text>
    </View>
  );
}

/** The tear line: a notch in each edge, joined by dashes. */
function TearLine() {
  return (
    <View className="h-6 justify-center">
      {/* iOS only draws dashes on a full border, so one is clipped to a line. */}
      <View className="mx-5 h-px overflow-hidden">
        <View className="h-4 border border-separator border-dashed" />
      </View>
      <View className="absolute -left-3 size-6 rounded-full border border-border bg-background" />
      <View className="absolute -right-3 size-6 rounded-full border border-border bg-background" />
    </View>
  );
}

type TicketCardProps = {
  title: string;
  venue: string | null;
  /** Already formatted, as `formatEventDate(…, "card")` gives it. */
  date: string | null;
  /** Already formatted, as `ticketsLabel` gives it. */
  tickets: string | null;
  imageUrl?: string | null;
  /** `formatEventDate(…, "day")`, for the panel shown without an image. */
  day?: string | null;
  /** `false` leaves out the picture and the panel. */
  artwork?: boolean;
  /** The rest of the stub, under the status: details, price, buttons. */
  children?: ReactNode;
} & TicketStatus;

/**
 * `muted` greys the artwork while this is not a ticket to get in with. Colour
 * alone does not say that, so a card that can be muted needs a status. The
 * card shows it at the top of the stub: do not repeat it in `children`.
 */
type TicketStatus =
  | { muted: boolean; status: string }
  | { muted?: false; status?: string | null };

/**
 * The one ticket the buyer fills in, pays for, gets back and keeps. Everything
 * above the tear line is read out as one sentence, with the status; the rest of
 * the stub stays separate, so its buttons can be reached.
 */
export function TicketCard({
  title,
  venue,
  date,
  tickets,
  imageUrl = null,
  day = null,
  artwork = true,
  muted = false,
  status = null,
  children,
}: TicketCardProps) {
  const stacked = useWindowDimensions().fontScale > STACK_AT_FONT_SCALE;
  const label = [title, venue, date, tickets, status]
    .filter(Boolean)
    .join(", ");

  const hasStub = Boolean(status || children);

  return (
    <View className="overflow-hidden rounded-2xl border border-border bg-surface">
      <View accessibilityLabel={label} accessible>
        {artwork ? (
          <Artwork day={day} imageUrl={imageUrl} muted={muted} />
        ) : null}
        <View className={hasStub ? "p-4 pb-1.5" : "p-4"}>
          <Text accessible={false} className="font-bold text-xl leading-7">
            {title}
          </Text>
          {venue ? (
            <Text accessible={false} className="text-muted text-sm">
              {venue}
            </Text>
          ) : null}
          {date || tickets ? (
            <View className={stacked ? "gap-3 pt-3" : "flex-row gap-3 pt-3"}>
              {date ? (
                <Field label="Date" stacked={stacked} value={date} />
              ) : null}
              {tickets ? (
                <Field label="Tickets" stacked={stacked} value={tickets} />
              ) : null}
            </View>
          ) : null}
        </View>
      </View>

      {hasStub ? (
        <>
          <TearLine />
          <View className="gap-1 px-4 pt-1.5 pb-4">
            {status ? (
              // Already read out with the ticket above.
              <Text
                accessible={false}
                className="font-semibold text-base"
                importantForAccessibility="no"
              >
                {status}
              </Text>
            ) : null}
            {children}
          </View>
        </>
      ) : null}
    </View>
  );
}

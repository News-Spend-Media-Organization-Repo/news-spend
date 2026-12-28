import type { ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";
import { Text } from "#/components/heroui/text";
import { Artwork, TearLine } from "./TicketParts";

/** Text this much larger than usual gets a line each for date and tickets. */
const STACK_AT_FONT_SCALE = 1.3;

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

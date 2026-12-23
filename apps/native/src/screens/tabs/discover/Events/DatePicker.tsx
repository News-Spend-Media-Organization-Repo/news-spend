import { Pressable, ScrollView } from "react-native";
import { Text } from "#/components/heroui/text";
import { formatEventDate } from "./eventDate";
import { type EventSession, sessionBookable } from "./eventSales";

type Props = {
  sessions: EventSession[];
  selectedId: string | null;
  disabled: boolean;
  onSelect: (session: EventSession) => void;
};

/**
 * Dates as a row of cards, the way a calendar strip reads, on the event's own
 * clock. A date that is not on sale stays visible but cannot be chosen.
 */
export function DatePicker({
  sessions,
  selectedId,
  disabled,
  onSelect,
}: Props) {
  const now = Date.now();

  return (
    <ScrollView
      accessibilityLabel="Choose a date"
      accessibilityRole="radiogroup"
      contentContainerClassName="gap-2 px-4"
      horizontal
      showsHorizontalScrollIndicator={false}
    >
      {sessions.map((session) => {
        const { id, startsAt, timezone } = session;
        const label = formatEventDate(startsAt, timezone, "long");
        if (!label) {
          return null;
        }
        const selected = id === selectedId;
        const open = sessionBookable(session, now);
        const ink = selected ? "text-accent-foreground" : "text-foreground";

        return (
          <Pressable
            accessibilityLabel={open ? label : `${label}, not on sale`}
            accessibilityRole="radio"
            accessibilityState={{
              checked: selected,
              disabled: disabled || !open,
            }}
            className={`min-w-24 items-center gap-0.5 rounded-2xl border px-3 py-3 ${
              selected ? "border-accent bg-accent" : "border-border bg-surface"
            } ${open ? "" : "opacity-50"}`}
            disabled={disabled || !open}
            key={id}
            onPress={() => onSelect(session)}
          >
            <Text className={`text-xs ${ink}`}>
              {formatEventDate(startsAt, timezone, "weekday")}
            </Text>
            <Text className={`font-bold text-xl tabular-nums ${ink}`}>
              {formatEventDate(startsAt, timezone, "day")}
            </Text>
            <Text className={`font-medium text-xs ${ink}`}>
              {open ? formatEventDate(startsAt, timezone, "time") : "Closed"}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

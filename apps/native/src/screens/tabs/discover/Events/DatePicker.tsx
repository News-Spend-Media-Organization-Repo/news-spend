import { useRef } from "react";
import { Pressable, ScrollView, type ScrollViewInstance } from "react-native";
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
  const scroller = useRef<ScrollViewInstance>(null);
  const viewportWidth = useRef<number | null>(null);
  const positions = useRef(new Map<string, { x: number; width: number }>());
  const scrolledFor = useRef<string | null>(null);

  const scrollToSelected = () => {
    if (!selectedId || scrolledFor.current === selectedId) {
      return;
    }
    const position = positions.current.get(selectedId);
    const width = viewportWidth.current;
    if (!position || width === null) {
      return;
    }
    scrolledFor.current = selectedId;
    if (position.x >= 0 && position.x + position.width <= width) {
      return;
    }
    scroller.current?.scrollTo({
      x: Math.max(0, position.x - 16),
      animated: false,
    });
  };

  return (
    <ScrollView
      accessibilityLabel="Choose a date"
      accessibilityRole="radiogroup"
      contentContainerClassName="gap-2 px-4"
      horizontal
      onLayout={(event) => {
        viewportWidth.current = event.nativeEvent.layout.width;
        scrollToSelected();
      }}
      ref={scroller}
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
            onLayout={(event) => {
              const { x, width } = event.nativeEvent.layout;
              positions.current.set(id, { x, width });
              scrollToSelected();
            }}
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

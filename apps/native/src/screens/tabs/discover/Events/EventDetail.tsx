import { useNavigation, useRoute } from "@react-navigation/native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { ScreenHeader } from "#/components";
import { Button } from "#/components/heroui/button";
import { Icon } from "#/components/heroui/icon";
import { Image } from "#/components/heroui/image";
import { Screen } from "#/components/heroui/screen";
import { Text } from "#/components/heroui/text";
import { CalendarIcon, MapPinIcon } from "#/lib/icons";
import { orpc } from "#/lib/orpc";
import { BottomBar } from "./BottomBar";
import { EventUnavailable } from "./EventUnavailable";
import { listedEvent, usePrefetchSessionInventory } from "./eventCache";
import { formatEventDate } from "./eventDate";
import { closedLabel, type EventDetail } from "./eventSales";
import { formatPrice } from "./selection";

const DESCRIPTION_LINES = 4;

/** One date in full, or how many there are and the days they span. */
function whenLabel({ startsAt, sessions }: EventDetail): string | null {
  const [first] = sessions;
  const last = sessions.at(-1);
  if (!(first && last) || first === last) {
    return formatEventDate(
      first?.startsAt ?? startsAt,
      first?.timezone ?? null,
      "long"
    );
  }

  const [from, to] = [first, last].map((session) =>
    (["weekday", "day"] as const)
      .map((style) =>
        formatEventDate(session.startsAt, session.timezone, style)
      )
      .filter(Boolean)
      .join(" ")
  );
  return `${sessions.length} dates · ${from} to ${to}`;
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

function Description({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const [long, setLong] = useState(false);

  return (
    <View className="pt-2">
      <Text
        className="text-base leading-6"
        numberOfLines={expanded ? undefined : DESCRIPTION_LINES}
        testID="event-description"
      >
        {text}
      </Text>
      {expanded ? null : (
        // Text cut to four lines cannot say whether there was more, so an
        // unseen copy is measured in full.
        <View
          accessibilityElementsHidden
          className="absolute inset-x-0 top-2 opacity-0"
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
        >
          <Text
            className="text-base leading-6"
            onTextLayout={({ nativeEvent }) =>
              setLong(nativeEvent.lines.length > DESCRIPTION_LINES)
            }
            testID="event-description-measure"
          >
            {text}
          </Text>
        </View>
      )}
      {long && !expanded ? (
        <Pressable
          accessibilityRole="button"
          className="min-h-11 justify-center self-start pr-4"
          onPress={() => setExpanded(true)}
        >
          <Text className="font-semibold text-base">Read more</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function EventOverview({ event }: { event: EventDetail }) {
  const when = whenLabel(event);
  const day = formatEventDate(
    event.sessions[0]?.startsAt ?? event.startsAt,
    event.sessions[0]?.timezone ?? null,
    "day"
  );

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
          {day ? (
            <Text className="font-bold text-4xl text-white">{day}</Text>
          ) : null}
        </View>
      )}

      <View className="gap-2 px-4 pt-5">
        <Text className="font-bold text-2xl">{event.title}</Text>
        <View className="gap-1.5 pt-1">
          {when ? <Fact icon={CalendarIcon}>{when}</Fact> : null}
          {event.venue || event.city ? (
            <Fact icon={MapPinIcon}>
              {[event.venue, event.city].filter(Boolean).join(", ")}
            </Fact>
          ) : null}
        </View>
        {event.description ? <Description text={event.description} /> : null}
      </View>
    </>
  );
}

export function EventDetailScreen() {
  const { id } = useRoute("EventDetail").params;
  const navigation = useNavigation("EventDetail");

  const queryClient = useQueryClient();
  const eventQuery = useQuery({
    ...orpc.events.get.queryOptions({ input: { id } }),
    // Draw what the list already knows (name, image, venue, date) at once;
    // the rest follows when the full event arrives.
    placeholderData: () => listedEvent(queryClient, id),
  });
  const event = eventQuery.data;
  const eventLoading = eventQuery.isPlaceholderData;
  usePrefetchSessionInventory(id, eventLoading ? undefined : event?.sessions);

  if (!event) {
    return (
      <EventUnavailable
        error={eventQuery.error}
        onRetry={() => eventQuery.refetch()}
        pending={eventQuery.isPending}
        title="Event"
      />
    );
  }

  // A list row has no dates yet, so it cannot say that the event is over.
  const closed = eventLoading ? null : closedLabel(event, Date.now());

  return (
    <Screen screenClassName="bg-background" statusBarStyle="light">
      <ScreenHeader title={event.title} />

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 24 }}
      >
        <EventOverview event={event} />

        {event.pointsFrom > 0 ? (
          <View className="mx-4 mt-5 rounded-xl bg-s-75 px-4 py-3">
            <Text className="text-sm">
              Earn about {event.pointsFrom} Dream Points with this ticket.
            </Text>
          </View>
        ) : null}
      </ScrollView>

      <BottomBar
        summary={
          event.fromPriceMinor === null ? null : (
            <>
              {event.fromPriceMinor > 0 ? (
                <Text className="text-muted text-xs">From</Text>
              ) : null}
              <Text className="font-bold text-lg tabular-nums">
                {formatPrice(event.fromPriceMinor)}
              </Text>
            </>
          )
        }
      >
        <Button
          className="h-auto min-h-12 min-w-36 py-3"
          isDisabled={closed !== null}
          onPress={() => navigation.navigate("GetTickets", { id })}
        >
          <Button.Label>{closed ?? "Get tickets"}</Button.Label>
        </Button>
      </BottomBar>
    </Screen>
  );
}

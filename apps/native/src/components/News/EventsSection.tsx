import { useNavigation } from "@react-navigation/native";
import { memo } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import { ScrollView } from "react-native-gesture-handler";
import { trackDiscover } from "#/lib/discoverAnalyticsClient";
import {
  type EventRowEvent,
  eventLabel,
  eventPrice,
} from "#/screens/tabs/discover/Events/EventRow";
import { formatEventDate } from "#/screens/tabs/discover/Events/eventDate";
import { Text } from "../heroui/text";
import { FeedSection } from "./FeedSection";
import { PointsPill } from "./StoryFoot";

const LAGOS = "Africa/Lagos";
const CARD_WIDTH = 262;

function EventCard({ event }: { event: EventRowEvent }) {
  const navigation = useNavigation();
  const { width } = useWindowDimensions();
  const [day, month] =
    formatEventDate(event.startsAt, LAGOS, "day")?.split(" ") ?? [];
  const when = [
    formatEventDate(event.startsAt, LAGOS, "weekday"),
    formatEventDate(event.startsAt, LAGOS, "time"),
  ]
    .filter(Boolean)
    .join(" ");
  const price = eventPrice(event);

  return (
    <Pressable
      accessibilityLabel={eventLabel(event)}
      accessibilityRole="button"
      className="justify-between gap-2.5 rounded-xl bg-white p-3"
      onPress={() => {
        trackDiscover({
          event: "open",
          itemType: "event",
          itemId: event.id,
          section: "home",
        });
        navigation.navigate("EventDetail", { id: event.id });
      }}
      style={{ width: Math.min(CARD_WIDTH, width * 0.8) }}
    >
      <View className="flex-row items-center gap-2.5">
        {day && month ? (
          <View className="min-h-13 w-12 items-center justify-center rounded-[9px] bg-p-500 py-1">
            <Text
              accessible={false}
              className="font-bold text-white text-xl/[22px]"
              maxFontSizeMultiplier={1.3}
            >
              {day}
            </Text>
            <Text
              accessible={false}
              className="font-semibold text-white text-xs/[14px]"
              maxFontSizeMultiplier={1.3}
            >
              {month}
            </Text>
          </View>
        ) : null}
        <Text
          accessible={false}
          className="flex-1 font-semibold text-[15px]/[20px]"
          numberOfLines={2}
        >
          {event.title}
        </Text>
      </View>
      <Text
        accessible={false}
        className="text-[#5C5C66] text-[13px]"
        numberOfLines={1}
      >
        {[when, event.city ?? event.venue].filter(Boolean).join(", ")}
      </Text>
      <View className="flex-row items-center justify-between gap-2">
        <Text
          accessible={false}
          className="shrink font-semibold text-[13px] text-p-500"
          numberOfLines={1}
        >
          {price}
        </Text>
        {event.pointsFrom > 0 ? <PointsPill label="Earn points" /> : null}
      </View>
    </Pressable>
  );
}

function EventsSection({ events }: { events: EventRowEvent[] }) {
  const navigation = useNavigation("NewsHome");

  return (
    <FeedSection
      onSeeAll={() =>
        navigation.navigate("Discover", {
          screen: "DiscoverHome",
          params: { section: "events" },
        })
      }
      title="Upcoming events"
    >
      {events.length > 0 ? (
        <ScrollView
          contentContainerStyle={{ gap: 10, paddingHorizontal: 16 }}
          horizontal
          showsHorizontalScrollIndicator={false}
        >
          {events.map((event) => (
            <EventCard event={event} key={event.id} />
          ))}
        </ScrollView>
      ) : (
        <View className="px-4 pb-2">
          <Text className="text-muted text-sm">
            No upcoming events are available right now.
          </Text>
        </View>
      )}
    </FeedSection>
  );
}

export default memo(EventsSection);

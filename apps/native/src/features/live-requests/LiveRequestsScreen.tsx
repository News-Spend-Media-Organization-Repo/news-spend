import { NIGERIAN_STATES } from "@news-spend-media/payload/liveRequest/areas";
import { useNavigation } from "@react-navigation/native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import { useSnapshot } from "valtio";
import { Screen } from "#/components/heroui/screen";
import { Text } from "#/components/heroui/text";
import { toast } from "#/components/heroui/toast";
import { client } from "#/lib/orpc";
import { authState } from "#/state/auth";

export default function LiveRequestsScreen() {
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const { user } = useSnapshot(authState);
  const guest = !user || user.isAnonymous === true;
  const key = ["live-requests", user?.id ?? "guest"];
  const [choosing, setChoosing] = useState(false);
  const list = useQuery({
    queryKey: key,
    queryFn: () => client.liveRequest.list(),
  });
  const myState = list.data?.myState;
  const items =
    list.data?.items.filter((item) => !/^\[SAMPLE\]\s*/i.test(item.title)) ??
    [];

  async function choose(state: (typeof NIGERIAN_STATES)[number] | null) {
    try {
      await client.liveRequest.setArea({ state });
      setChoosing(false);
      await queryClient.invalidateQueries({ queryKey: key });
    } catch {
      toast.error("Couldn't save your state", {
        description: "Please check your connection and try again.",
      });
    }
  }

  return (
    <Screen className="bg-white" statusBarStyle="dark">
      <ScrollView contentContainerClassName="gap-4 px-4 pt-3 pb-safe-4">
        <Text>
          Our editors ask what is happening near you. Send what you have seen,
          safely.
        </Text>
        <Pressable
          accessibilityRole="button"
          className="rounded-xl border border-separator p-4"
          onPress={() => {
            if (guest) {
              navigation.navigate("SignIn", { redirect: true });
              return;
            }
            setChoosing(!choosing);
          }}
        >
          <Text className="font-semibold">
            {myState ? `Alerts for ${myState}` : "Choose your state for alerts"}
          </Text>
        </Pressable>
        {choosing ? (
          <View className="flex-row flex-wrap gap-2">
            {NIGERIAN_STATES.map((state) => (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: state === myState }}
                className={`rounded-full border px-3 py-2 ${state === myState ? "border-p-500 bg-p-500/10" : "border-separator"}`}
                key={state}
                onPress={() => choose(state)}
              >
                <Text>{state}</Text>
              </Pressable>
            ))}
            {myState ? (
              <Pressable
                accessibilityRole="button"
                className="px-3 py-2"
                onPress={() => choose(null)}
              >
                <Text className="text-danger">Stop alerts</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {list.isPending ? <ActivityIndicator /> : null}
        {list.isError ? (
          <Pressable accessibilityRole="button" onPress={() => list.refetch()}>
            <Text>Couldn't load requests. Tap to retry.</Text>
          </Pressable>
        ) : null}
        {!list.isPending && !list.isError && items.length === 0 ? (
          <Text className="text-muted">No open requests right now.</Text>
        ) : null}
        {items.map((item) => (
          <Pressable
            accessibilityRole="button"
            className="gap-1 rounded-xl border border-separator p-4"
            key={item.id}
            onPress={() => navigation.navigate("LiveRequest", { id: item.id })}
          >
            <Text className="font-bold text-lg">{item.title}</Text>
            <Text className="text-muted">
              {item.area ? `${item.area}, ` : ""}
              {item.state}
            </Text>
            <Text numberOfLines={2}>{item.instructions}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </Screen>
  );
}

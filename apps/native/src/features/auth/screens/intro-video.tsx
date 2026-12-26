import { useNavigation } from "@react-navigation/native";
import { useEvent, useEventListener } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "#/components/heroui/icon";
import { Screen } from "#/components/heroui/screen";
import { Text } from "#/components/heroui/text";
import { useMarkInteractive } from "#/hooks/useMarkInteractive";
import { SpeakerHighIcon, SpeakerSlashIcon } from "#/lib/icons";

const WELCOME_VIDEO = require("../../../../assets/videos/welcome.mp4");

/** The video's own backdrop, so the letterbox on tall phones does not show. */
const BACKDROP = "#033365";

/** Plays once before onboarding. It never traps the reader: Skip, the end of
 * the video and a playback error all lead on. */
const IntroVideo = () => {
  const navigation = useNavigation("IntroVideo");
  const insets = useSafeAreaInsets();
  const [muted, setMuted] = useState(false);
  const left = useRef(false);
  const player = useVideoPlayer(WELCOME_VIDEO, (created) => {
    created.play();
  });
  const { status } = useEvent(player, "statusChange", {
    status: player.status,
  });

  useMarkInteractive(true);

  const leave = useCallback(() => {
    if (left.current) {
      return;
    }
    left.current = true;
    player.pause();
    navigation.replace("Onboarding");
  }, [navigation, player]);

  useEventListener(player, "playToEnd", leave);

  useEffect(() => {
    if (status === "error") {
      leave();
    }
  }, [status, leave]);

  return (
    <Screen preset="fixed" statusBarStyle="light">
      <View style={{ flex: 1, backgroundColor: BACKDROP }}>
        <VideoView
          accessibilityLabel="Welcome to NewsSpend video"
          contentFit="contain"
          nativeControls={false}
          player={player}
          style={{ flex: 1 }}
        />
        <View
          className="absolute right-4 left-4 flex-row justify-between"
          style={{ bottom: insets.bottom + 16 }}
        >
          <Pressable
            accessibilityLabel={muted ? "Turn sound on" : "Turn sound off"}
            accessibilityRole="button"
            className="size-12 items-center justify-center rounded-full bg-black/40"
            onPress={() => {
              player.muted = !muted;
              setMuted(!muted);
            }}
          >
            <Icon
              color="white"
              name={muted ? SpeakerSlashIcon : SpeakerHighIcon}
              size={22}
            />
          </Pressable>
          <Pressable
            accessibilityLabel="Skip welcome video"
            accessibilityRole="button"
            className="h-12 justify-center rounded-full bg-black/40 px-6"
            onPress={leave}
          >
            <Text className="font-semibold text-white">Skip</Text>
          </Pressable>
        </View>
      </View>
    </Screen>
  );
};

export default IntroVideo;

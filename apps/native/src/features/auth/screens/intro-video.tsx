import { useNavigation } from "@react-navigation/native";
import { useEvent, useEventListener } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "#/components/heroui/icon";
import { Screen } from "#/components/heroui/screen";
import { Text } from "#/components/heroui/text";
import { useMarkInteractive } from "#/hooks/useMarkInteractive";
import { PlayIcon, SpeakerHighIcon, SpeakerSlashIcon } from "#/lib/icons";

const WELCOME_VIDEO = require("../../../../assets/videos/welcome.mp4");

/** The video's own backdrop, so the letterbox on tall phones does not show. */
const BACKDROP = "#033365";

/** Plays once before onboarding. It never traps the reader: Skip, the end of
 * the video and a playback error all lead on. */
const IntroVideo = () => {
  const navigation = useNavigation("IntroVideo");
  const insets = useSafeAreaInsets();
  const [muted, setMuted] = useState(Platform.OS === "web");
  const left = useRef(false);
  const player = useVideoPlayer(WELCOME_VIDEO, (created) => {
    // Browsers only autoplay muted video (local preview).
    created.muted = Platform.OS === "web";
    created.play();
  });
  const { status } = useEvent(player, "statusChange", {
    status: player.status,
  });

  const { isPlaying } = useEvent(player, "playingChange", {
    isPlaying: player.playing,
  });

  useMarkInteractive(true);

  // A browser ignores play() made before the video is on screen, so ask again
  // once it is ready.
  useEffect(() => {
    if (status === "readyToPlay") {
      player.play();
    }
  }, [status, player]);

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
        {/* Tap the picture to pause or carry on. */}
        <Pressable
          accessibilityLabel={isPlaying ? "Pause video" : "Play video"}
          accessibilityRole="button"
          className="absolute inset-0 items-center justify-center"
          onPress={() => (isPlaying ? player.pause() : player.play())}
        >
          {isPlaying ? null : (
            <View className="size-20 items-center justify-center rounded-full bg-accent">
              <Icon color="#111827" name={PlayIcon} size={36} weight="fill" />
            </View>
          )}
        </Pressable>
        <View
          className="absolute right-4 left-4 flex-row justify-between"
          style={{ bottom: insets.bottom + 16 }}
        >
          <Pressable
            accessibilityLabel={muted ? "Turn sound on" : "Turn sound off"}
            accessibilityRole="button"
            className="h-12 min-w-12 flex-row items-center justify-center gap-2 rounded-full bg-black/40 px-3"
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
            {muted ? (
              <Text className="font-semibold text-white">Tap for sound</Text>
            ) : null}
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

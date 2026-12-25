import { ErrorBoundary } from "@sentry/react-native";
import { DetourProvider } from "@swmansion/react-native-detour";
import type { HeroUINativeConfig } from "heroui-native/provider";
import { HeroUINativeProvider } from "heroui-native/provider";
import { useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import {
  KeyboardAvoidingView,
  KeyboardProvider,
} from "react-native-keyboard-controller";
import {
  initialWindowMetrics,
  SafeAreaProvider,
} from "react-native-safe-area-context";
import { ToastBridge } from "#/components/heroui/toast";
import OfflineAlert from "#/components/OfflineAlert";
import { useAppStateFocusManager } from "#/hooks/useAppStateFocusManager";
import { useFeatureFlagsSync } from "#/hooks/useFeatureFlagsSync";
import { useOnlineManager } from "#/hooks/useOnlineManager";
import usePushNotification from "#/hooks/usePushNotification";
import { detourConfig } from "#/lib/detour";
import { discoverAnalyticsClient } from "#/lib/discoverAnalyticsClient";
import { IconContext } from "#/lib/icons";
import { newsAnalyticsClient } from "#/lib/newsAnalyticsClient";
import { partnerEventsClient } from "#/lib/partnerEventsClient";
import { useUpdates } from "#/lib/UpdatesProvider";
import { useAfterStartup } from "#/utils/afterStartup";

type Props = {
  children: React.ReactNode;
};

const toastContentWrapper = (children: React.ReactNode) => (
  <KeyboardAvoidingView
    behavior="padding"
    className="flex-1"
    keyboardVerticalOffset={12}
    pointerEvents="box-none"
  >
    {children}
  </KeyboardAvoidingView>
);

const config: HeroUINativeConfig = {
  textProps: {
    allowFontScaling: true,
    maxFontSizeMultiplier: 1.2,
    minimumFontScale: 0.5,
  },
  devInfo: {
    stylingPrinciples: false,
  },
  toast: {
    insets: { left: 16, right: 16 },
    contentWrapper: toastContentWrapper,
  },
};

export const Provider = ({ children }: Props) => {
  usePushNotification();
  // Without this React Query believes it is online forever, and offline
  // queries fail through the full retry ladder instead of pausing.
  useOnlineManager();
  // Without this, backgrounding and reopening the app never refetches
  // stale queries — React Native has no browser window to emit its own
  // focus event.
  useAppStateFocusManager();
  useFeatureFlagsSync();
  const { updateSheet } = useUpdates();

  // The effect below is not needed for the first screen, and it is expensive
  // in the way that matters at startup: the analytics client starts a poller.
  // Held until the first frames are done.
  const startupSettled = useAfterStartup();

  useEffect(() => {
    if (!startupSettled) {
      return;
    }
    newsAnalyticsClient.start();
    discoverAnalyticsClient.start();
    partnerEventsClient.start();
    return () => {
      newsAnalyticsClient.stop();
      discoverAnalyticsClient.stop();
      partnerEventsClient.stop();
    };
  }, [startupSettled]);

  return (
    <DetourProvider config={detourConfig}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider initialMetrics={initialWindowMetrics}>
          <KeyboardProvider>
            <HeroUINativeProvider config={config}>
              <ErrorBoundary>
                <IconContext.Provider
                  value={{
                    weight: "bold",
                    // color: "#eee",
                  }}
                >
                  {children}
                  {updateSheet}
                </IconContext.Provider>
              </ErrorBoundary>
              <ToastBridge />
              <OfflineAlert />
            </HeroUINativeProvider>
          </KeyboardProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </DetourProvider>
  );
};

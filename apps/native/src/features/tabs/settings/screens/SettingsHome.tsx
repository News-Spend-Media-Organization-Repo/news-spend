import { useNavigation } from "@react-navigation/native";
import { useQuery } from "@tanstack/react-query";
import * as Application from "expo-application";
import { Avatar } from "heroui-native/avatar";
import { Card } from "heroui-native/card";
import { useThemeColor } from "heroui-native/hooks";
import { ListGroup } from "heroui-native/list-group";
import { PressableFeedback } from "heroui-native/pressable-feedback";
import { Separator } from "heroui-native/separator";
import { Spinner } from "heroui-native/spinner";
import { Switch } from "heroui-native/switch";
import { cn } from "heroui-native/utils";
import { Fragment, useCallback, useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSnapshot } from "valtio";
import { Button } from "#/components/heroui/button";
import { Icon } from "#/components/heroui/icon";
import { ProgressBar } from "#/components/heroui/progress";
import { Screen } from "#/components/heroui/screen";
import { Text } from "#/components/heroui/text";
import { useMarkInteractive } from "#/hooks/useMarkInteractive";
import {
  ArrowClockwiseIcon,
  ArticleIcon,
  BellRingingIcon,
  ChartLineIcon,
  HardDrivesIcon,
  IdentificationBadgeIcon,
  LockKeyIcon,
  MonitorIcon,
  PhoneCallIcon,
  ShareIcon,
  StarIcon,
  TicketIcon,
  TrashIcon,
  UserIcon,
  UserMinusIcon,
} from "#/lib/icons";
import { orpc } from "#/lib/orpc";
import { openMyTicketsAction } from "#/navigation/openMyTickets";
import { appearanceState, setDarkMode } from "#/state/appearance";
import { authState, logout } from "#/state/auth";
import { useEventsEnabled } from "#/state/feature-flags";
import { useTabBarHeight } from "#/state/route-state";
import { FOR_YOU_ENABLED } from "#/utils/featureFlags";
import { avatarColor } from "#/utils/index";
import { RateAppSheet } from "./rate-app/RateAppSheet";

type SettingsItem = {
  title: string;
  icon: typeof UserIcon;
  screen: any;
  authRequired?: boolean;
  danger?: boolean;
};

const settingsItems: SettingsItem[] = [
  ...(FOR_YOU_ENABLED
    ? [
        {
          title: "For You Preferences",
          icon: StarIcon,
          screen: "ForYouPreferences",
          authRequired: true,
        },
      ]
    : []),
  {
    title: "Profile",
    icon: UserIcon,
    screen: "Profile",
    authRequired: true,
  },
  {
    title: "FAQ",
    icon: ArticleIcon,
    screen: "FAQ",
  },
  {
    title: "My event tickets",
    icon: TicketIcon,
    screen: "MyTickets",
  },
  {
    title: "Activities",
    icon: ChartLineIcon,
    screen: "Activities",
    authRequired: true,
  },
  {
    title: "IWitness Report",
    icon: ArticleIcon,
    screen: "Report",
  },
  {
    title: "Live Requests",
    icon: BellRingingIcon,
    screen: "LiveRequests",
  },
  {
    title: "Share This App",
    icon: ShareIcon,
    screen: "ShareApp",
  },
  {
    title: "Rate This App",
    icon: StarIcon,
    screen: "RateApp",
  },
  {
    title: "Follow Us",
    icon: IdentificationBadgeIcon,
    screen: "Socials",
  },
  {
    title: "Notification Manager",
    icon: BellRingingIcon,
    screen: "Notification",
    authRequired: true,
  },
  {
    title: "Data Manager",
    icon: HardDrivesIcon,
    screen: "DataManager",
    authRequired: true,
  },
  {
    title: "Contact Us",
    icon: PhoneCallIcon,
    screen: "Support",
  },
  {
    title: "Legal Agreement",
    icon: LockKeyIcon,
    screen: "Legal",
  },
  {
    title: "Blocked Users",
    icon: UserMinusIcon,
    screen: "BlockedUsers",
    authRequired: true,
  },
  {
    title: "Delete Account",
    icon: TrashIcon,
    screen: "DeleteAccount",
    authRequired: true,
    danger: true,
  },
];

function SettingsHome() {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const tabBarHeight = useTabBarHeight();
  const { user } = useSnapshot(authState);
  const { darkMode } = useSnapshot(appearanceState);
  const isGuest = user?.isAnonymous === true;
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [rateSheetOpen, setRateSheetOpen] = useState(false);

  // Static menu screen: interactive as soon as it renders.
  useMarkInteractive(true);

  const handleLogout = useCallback(async () => {
    setIsLoggingOut(true);
    try {
      await logout();
    } catch (error) {
      console.error("Logout failed:", error);
    } finally {
      setIsLoggingOut(false);
    }
  }, []);

  const handleSignIn = useCallback(() => {
    navigation.navigate("SignIn", { redirect: true });
  }, [navigation]);

  const handlePress = useCallback(
    async (screen: any, authRequired = false) => {
      if (authRequired && (!user || user?.isAnonymous)) {
        return navigation.navigate("SignIn", { redirect: true });
      }
      if (screen === "RateApp") {
        // Not a route: Rate This App opens a sheet over this screen.
        setRateSheetOpen(true);
        return;
      }
      if (screen === "MyTickets") {
        navigation.dispatch(openMyTicketsAction());
        return;
      }
      navigation.navigate(screen);
    },
    [navigation, user]
  );

  const appVersion = Application.nativeApplicationVersion ?? "1.0.0";
  const buildNumber = Application.nativeBuildVersion ?? "1";

  return (
    <Screen statusBarStyle={darkMode ? "light" : "dark"}>
      <ScrollView
        contentContainerStyle={{
          // Clear the floating Sign In / Log Out CTA, which sits above the
          // native tab bar on both platforms (see the Button below).
          paddingBottom: 170 + insets.bottom,
        }}
        showsVerticalScrollIndicator={false}
      >
        <ListHeader onPress={handlePress} />
        <View className="p-4">
          <Text className="text-center font-medium text-md text-muted">
            Version {appVersion} ({buildNumber})
          </Text>
        </View>
      </ScrollView>
      <Button
        className="absolute right-0 bottom-safe-offset-4 left-0 mx-4"
        // isDisabled={isLoggingOut}
        onPress={isGuest ? handleSignIn : handleLogout}
        // The native bar overlays the content area on both platforms and never
        // reaches the JS safe-area insets (the app uses
        // react-native-safe-area-context's provider, so RNScreens' interface
        // insets — the bar height — stop at the native side). Clearing only
        // the inset would leave this button behind the bar: 65pt is the 49pt iOS
        // bar the inset doesn't cover, and Android's own height includes the
        // inset the class above has already added.
        style={{
          marginBottom:
            Platform.OS === "ios" ? 65 : tabBarHeight - insets.bottom,
        }}
      >
        {isLoggingOut ? <Spinner /> : null}
        <Button.Label>{isGuest ? "Sign In" : "Log Out"}</Button.Label>
      </Button>
      <RateAppSheet
        isOpen={rateSheetOpen}
        onOpenChange={setRateSheetOpen}
        onSendFeedback={() => navigation.navigate("Support")}
      />
    </Screen>
  );
}

// ─── ListHeader ───────────────────────────────────────────────────────────────

type ListHeaderProps = {
  onPress: (screen: any, authRequired?: boolean) => void;
};

function ListHeader({ onPress }: ListHeaderProps) {
  const navigation = useNavigation();
  const { user } = useSnapshot(authState);
  const { darkMode } = useSnapshot(appearanceState);
  const isGuest = user?.isAnonymous === true;
  const dangerColor = useThemeColor("danger");
  const eventsEnabled = useEventsEnabled();
  const items = settingsItems.filter(
    ({ screen }) => eventsEnabled || screen !== "MyTickets"
  );

  const {
    data: totalPoints,
    isLoading,
    isRefetching,
    refetch,
  } = useQuery(
    orpc.activity.totalPoints.queryOptions({
      enabled: Boolean(user) && !user?.isAnonymous,
      refetchInterval: 10 * 60 * 1000,
    })
  );

  const maxValue = 300_000;
  const progressPercentage = Math.round(((totalPoints ?? 0) / maxValue) * 100);

  return (
    <View className="gap-4 px-4 pt-4">
      <Card className="gap-3 rounded-xl px-3 pt-4 pb-4">
        <Card.Header className="mb-2 flex-row items-center gap-3">
          <Avatar size="lg" style={{ backgroundColor: avatarColor(user?.id) }}>
            <Avatar.Image />
            <Avatar.Fallback>
              {user?.name
                .split(" ")
                .map((n) => n[0])
                .join("")}
            </Avatar.Fallback>
          </Avatar>
          <View className="flex-1">
            <Text className="font-semibold text-lg">
              ID: <Text>{isGuest ? "Guest" : user?.user_id}</Text>
            </Text>
            <Text className="font-semibold text-md uppercase">
              {isGuest ? "Guest" : (user?.username ?? user?.name)}
            </Text>
          </View>
        </Card.Header>

        <Card.Body className="flex-row items-center justify-between pb-3">
          <View>
            <View className="flex-row items-center gap-1">
              {user ? (
                <Button onPress={() => refetch()} variant="ghost">
                  <Button.Label className="font-semibold text-lg">
                    {totalPoints ?? 0}
                  </Button.Label>
                  {isLoading || isRefetching ? (
                    <Spinner color="default" size="sm" />
                  ) : (
                    <Icon
                      name={ArrowClockwiseIcon}
                      size={16}
                      weight="regular"
                    />
                  )}
                </Button>
              ) : null}
            </View>
            <Text>Rewards Points</Text>
          </View>
          <Button onPress={() => navigation.navigate("PlayLottery")}>
            <Button.Label>Use Points</Button.Label>
          </Button>
        </Card.Body>

        <Card.Footer>
          <ProgressBar size="lg" value={Math.max(progressPercentage, 3)} />
          <Text className="mt-1 font-semibold">
            {totalPoints ?? 0} / {maxValue.toLocaleString()} points
          </Text>
        </Card.Footer>
      </Card>

      <ListGroup>
        <ListGroup.Item>
          <ListGroup.ItemPrefix>
            <Icon name={MonitorIcon} size={22} />
          </ListGroup.ItemPrefix>
          <ListGroup.ItemContent>
            <ListGroup.ItemTitle>Dark mode</ListGroup.ItemTitle>
            <ListGroup.ItemDescription>
              Use a darker look throughout NewsSpend
            </ListGroup.ItemDescription>
          </ListGroup.ItemContent>
          <ListGroup.ItemSuffix>
            <Switch
              accessibilityLabel="Dark mode"
              isSelected={darkMode}
              onSelectedChange={setDarkMode}
            >
              <Switch.Thumb />
            </Switch>
          </ListGroup.ItemSuffix>
        </ListGroup.Item>
        <Separator className="mx-4" />
        {items.map((item, index) => (
          <Fragment key={item.title}>
            <PressableFeedback
              animation={false}
              onPress={() => onPress(item.screen, Boolean(item.authRequired))}
            >
              <PressableFeedback.Scale>
                <ListGroup.Item disabled>
                  <ListGroup.ItemPrefix>
                    <Icon
                      color={item.danger ? dangerColor : undefined}
                      name={item.icon}
                      size={22}
                    />
                  </ListGroup.ItemPrefix>
                  <ListGroup.ItemContent>
                    <ListGroup.ItemTitle
                      className={cn(item.danger ? "text-danger" : undefined)}
                    >
                      {item.title}
                    </ListGroup.ItemTitle>
                  </ListGroup.ItemContent>
                  <ListGroup.ItemSuffix />
                </ListGroup.Item>
              </PressableFeedback.Scale>
              <PressableFeedback.Ripple />
            </PressableFeedback>
            {index < items.length - 1 && <Separator className="mx-4" />}
          </Fragment>
        ))}
      </ListGroup>
    </View>
  );
}

export default SettingsHome;

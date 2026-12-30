import {
  FOR_YOU_PAGE_SIZE,
  FOR_YOU_REFRESH_INTERVAL_MS,
  MAX_FOR_YOU_RESULTS,
  type OpportunityProfile,
  type TrackingStatus,
} from "@news-spend-media/payload/opportunities/model";
import type { StaticScreenProps } from "@react-navigation/native";
import { useIsFocused, useNavigation } from "@react-navigation/native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { Image } from "expo-image";
import { BottomSheet } from "heroui-native/bottom-sheet";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Linking,
  Pressable,
  ScrollView,
  Share,
  Switch,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSnapshot } from "valtio";
import { Button } from "#/components/heroui/button";
import { Icon } from "#/components/heroui/icon";
import { Screen } from "#/components/heroui/screen";
import { Text } from "#/components/heroui/text";
import {
  ArrowLeftIcon,
  BellIcon,
  BookmarkSimpleIcon,
  CaretRightIcon,
  ChartLineIcon,
  DotsThreeIcon,
  EyeSlashIcon,
  FlagIcon,
  type Icon as IconComponent,
  MinusCircleIcon,
  PencilSimpleLineIcon,
  SealQuestionIcon,
  ShareNetworkIcon,
  TargetIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
} from "#/lib/icons";
import type { RouterOutputs } from "#/lib/orpc";
import { client, orpc } from "#/lib/orpc";
import { authState } from "#/state/auth";
import { useTabBarHeight } from "#/state/route-state";

type Page =
  | "feed"
  | "intro"
  | "interests"
  | "refine"
  | "saved"
  | "dna"
  | "preferences"
  | "notifications"
  | "tracking"
  | "insights"
  | "guidance"
  | "detail";
type Item = RouterOutputs["forYou"]["feed"]["items"][number];
type Menu = {
  item: Item;
  kind: "feedback" | "report" | "reminder" | "source" | "tracking";
} | null;
const DAY_MS = 86_400_000;
const isClosingSoon = (item: Item) =>
  Boolean(item.deadline && Date.parse(item.deadline) - Date.now() < 7 * DAY_MS);
const isNew = (item: Item) =>
  Date.now() - Date.parse(item.publishedAt) < 3 * DAY_MS;
const isTrending = (item: Item) => item.popularity > 1;
function deadlineText(deadline: string): string {
  const left = Date.parse(deadline) - Date.now();
  if (left <= 0) {
    return "Deadline Passed";
  }
  const date = new Date(deadline).toLocaleDateString();
  const days = Math.floor(left / DAY_MS);
  if (days > 14) {
    return `Deadline: ${date}`;
  }
  const countdown = ["Closes today", "Closes tomorrow"][days];
  return `${countdown ?? `Closes in ${days} days`} · ${date}`;
}

// For You has its own amber and navy look, taken from the approved prototype.
const CHIP_ON = "rounded-full border border-[#F59E0B] bg-[#F59E0B] px-4 py-2";
const CHIP_ON_TEXT = "font-semibold text-[#111827] text-sm";
const DARK_PANEL = "gap-3 rounded-2xl border border-border bg-surface p-4";
const DARK_CHIP = "rounded-full border border-border bg-background px-4 py-2";
const DARK_CHIP_TEXT = "font-semibold text-foreground text-sm";

const HOW_IT_WORKS = [
  [
    "Choose your interests",
    "Jobs, scholarships, immigration, grants and more.",
  ],
  ["Fine-tune them", "Pick the areas and destinations you care about."],
  [
    "We find opportunities",
    "We extract details from linked pages. Confirm eligibility and deadlines with the source.",
  ],
  ["It learns with you", "What you read, save and share shapes your feed."],
  [
    "Get reminders",
    "We can remind you before a deadline or when to revisit an opportunity.",
  ],
] as const;

function HowItWorks() {
  return (
    <View className={DARK_PANEL}>
      <Text className="font-bold text-s-500 text-lg">How For You works</Text>
      {HOW_IT_WORKS.map(([title, body], index) => (
        <View className="flex-row gap-3" key={title}>
          <View className="size-7 items-center justify-center rounded-full bg-[#F59E0B]">
            <Text className="font-bold text-[#111827] text-sm">
              {index + 1}
            </Text>
          </View>
          <View className="flex-1">
            <Text className="font-semibold text-foreground">{title}</Text>
            <Text className="text-muted text-sm">{body}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const REPORT_REASONS = [
  "Expired opportunity",
  "Incorrect information",
  "Suspicious or misleading content",
  "Broken link",
  "Duplicate content",
  "Other",
] as const;
const STATUSES: TrackingStatus[] = [
  "Interested",
  "Planning to Apply",
  "In Progress",
  "Submitted",
  "Closed",
];
const LABELS: Partial<Record<Page, string>> = {
  saved: "Saved Opportunities",
  dna: "Your Opportunity DNA",
  preferences: "For You Preferences",
  notifications: "Notification Preferences",
  tracking: "Application Dashboard",
  interests: "Your Interests",
  refine: "Refine Your Interests",
  insights: "Your Insights",
  guidance: "Opportunity Guidance",
};

function Action({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      accessibilityLabel={label}
      className="bg-[#F59E0B]"
      isDisabled={disabled}
      onPress={onPress}
      size="sm"
    >
      <Button.Label className="font-semibold text-[#111827]">
        {label}
      </Button.Label>
    </Button>
  );
}
function MenuRow({
  icon,
  label,
  onPress,
  disabled = false,
  destructive = false,
}: {
  icon?: IconComponent;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      className="min-h-12 flex-row items-center gap-3 rounded-xl px-3 py-3 active:bg-[#F59E0B]/10 disabled:opacity-50"
      disabled={disabled}
      onPress={onPress}
    >
      {icon ? (
        <Icon
          className={destructive ? "text-danger" : "text-s-500"}
          name={icon}
          size={22}
          weight="bold"
        />
      ) : null}
      <Text
        className={`flex-1 text-base ${destructive ? "text-danger" : "text-foreground"}`}
      >
        {label}
      </Text>
    </Pressable>
  );
}
function Shortcut({
  icon,
  label,
  onPress,
}: {
  icon: IconComponent;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      className="w-32 gap-2 rounded-xl border border-separator bg-surface p-3 active:opacity-70"
      onPress={onPress}
    >
      <Icon className="text-s-500" name={icon} size={22} weight="bold" />
      <Text className="font-semibold text-sm leading-tight" numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}
function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <View className="flex-row items-center justify-between gap-4 py-3">
      <Text className="flex-1">{label}</Text>
      <Switch
        accessibilityLabel={label}
        onValueChange={onChange}
        value={value}
      />
    </View>
  );
}

export default function ForYouScreen() {
  return <ForYouExperience />;
}
export function ForYouPreferencesScreen() {
  return <ForYouExperience initialPage="preferences" />;
}
export function OpportunityScreen({
  route,
}: StaticScreenProps<{ id: string }>) {
  return <ForYouExperience initialId={route.params.id} initialPage="detail" />;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: This established screen composes the app's existing For You workflows in one navigation surface.
function ForYouExperience({
  initialPage = "feed",
  initialId,
}: {
  initialPage?: Page;
  initialId?: string;
}) {
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const { user } = useSnapshot(authState);
  const guest = !user || user.isAnonymous === true;
  const isFocused = useIsFocused();
  const tabHeight = useTabBarHeight();
  const [page, setPage] = useState<Page>(initialPage);
  const [selectedId, setSelectedId] = useState(initialId ?? "");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [searchText, setSearchText] = useState("");
  const [draft, setDraft] = useState<OpportunityProfile | null>(null);
  const [menu, setMenu] = useState<Menu>(null);
  // The last menu shown, so the sheet keeps its content while it animates
  // closed after `menu` is cleared.
  // (React's "store information from previous renders" pattern; a ref
  // written during render would break the React Compiler's rules.)
  const [shownMenu, setShownMenu] = useState<Menu>(null);
  if (menu && menu !== shownMenu) {
    setShownMenu(menu);
  }
  const reminderHasFutureDeadline = Boolean(
    shownMenu?.kind === "reminder" &&
      shownMenu.item.deadline &&
      Date.parse(shownMenu.item.deadline) > Date.now()
  );
  const insets = useSafeAreaInsets();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [nextOffset, setNextOffset] = useState<number | null | undefined>(
    undefined
  );
  const [extraItems, setExtraItems] = useState<Item[]>([]);
  const [goals, setGoals] = useState("");
  const [guidanceResult, setGuidanceResult] = useState<{
    answer: string;
    suggestions: RouterOutputs["forYou"]["guidance"]["suggestions"];
    disclaimer: string;
  } | null>(null);
  const readSignalsSent = useRef(new Set<string>());
  const key = ["for-you", user?.id ?? "guest"];
  const catalog = useQuery({
    queryKey: [...key, "catalog"],
    queryFn: () => client.forYou.catalog(),
  });
  const profile = useQuery({
    queryKey: [...key, "profile"],
    queryFn: () => client.forYou.profile(),
    enabled: !guest,
  });
  const feed = useQuery({
    queryKey: [...key, "feed-v4", category, search],
    queryFn: () =>
      client.forYou.feed({
        category: category || undefined,
        query: search,
        offset: 0,
        limit: FOR_YOU_PAGE_SIZE,
      }),
    staleTime: FOR_YOU_REFRESH_INTERVAL_MS,
    refetchInterval: page === "feed" ? FOR_YOU_REFRESH_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
  });
  const saves = useQuery({
    queryKey: [...key, "saves"],
    queryFn: () => client.forYou.saves(),
    enabled: !guest,
  });
  const detail = useQuery({
    queryKey: [...key, "detail", selectedId],
    queryFn: () => client.forYou.detail({ id: selectedId }),
    enabled: Boolean(selectedId) && page === "detail",
  });
  const insights = useQuery({
    ...orpc.forYou.insights.queryOptions(),
    enabled: !guest && (page === "insights" || page === "dna"),
  });
  const guidanceMutation = useMutation(orpc.forYou.guidance.mutationOptions());
  const currentProfile = draft ?? profile.data;
  const savedIds = new Set(saves.data?.map((item) => item.id) ?? []);
  const label = (value: string) =>
    catalog.data?.find((item) => item.key === value)?.label ?? value;
  const nextPageOffset =
    nextOffset === undefined ? feed.data?.nextOffset : nextOffset;

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (menu) {
          setMenu(null);
          return true;
        }
        if (page !== "feed") {
          setPage("feed");
          return true;
        }
        return false;
      }
    );
    return () => subscription.remove();
  }, [page, menu]);

  useEffect(() => {
    const content = detail.data;
    if (
      !content ||
      page !== "detail" ||
      !isFocused ||
      guest ||
      !profile.data?.consent ||
      !profile.data.personalized ||
      readSignalsSent.current.has(content.id)
    ) {
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const startTimer = () => {
      if (timer) {
        clearTimeout(timer);
      }
      timer = setTimeout(() => {
        readSignalsSent.current.add(content.id);
        client.forYou
          .feedback({
            id: content.id,
            action: "read",
            eventId: Crypto.randomUUID(),
          })
          .catch(() => undefined);
      }, 15_000);
    };
    const stopTimer = () => {
      if (timer) {
        clearTimeout(timer);
      }
      timer = undefined;
    };
    if (AppState.currentState === "active") {
      startTimer();
    }
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        startTimer();
      } else {
        stopTimer();
      }
    });
    return () => {
      stopTimer();
      subscription.remove();
    };
  }, [
    detail.data,
    guest,
    isFocused,
    page,
    profile.data?.consent,
    profile.data?.personalized,
  ]);

  function requireAccount(): boolean {
    if (!guest) {
      return true;
    }
    navigation.navigate("SignIn", { redirect: true });
    return false;
  }
  async function run(work: () => Promise<unknown>, message = "") {
    if (busy) {
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      await work();
      setExtraItems([]);
      setNextOffset(undefined);
      await queryClient.invalidateQueries({ queryKey: key });
      if (message) {
        setNotice(message);
      }
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setBusy(false);
    }
  }
  async function signal(
    item: Pick<Item, "id">,
    action: "open" | "read" | "save" | "share" | "more" | "less" | "dismiss"
  ) {
    if (!guest && profile.data?.personalized && profile.data.consent) {
      await client.forYou.feedback({
        id: item.id,
        action,
        eventId: Crypto.randomUUID(),
      });
    }
  }
  function editInterests() {
    if (requireAccount() && profile.data) {
      setDraft({
        ...profile.data,
        interests: [...profile.data.interests],
        preferences: { ...profile.data.preferences },
      });
      setPage("interests");
    }
  }
  async function persistDraft(skipRefinement = false) {
    if (!currentProfile) {
      return;
    }
    await run(async () => {
      await client.forYou.updateProfile({
        ...currentProfile,
        preferences: skipRefinement ? {} : currentProfile.preferences,
      });
      setDraft(null);
      setPage("feed");
    }, "Your preferences have been saved.");
  }
  function openItem(item: Item) {
    setSelectedId(item.id);
    setAnswer("");
    setQuestion("");
    setPage("detail");
    run(() => signal(item, "open"));
  }
  function openOpportunity(id: string) {
    setSelectedId(id);
    setAnswer("");
    setQuestion("");
    setPage("detail");
    signal({ id }, "open").catch(() => undefined);
  }
  function toggleSave(item: Pick<Item, "id">) {
    if (!requireAccount()) {
      return;
    }
    run(
      async () => {
        const saving = !savedIds.has(item.id);
        await client.forYou.save({ id: item.id, saved: saving });
        if (saving) {
          await signal(item, "save");
        }
      },
      savedIds.has(item.id) ? "Removed from Saved Opportunities" : "Saved"
    );
  }
  function updateToggle(field: "personalized" | "consent", value: boolean) {
    if (!(profile.data && requireAccount())) {
      return;
    }
    run(
      () =>
        client.forYou.updateProfile({
          ...profile.data,
          [field]: value,
          ...(field === "consent" && !value ? { personalized: false } : {}),
          ...(field === "personalized" && value ? { consent: true } : {}),
        }),
      "Personalization preferences updated"
    );
  }
  function updateNotification(
    field: keyof OpportunityProfile["notifications"],
    value: boolean
  ) {
    if (!profile.data) {
      return;
    }
    run(
      () =>
        client.forYou.updateProfile({
          ...profile.data,
          notifications: { ...profile.data.notifications, [field]: value },
        }),
      "Notification preferences updated"
    );
  }
  // A reminder lives on a saved item, so save first and then ask when.
  function alertMe(item: Item) {
    if (!requireAccount()) {
      return;
    }
    run(async () => {
      if (!savedIds.has(item.id)) {
        await client.forYou.save({ id: item.id, saved: true });
        await signal(item, "save");
      }
      setMenu({ item, kind: "reminder" });
    });
  }
  function card(item: Item) {
    const hasFutureDeadline = Boolean(
      item.deadline && Date.parse(item.deadline) > Date.now()
    );
    const deadlinePassed = Boolean(
      item.deadline && Date.parse(item.deadline) <= Date.now()
    );
    return (
      <View
        className="gap-3 rounded-2xl border border-separator bg-surface p-4"
        key={item.id}
      >
        <View className="flex-row items-center justify-between gap-2">
          <View className="flex-1 flex-row flex-wrap items-center gap-2">
            <Text className="rounded-md bg-[#EEF1F7] px-2 py-1 font-bold text-[#1F2937] text-xs uppercase">
              {label(item.category)}
            </Text>
            {item.kind === "news" ? (
              <Text className="rounded-full bg-[#E0E7FF] px-2 py-1 font-semibold text-[#3730A3] text-xs">
                News
              </Text>
            ) : null}
            {item.trust === "unverified" ? (
              <Text className="rounded-full bg-[#FEF3C7] px-2 py-1 font-semibold text-[#92400E] text-xs">
                Unverified source
              </Text>
            ) : (
              <Text className="rounded-full bg-[#DCFCE7] px-2 py-1 font-semibold text-[#166534] text-xs">
                {item.trust === "official"
                  ? "Official source"
                  : "Verified source"}
              </Text>
            )}
          </View>
          <Pressable
            accessibilityLabel={`Options for ${item.title}`}
            accessibilityRole="button"
            className="-my-2 -mr-2 size-11 items-center justify-center rounded-full active:bg-[#F59E0B]/10"
            onPress={() => setMenu({ item, kind: "feedback" })}
          >
            <Icon
              className="text-muted"
              name={DotsThreeIcon}
              size={22}
              weight="bold"
            />
          </Pressable>
        </View>
        <Pressable accessibilityRole="button" onPress={() => openItem(item)}>
          <Text className="font-bold text-lg">{item.title}</Text>
        </Pressable>
        <Text className="text-muted">
          {item.provider}
          {item.location ? ` · ${item.location}` : ""}
        </Text>
        <Text numberOfLines={3}>{item.summary}</Text>
        {item.deadline ? (
          <Text className="self-start rounded-full bg-s-75 px-3 py-1 font-semibold text-foreground text-sm">
            {deadlineText(item.deadline)}
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={() => setNotice(item.reason)}
        >
          <Text className="rounded-xl border border-s-200 bg-s-75 p-3 font-semibold text-foreground text-sm">
            ✨ Why you're seeing this · {item.reason}
          </Text>
        </Pressable>
        <View className="flex-row flex-wrap items-center justify-between gap-1 border-separator border-t pt-2">
          <Pressable
            accessibilityRole="button"
            className="min-h-11 flex-row items-center gap-1 rounded-xl bg-[#F59E0B] px-4 active:opacity-70"
            disabled={busy}
            onPress={() => openItem(item)}
          >
            <Text className="font-semibold text-foreground">
              {item.kind === "news" ? "Read more" : "View opportunity"}
            </Text>
            <Icon className="text-foreground" name={CaretRightIcon} size={16} />
          </Pressable>
          <View className="flex-row flex-wrap items-center justify-end gap-1">
            {item.kind === "opportunity" ? (
              <Pressable
                accessibilityHint={
                  hasFutureDeadline
                    ? "Choose when to be reminded before the deadline."
                    : deadlinePassed
                      ? "This opportunity has closed."
                      : "Choose when to be reminded to revisit this opportunity."
                }
                accessibilityLabel={`Alert me about ${item.title}`}
                accessibilityRole="button"
                accessibilityState={{ disabled: busy || deadlinePassed }}
                className="min-h-11 flex-row items-center gap-1 rounded-full px-2 active:bg-[#F59E0B]/10"
                disabled={busy || deadlinePassed}
                onPress={() => alertMe(item)}
                testID={`alert-opportunity-${item.id}`}
              >
                <Icon className="text-s-500" name={BellIcon} size={20} />
                <Text className="font-semibold text-sm">Alert me</Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityLabel={
                savedIds.has(item.id)
                  ? `Remove ${item.title} from favorites`
                  : `Add ${item.title} to favorites`
              }
              accessibilityRole="button"
              accessibilityState={{
                selected: savedIds.has(item.id),
                disabled: busy,
              }}
              className="min-h-11 flex-row items-center gap-1 rounded-full px-2 active:bg-[#F59E0B]/10"
              disabled={busy}
              onPress={() => toggleSave(item)}
              testID={`favorite-opportunity-${item.id}`}
            >
              <Icon
                className="text-s-500"
                name={BookmarkSimpleIcon}
                size={22}
                weight={savedIds.has(item.id) ? "fill" : "bold"}
              />
              <Text className="font-semibold text-sm">
                {savedIds.has(item.id) ? "Favorited" : "Favorite"}
              </Text>
            </Pressable>
            <Pressable
              accessibilityLabel={`Share ${item.title}`}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy }}
              className="min-h-11 flex-row items-center gap-1 rounded-full px-2 active:bg-[#F59E0B]/10"
              disabled={busy}
              onPress={() =>
                run(async () => {
                  const response = await Share.share({
                    title: item.title,
                    message: `${item.title}\nhttps://link.newsspend.com/for-you/opportunity/${item.id}`,
                  });
                  if (response.action === Share.sharedAction) {
                    await signal(item, "share");
                  }
                })
              }
              testID={`share-opportunity-${item.id}`}
            >
              <Icon className="text-s-500" name={ShareNetworkIcon} size={22} />
              <Text className="font-semibold text-sm">Share</Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  }

  const items = [...(feed.data?.items ?? []), ...extraItems].slice(
    0,
    MAX_FOR_YOU_RESULTS
  );
  const firstVisit =
    !guest && profile.isSuccess && profile.data.interests.length === 0;
  const loading = catalog.isPending || (!guest && profile.isPending);
  const failed =
    catalog.error ??
    profile.error ??
    (page === "feed" ? feed.error : page === "detail" ? detail.error : null);
  const content = detail.data;
  return (
    <Screen statusBarStyle="dark">
      <View className="flex-row items-center justify-between gap-2 border-separator border-b bg-background px-4 py-2 pt-safe-offset-1">
        <Pressable
          accessibilityLabel={
            page === "feed" ? "Refresh For You" : "Back to For You"
          }
          accessibilityRole="button"
          hitSlop={12}
          onPress={() => {
            if (page === "feed") {
              queryClient.invalidateQueries({ queryKey: key });
            } else {
              setPage("feed");
              setDraft(null);
            }
          }}
        >
          <View className="flex-row items-center gap-2">
            {page === "feed" ? null : (
              <Icon
                className="text-foreground"
                name={ArrowLeftIcon}
                size={24}
              />
            )}
            <Image
              accessibilityLabel="NewsSpend"
              contentFit="contain"
              source={require("#/images/welcome-logo.png")}
              style={{ width: 44, height: 44 }}
            />
            <View>
              <Text className="font-bold text-foreground text-lg">For You</Text>
              <Text variant="caption">
                Discover up to 20 opportunities, each from a different source.
                Updated every 6 hours.
              </Text>
            </View>
          </View>
        </Pressable>
        <Pressable
          accessibilityLabel="For You preferences"
          accessibilityRole="button"
          onPress={() => {
            if (requireAccount()) {
              setPage("preferences");
            }
          }}
        >
          <Text className="font-semibold text-s-500">Preferences</Text>
        </Pressable>
      </View>
      <ScrollView
        contentContainerStyle={{
          padding: 16,
          paddingBottom: tabHeight + 100,
          gap: 16,
        }}
        keyboardShouldPersistTaps="handled"
      >
        {busy || loading ? (
          <ActivityIndicator accessibilityLabel="Loading For You" />
        ) : null}
        {notice ? (
          <Pressable accessibilityRole="button" onPress={() => setNotice("")}>
            <Text
              accessibilityLiveRegion="polite"
              className="rounded-xl bg-surface p-3"
            >
              {notice}
            </Text>
          </Pressable>
        ) : null}
        {failed ? (
          <View className="gap-3">
            <Text>
              We couldn't load For You. Check your connection and try again.
            </Text>
            <Action
              label="Retry"
              onPress={() => queryClient.invalidateQueries({ queryKey: key })}
            />
          </View>
        ) : null}
        {LABELS[page] ? (
          <Text className="font-bold text-2xl">{LABELS[page]}</Text>
        ) : null}

        {(page === "intro" || (page === "feed" && firstVisit)) &&
        currentProfile ? (
          <View className="gap-4">
            <View className={DARK_PANEL}>
              <Text className="font-bold text-2xl text-foreground">
                What are you interested in?
              </Text>
              <Text className="text-muted">
                Choose what matters to you and we'll personalize your For You
                feed.
              </Text>
              <Text className="text-muted">
                Discover opportunities and information from linked sources.
                Check important details before applying.
              </Text>
              <Action label="Choose Interests" onPress={editInterests} />
            </View>
            <HowItWorks />
          </View>
        ) : null}

        {page === "interests" && currentProfile ? (
          <>
            <Text>
              Choose what matters to you. You can change these at any time.
            </Text>
            <View className={`${DARK_PANEL} flex-row flex-wrap`}>
              {catalog.data?.map((interest) => {
                const selected = currentProfile.interests.includes(
                  interest.key
                );
                return (
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    className={selected ? CHIP_ON : DARK_CHIP}
                    key={interest.key}
                    onPress={() => {
                      const interests = selected
                        ? currentProfile.interests.filter(
                            (i) => i !== interest.key
                          )
                        : [...currentProfile.interests, interest.key];
                      setDraft({
                        ...currentProfile,
                        interests,
                        preferences: Object.fromEntries(
                          Object.entries(currentProfile.preferences).filter(
                            ([k]) => interests.includes(k)
                          )
                        ),
                      });
                    }}
                  >
                    <Text className={selected ? CHIP_ON_TEXT : DARK_CHIP_TEXT}>
                      {selected ? "✓ " : ""}
                      {interest.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Toggle
              label="Allow NewsSpend to learn from my activity"
              onChange={(consent) =>
                setDraft({ ...currentProfile, consent, personalized: consent })
              }
              value={currentProfile.consent}
            />
            <Text className="text-muted text-sm">
              Optional. Without consent, you can still browse latest and
              trending content. No behavioural personalization is recorded.
            </Text>
            <Action
              disabled={busy || currentProfile.interests.length === 0}
              label="Continue"
              onPress={() => {
                // Interests such as comedy offer no refinements. When none of
                // the chosen interests has any, save straight away as if
                // "Skip Refinement" was pressed instead of showing an empty page.
                const refinable = catalog.data?.some(
                  (i) =>
                    currentProfile.interests.includes(i.key) &&
                    i.preferences.length > 0
                );
                if (refinable) {
                  setPage("refine");
                } else {
                  persistDraft(true);
                }
              }}
            />
          </>
        ) : null}

        {page === "refine" && currentProfile ? (
          <>
            <Text>
              Optional preferences help us find more relevant content.
            </Text>
            {catalog.data
              ?.filter(
                (i) =>
                  currentProfile.interests.includes(i.key) &&
                  i.preferences.length
              )
              .map((interest) => (
                <View className={DARK_PANEL} key={interest.key}>
                  <Text className="font-bold text-s-500 text-lg">
                    {interest.label}
                  </Text>
                  <Text className="text-foreground">
                    {interest.key === "immigration"
                      ? "Which destinations interest you?"
                      : interest.key === "jobs"
                        ? "Choose up to 3 areas"
                        : "What interests you most?"}
                  </Text>
                  <View className="flex-row flex-wrap gap-2">
                    {interest.preferences.map((preference) => {
                      const values =
                        currentProfile.preferences[interest.key] ?? [];
                      const selected = values.includes(preference);
                      return (
                        <Pressable
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: selected }}
                          className={selected ? CHIP_ON : DARK_CHIP}
                          key={preference}
                          onPress={() => {
                            if (
                              !selected &&
                              interest.key === "jobs" &&
                              values.length >= 3
                            ) {
                              setNotice("Choose up to 3 job areas.");
                              return;
                            }
                            setDraft({
                              ...currentProfile,
                              preferences: {
                                ...currentProfile.preferences,
                                [interest.key]: selected
                                  ? values.filter((p) => p !== preference)
                                  : [...values, preference],
                              },
                            });
                          }}
                        >
                          <Text
                            className={selected ? CHIP_ON_TEXT : DARK_CHIP_TEXT}
                          >
                            {preference}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ))}
            <Action
              disabled={busy}
              label="Continue"
              onPress={() => persistDraft()}
            />
            <Action
              disabled={busy}
              label="Skip Refinement"
              onPress={() => persistDraft(true)}
            />
          </>
        ) : null}

        {page === "feed" ? (
          <>
            <Text className="text-muted">
              {feed.data?.personalized
                ? "Picked for you based on your interests"
                : "Latest and trending opportunities"}
            </Text>
            {guest ? (
              <View className="gap-3 rounded-xl bg-surface p-4">
                <Text className="font-bold text-xl">Make For You yours</Text>
                <Text>
                  Create an account and choose your interests to get
                  personalized opportunities.
                </Text>
                <Action
                  label="Create Account"
                  onPress={() => navigation.navigate("SignUp")}
                />
              </View>
            ) : null}
            {guest ? <HowItWorks /> : null}
            {/* Places to go, not things to do: quiet tiles in one scrolling row,
            so the feed below stays the loudest thing on the screen. The last
            tile peeks past the edge to say the row scrolls. */}
            <ScrollView
              className="-mx-4"
              contentContainerClassName="gap-2 px-4"
              horizontal
              showsHorizontalScrollIndicator={false}
            >
              <Shortcut
                icon={BookmarkSimpleIcon}
                label="Saved Opportunities"
                onPress={() => {
                  if (requireAccount()) {
                    setPage("saved");
                  }
                }}
              />
              <Shortcut
                icon={TargetIcon}
                label="Opportunity DNA"
                onPress={() => {
                  if (requireAccount()) {
                    setPage("dna");
                  }
                }}
              />
              <Shortcut
                icon={ChartLineIcon}
                label="Your Insights"
                onPress={() => {
                  if (requireAccount()) {
                    setPage("insights");
                  }
                }}
              />
              <Shortcut
                icon={SealQuestionIcon}
                label="Opportunity Guidance"
                onPress={() => {
                  if (requireAccount()) {
                    setGuidanceResult(null);
                    setPage("guidance");
                  }
                }}
              />
              {guest ? null : (
                <Shortcut
                  icon={PencilSimpleLineIcon}
                  label="Edit Interests"
                  onPress={editInterests}
                />
              )}
            </ScrollView>
            {/* The same pill as the home search chips (SearchScreen). */}
            <ScrollView
              className="-mx-4"
              contentContainerClassName="items-center gap-2 px-4"
              horizontal
              showsHorizontalScrollIndicator={false}
            >
              {[
                { key: "", label: "All" },
                ...(catalog.data ?? []).filter(
                  (i) => guest || profile.data?.interests.includes(i.key)
                ),
              ].map((interest) => {
                const active = category === interest.key;
                return (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    className={
                      active
                        ? "rounded-full border border-[#F59E0B] bg-[#F59E0B] px-4 py-1.5"
                        : "rounded-full border border-separator bg-surface px-4 py-1.5"
                    }
                    hitSlop={{ top: 6, bottom: 6 }}
                    key={interest.key}
                    onPress={() => {
                      setCategory(interest.key);
                      setExtraItems([]);
                      setNextOffset(undefined);
                    }}
                  >
                    <Text
                      className={
                        active
                          ? "font-semibold text-[#111827] text-sm"
                          : "font-semibold text-muted text-sm"
                      }
                    >
                      {interest.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            <View className="flex-row items-center gap-2">
              <TextInput
                accessibilityLabel="Search opportunities"
                className="min-h-12 flex-1 rounded-xl border border-separator bg-surface px-3 text-foreground"
                onChangeText={setSearchText}
                onSubmitEditing={() => {
                  setSearch(searchText.trim());
                  setExtraItems([]);
                  setNextOffset(undefined);
                }}
                placeholder="Search opportunities"
                placeholderTextColor="#808890"
                returnKeyType="search"
                value={searchText}
              />
              <Action
                label="Search"
                onPress={() => {
                  setSearch(searchText.trim());
                  setExtraItems([]);
                  setNextOffset(undefined);
                }}
              />
            </View>
            {feed.isPending ? <ActivityIndicator /> : null}
            {feed.isPending || items.length ? null : (
              <View className="gap-3 rounded-xl bg-surface p-4">
                <Text className="font-bold text-lg">
                  We're finding more for you
                </Text>
                <Text>
                  {search || category
                    ? "Try another interest or clear your search."
                    : "New opportunities will appear here as they are discovered and published."}
                </Text>
                {search || category ? (
                  <Action
                    label="Explore All"
                    onPress={() => {
                      setCategory("");
                      setSearch("");
                      setSearchText("");
                    }}
                  />
                ) : null}
              </View>
            )}
            {[
              {
                title: "Recommended for You",
                filter: (i: Item) =>
                  !(
                    i.discovery ||
                    isClosingSoon(i) ||
                    isNew(i) ||
                    isTrending(i)
                  ),
              },
              {
                title: "New Opportunities",
                filter: (i: Item) =>
                  !(i.discovery || isClosingSoon(i)) && isNew(i),
              },
              {
                title: "Trending",
                filter: (i: Item) =>
                  !(i.discovery || isClosingSoon(i) || isNew(i)) &&
                  isTrending(i),
              },
              {
                title: "Closing Soon",
                filter: (i: Item) => !i.discovery && isClosingSoon(i),
              },
              {
                title: "Explore Something New",
                filter: (i: Item) => i.discovery,
              },
            ].map((section) => {
              const rows = items.filter(section.filter);
              return rows.length ? (
                <View className="gap-4" key={section.title}>
                  <Text className="font-bold text-s-500 text-base uppercase">
                    ✨ {section.title}
                  </Text>
                  {rows.map(card)}
                </View>
              ) : null;
            })}
            {items.length < MAX_FOR_YOU_RESULTS &&
            nextPageOffset !== null &&
            nextPageOffset !== undefined ? (
              <Action
                disabled={busy}
                label="Load More"
                onPress={() => {
                  const requestedOffset = nextPageOffset;
                  setBusy(true);
                  queryClient
                    .fetchQuery({
                      queryKey: [
                        ...key,
                        "feed-page-v4",
                        category,
                        search,
                        requestedOffset,
                      ],
                      queryFn: () =>
                        client.forYou.feed({
                          category: category || undefined,
                          query: search,
                          offset: requestedOffset,
                          limit: FOR_YOU_PAGE_SIZE,
                        }),
                    })
                    .then((result) => {
                      setExtraItems((previous) => [
                        ...previous,
                        ...result.items.filter(
                          (i) => !items.some((old) => old.id === i.id)
                        ),
                      ]);
                      setNextOffset(result.nextOffset);
                    })
                    .catch(() =>
                      setNotice("Couldn't load more. Please try again.")
                    )
                    .finally(() => setBusy(false));
                }}
              />
            ) : null}
          </>
        ) : null}

        {page === "insights" ? (
          insights.isPending ? (
            <ActivityIndicator accessibilityLabel="Loading your insights" />
          ) : insights.isError ? (
            <View className="gap-3 rounded-2xl bg-surface p-4">
              <Text>We couldn't load your insights right now.</Text>
              <Action label="Retry" onPress={() => insights.refetch()} />
            </View>
          ) : insights.data ? (
            <>
              <View className="gap-2 rounded-2xl bg-surface p-4">
                <Text className="font-bold text-lg">Your interests</Text>
                <Text className="text-muted">
                  {insights.data.personalizationEnabled
                    ? `${insights.data.activityCount} activity signals are available to personalize your recommendations.`
                    : "Personalization is off. Your selected interests remain in your control."}
                </Text>
                {insights.data.strongest.length ? (
                  insights.data.strongest.map((interest) => (
                    <Text key={interest.key}>
                      {interest.label}
                      {interest.selected ? " · Selected by you" : ""}
                    </Text>
                  ))
                ) : (
                  <Text>
                    Choose interests to help shape your recommendations.
                  </Text>
                )}
              </View>
              <View className="gap-3 rounded-2xl bg-surface p-4">
                <Text className="font-bold text-lg">Emerging interests</Text>
                <Text className="text-muted">
                  These are observations, not preference changes. Review and
                  choose explicitly in your interest settings.
                </Text>
                {insights.data.emerging.length ? (
                  insights.data.emerging.map((interest) => (
                    <View className="gap-2" key={interest.key}>
                      <Text className="font-bold">{interest.label}</Text>
                      <Text className="text-muted">{interest.reason}</Text>
                      <Action
                        label={`Review ${interest.label} in interests`}
                        onPress={editInterests}
                      />
                    </View>
                  ))
                ) : (
                  <Text>No emerging interests to review yet.</Text>
                )}
              </View>
              <View className="gap-3">
                <Text className="font-bold text-lg">Trending now</Text>
                {insights.data.trending.length ? (
                  insights.data.trending.map((item) => (
                    <Pressable
                      accessibilityRole="button"
                      className="gap-1 rounded-xl border border-separator bg-surface p-4"
                      key={item.id}
                      onPress={() => openOpportunity(item.id)}
                    >
                      <Text className="font-bold">{item.title}</Text>
                      <Text className="text-muted">
                        {label(item.category)} · {item.provider}
                      </Text>
                    </Pressable>
                  ))
                ) : (
                  <Text>No current trending opportunities.</Text>
                )}
              </View>
            </>
          ) : null
        ) : null}

        {page === "guidance" ? (
          <>
            <View className="gap-2 rounded-2xl bg-surface p-4">
              <Text className="font-bold text-lg">
                What are you working toward?
              </Text>
              <Text className="text-muted">
                Describe a goal to find relevant published opportunities.
              </Text>
              <TextInput
                accessibilityLabel="Describe your opportunity goal"
                className="min-h-24 rounded-xl border border-separator bg-background px-3 py-3 text-foreground"
                multiline
                onChangeText={setGoals}
                placeholder="For example, finding a technology internship in Lagos"
                placeholderTextColor="#808890"
                textAlignVertical="top"
                value={goals}
              />
              <Text className="text-muted text-sm">
                Source-grounded discovery guidance, not generative AI, an
                eligibility assessment, or application advice.
              </Text>
              <Action
                disabled={guidanceMutation.isPending || !goals.trim()}
                label={
                  guidanceMutation.isPending
                    ? "Finding opportunities…"
                    : "Find Opportunities"
                }
                onPress={() => {
                  setGuidanceResult(null);
                  guidanceMutation.mutate(
                    { goals: goals.trim() },
                    {
                      onSuccess: setGuidanceResult,
                      onError: () =>
                        setNotice(
                          "We couldn't find guidance right now. Please try again."
                        ),
                    }
                  );
                }}
              />
            </View>
            {guidanceResult ? (
              <View className="gap-3">
                <View className="gap-2 rounded-2xl bg-surface p-4">
                  <Text className="font-bold text-lg">Guidance</Text>
                  <Text>{guidanceResult.answer}</Text>
                  <Text className="text-muted text-sm">
                    {guidanceResult.disclaimer}
                  </Text>
                </View>
                {guidanceResult.suggestions.map((item) => (
                  <Pressable
                    accessibilityRole="button"
                    className="gap-2 rounded-xl border border-separator bg-surface p-4"
                    key={item.id}
                    onPress={() => openOpportunity(item.id)}
                  >
                    <Text className="font-bold">{item.title}</Text>
                    <Text className="text-muted">{item.provider}</Text>
                    <Text numberOfLines={2}>{item.summary}</Text>
                    <Text className="font-bold text-s-500">
                      View opportunity
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </>
        ) : null}

        {page === "saved" || page === "tracking" ? (
          <>
            <Action
              label={
                page === "saved"
                  ? "Application Dashboard"
                  : "Saved Opportunities"
              }
              onPress={() => setPage(page === "saved" ? "tracking" : "saved")}
            />
            {saves.isPending ? <ActivityIndicator /> : null}
            {saves.isError ? (
              <Text>Couldn't load saved opportunities. Please retry.</Text>
            ) : null}
            {saves.isPending || saves.data?.length ? null : (
              <Text>
                No saved opportunities yet. Save something useful from For You.
              </Text>
            )}
            {(page === "tracking" ? STATUSES : [null]).map((status) => (
              <View className="gap-3" key={status ?? "saved"}>
                {status ? (
                  <Text className="font-bold text-lg">{status}</Text>
                ) : null}
                {saves.data
                  ?.filter((item) => !status || item.trackingStatus === status)
                  .map((item) => (
                    <View className="gap-2" key={item.id}>
                      {card({
                        ...item,
                        reason: "You saved this opportunity",
                        discovery: false,
                      })}
                      {item.reminderAt ? (
                        <Text>
                          Reminder: {new Date(item.reminderAt).toLocaleString()}
                        </Text>
                      ) : null}
                      <View className="flex-row flex-wrap gap-2">
                        <Action
                          label="Update Status"
                          onPress={() =>
                            setMenu({
                              item: {
                                ...item,
                                reason: "Saved",
                                discovery: false,
                              },
                              kind: "tracking",
                            })
                          }
                        />
                        {item.deadline &&
                        Date.parse(item.deadline) > Date.now() ? (
                          <Action
                            label="Remind Me"
                            onPress={() =>
                              setMenu({
                                item: {
                                  ...item,
                                  reason: "Saved",
                                  discovery: false,
                                },
                                kind: "reminder",
                              })
                            }
                          />
                        ) : null}
                      </View>
                    </View>
                  ))}
              </View>
            ))}
          </>
        ) : null}

        {page === "dna" ? (
          <>
            <Text>
              This helps NewsSpend understand what opportunities matter to you.
            </Text>
            <View className={DARK_PANEL}>
              <Text className="font-bold text-muted text-xs uppercase">
                Learned interactions
              </Text>
              <Text className="font-bold text-2xl text-s-500">
                {insights.data?.activityCount ?? 0} Signals
              </Text>
            </View>
            <View className={DARK_PANEL}>
              <Text className="font-bold text-foreground text-lg">
                Your Interests
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {profile.data?.interests.length ? (
                  profile.data.interests.map((key) => (
                    <Text
                      className="rounded-lg border border-s-200 bg-s-75 px-3 py-1 font-semibold text-s-500 text-sm"
                      key={key}
                    >
                      {label(key)}
                    </Text>
                  ))
                ) : (
                  <Text className="text-foreground">
                    Choose interests to get started.
                  </Text>
                )}
              </View>
            </View>
            <View className={DARK_PANEL}>
              <Text className="font-bold text-foreground text-lg">
                What NewsSpend is Learning
              </Text>
              <Text className="text-muted text-sm">
                As you read, save and share, your feed adapts. Your selected
                interests stay under your control.
              </Text>
              {Object.entries(profile.data?.learned ?? {})
                .filter(([, value]) => value > 0)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 8)
                .map(([name, value]) => (
                  <View className="gap-1" key={name}>
                    <Text className="font-semibold text-foreground">
                      {label(name)}
                    </Text>
                    <View className="h-2 rounded-full bg-s-100">
                      <View
                        className="h-2 rounded-full bg-[#F59E0B]"
                        // Learned scores are capped at 30.
                        style={{
                          width: `${Math.min(100, (value / 30) * 100)}%`,
                        }}
                      />
                    </View>
                  </View>
                ))}
            </View>
            <Action label="Edit Interests" onPress={editInterests} />
            <Action
              label="Manage Personalization"
              onPress={() => setPage("preferences")}
            />
          </>
        ) : null}

        {page === "preferences" && !guest && profile.data ? (
          <>
            <Action label="Edit Interests" onPress={editInterests} />
            <Action
              label="Manage Opportunity DNA"
              onPress={() => setPage("dna")}
            />
            <Action
              label="Notification Preferences"
              onPress={() => setPage("notifications")}
            />
            <Action
              label="Saved Opportunities"
              onPress={() => setPage("saved")}
            />
            <Toggle
              label="Personalized Recommendations"
              onChange={(value) => updateToggle("personalized", value)}
              value={profile.data.personalized}
            />
            <Toggle
              label="Consent to learn from my activity"
              onChange={(value) => updateToggle("consent", value)}
              value={profile.data.consent}
            />
            <Text className="text-muted text-sm">
              Turning personalization off stops behavioural recommendations and
              clears the activity used to infer your interests. Your selected
              interests and saved content remain.
            </Text>
          </>
        ) : null}
        {page === "notifications" && profile.data ? (
          <>
            <Toggle
              label="New relevant opportunities"
              onChange={(value) => updateNotification("opportunities", value)}
              value={profile.data.notifications.opportunities}
            />
            <Toggle
              label="Opportunity reminders"
              onChange={(value) => updateNotification("deadlines", value)}
              value={profile.data.notifications.deadlines}
            />
            <Toggle
              label="Discovery suggestions"
              onChange={(value) => updateNotification("discovery", value)}
              value={profile.data.notifications.discovery}
            />
            <Toggle
              label="Pause all For You notifications"
              onChange={(value) => updateNotification("paused", value)}
              value={profile.data.notifications.paused}
            />
          </>
        ) : null}

        {page === "detail" && content ? (
          <>
            <Text className="text-muted">
              {label(content.category)} · {content.kind}
            </Text>
            <Text className="font-bold text-2xl">{content.title}</Text>
            <Text>
              {content.provider}
              {content.location ? ` · ${content.location}` : ""}
            </Text>
            <Text className="text-sm">
              Published {new Date(content.publishedAt).toLocaleDateString()}
            </Text>
            {content.deadline ? (
              <Text>
                {Date.parse(content.deadline) <= Date.now()
                  ? "Closed · Deadline Passed"
                  : deadlineText(content.deadline)}
              </Text>
            ) : null}
            <Text className="font-bold text-lg">Overview</Text>
            <Text>{content.summary}</Text>
            {Object.entries(content.details).map(([name, value]) => (
              <View key={name}>
                <Text className="font-bold">{name}</Text>
                <Text>{value}</Text>
              </View>
            ))}
            <Text>
              {content.trust === "official"
                ? "Official Source"
                : content.trust === "verified"
                  ? "Verified Source"
                  : "Source"}{" "}
              · {new URL(content.canonicalUrl).hostname}
            </Text>
            {content.trust === "unverified" ? (
              <Text className="rounded-lg bg-[#FEF3C7] p-3 text-[#92400E]">
                This source has not been verified by staff. Confirm the
                deadline, eligibility and application details on the linked
                page.
              </Text>
            ) : null}
            <Action
              label="Visit Official Source"
              onPress={() =>
                setMenu({
                  item: { ...content, reason: "", discovery: false },
                  kind: "source",
                })
              }
            />
            <Action
              disabled={busy}
              label={savedIds.has(content.id) ? "Saved · Remove" : "Save"}
              onPress={() => toggleSave(content)}
            />
            {savedIds.has(content.id) &&
            content.kind === "opportunity" &&
            (!content.deadline || Date.parse(content.deadline) > Date.now()) ? (
              <Action
                label="Remind Me"
                onPress={() =>
                  setMenu({
                    item: { ...content, reason: "", discovery: false },
                    kind: "reminder",
                  })
                }
              />
            ) : null}
            <Action
              disabled={busy || guest}
              label="Mark as Read"
              onPress={() =>
                run(() => signal(content, "read"), "Reading preference updated")
              }
            />
            {guest ? null : (
              <View className="gap-3 rounded-2xl bg-surface p-4">
                <Text className="font-bold text-lg">
                  Ask about this opportunity
                </Text>
                <Text className="text-muted text-sm">
                  Source-based answers only. This helper does not assess
                  eligibility.
                </Text>
                <TextInput
                  accessibilityLabel="Your opportunity question"
                  className="min-h-12 rounded-xl border border-separator px-3 text-foreground"
                  onChangeText={setQuestion}
                  placeholder="What is the deadline?"
                  placeholderTextColor="#808890"
                  value={question}
                />
                <Action
                  disabled={busy || !question.trim()}
                  label="Ask"
                  onPress={() =>
                    run(async () => {
                      const response = await client.forYou.assistant({
                        id: content.id,
                        question,
                      });
                      setAnswer(`${response.answer}\n\n${response.disclaimer}`);
                    })
                  }
                />
                {answer ? (
                  <Text accessibilityLiveRegion="polite">{answer}</Text>
                ) : null}
              </View>
            )}
          </>
        ) : null}
      </ScrollView>

      {/* The app's bottom sheet (as in CommentsMenuSheet): tapping the dimmed
      area, swiping down or pressing back all close it, which the hand-rolled
      Modal it replaces did not allow. Options are quiet rows, not a stack of
      filled buttons; only "Continue to Source" is a real confirmation, so it
      alone stays a button. `shownMenu` keeps the content on screen while the
      sheet animates closed. */}
      <BottomSheet
        isOpen={Boolean(menu)}
        onOpenChange={(open) => {
          if (!open) {
            setMenu(null);
          }
        }}
      >
        <BottomSheet.Portal disableFullWindowOverlay={__DEV__}>
          <BottomSheet.Overlay />
          <BottomSheet.Content
            enableDynamicSizing
            style={{ paddingBottom: insets.bottom + 8 }}
          >
            {shownMenu ? (
              <View className="gap-1 px-3 pt-1">
                <View className="gap-0.5 px-3 pb-2">
                  <Text
                    accessibilityRole="header"
                    className="font-bold text-lg"
                  >
                    {shownMenu.kind === "report"
                      ? "Report Content"
                      : shownMenu.kind === "reminder"
                        ? "Opportunity Reminder"
                        : shownMenu.kind === "source"
                          ? "You're leaving NewsSpend"
                          : shownMenu.kind === "tracking"
                            ? "Application Status"
                            : "Recommendation Options"}
                  </Text>
                  {shownMenu.kind === "source" ? null : (
                    <Text className="text-muted text-sm" numberOfLines={1}>
                      {shownMenu.item.title}
                    </Text>
                  )}
                </View>
                {shownMenu.kind === "feedback" ? (
                  <>
                    {(
                      [
                        {
                          label: "Show me more like this",
                          action: "more",
                          icon: ThumbsUpIcon,
                        },
                        {
                          label: "Show me less like this",
                          action: "less",
                          icon: ThumbsDownIcon,
                        },
                        {
                          label: "Not interested",
                          action: "dismiss",
                          icon: EyeSlashIcon,
                        },
                      ] as const
                    ).map(({ label: title, action, icon }) => (
                      <MenuRow
                        disabled={busy}
                        icon={icon}
                        key={action}
                        label={title}
                        onPress={() => {
                          if (requireAccount()) {
                            const item = shownMenu.item;
                            setMenu(null);
                            run(
                              () => signal(item, action),
                              profile.data?.personalized
                                ? "Your feedback will improve recommendations."
                                : "Enable personalization to use recommendation feedback."
                            );
                          }
                        }}
                      />
                    ))}
                    <View className="mx-3 my-1 h-px bg-separator" />
                    <MenuRow
                      destructive
                      icon={FlagIcon}
                      label="Report"
                      onPress={() => {
                        if (requireAccount()) {
                          setMenu({ ...shownMenu, kind: "report" });
                        }
                      }}
                    />
                  </>
                ) : null}
                {shownMenu.kind === "report"
                  ? REPORT_REASONS.map((reason) => (
                      <MenuRow
                        disabled={busy}
                        key={reason}
                        label={reason}
                        onPress={() => {
                          const item = shownMenu.item;
                          setMenu(null);
                          run(
                            () =>
                              client.forYou.report({
                                id: item.id,
                                reason,
                                details: "",
                              }),
                            "Thanks. We'll review this."
                          );
                        }}
                      />
                    ))
                  : null}
                {shownMenu.kind === "reminder" ? (
                  <>
                    <Text className="px-3 pb-2 text-muted text-sm">
                      {reminderHasFutureDeadline
                        ? "Choose when to be reminded before the deadline."
                        : "No deadline is listed. Choose when to revisit this opportunity."}{" "}
                      Turn on Opportunity reminders in Preferences to receive
                      the alert.
                    </Text>
                    {([1, 3, 7, null] as const).map((days) => (
                      <MenuRow
                        destructive={days === null}
                        disabled={busy}
                        icon={days === null ? MinusCircleIcon : BellIcon}
                        key={days ?? "cancel"}
                        label={
                          days === null
                            ? "Remove Reminder"
                            : reminderHasFutureDeadline
                              ? `${days} day${days === 1 ? "" : "s"} before`
                              : `In ${days} day${days === 1 ? "" : "s"}`
                        }
                        onPress={() => {
                          const item = shownMenu.item;
                          setMenu(null);
                          const reminderInput =
                            days === null
                              ? { reminderDays: null }
                              : reminderHasFutureDeadline
                                ? { reminderDays: days }
                                : { reminderInDays: days };
                          const notifications = profile.data?.notifications;
                          const message = notifications?.paused
                            ? "Reminder saved. Notifications are paused in Preferences."
                            : notifications?.deadlines
                              ? "Reminder saved."
                              : "Reminder saved. Turn on Opportunity reminders in Preferences to receive it.";
                          run(
                            () =>
                              client.forYou.updateSaved({
                                id: item.id,
                                ...reminderInput,
                              }),
                            days === null ? "Reminder removed." : message
                          );
                        }}
                      />
                    ))}
                  </>
                ) : null}
                {shownMenu.kind === "tracking"
                  ? STATUSES.map((status) => (
                      <MenuRow
                        disabled={busy}
                        key={status}
                        label={status}
                        onPress={() => {
                          const item = shownMenu.item;
                          setMenu(null);
                          run(
                            () =>
                              client.forYou.updateSaved({
                                id: item.id,
                                status,
                              }),
                            "Application status updated"
                          );
                        }}
                      />
                    ))
                  : null}
                {shownMenu.kind === "source" ? (
                  <View className="gap-3 px-3 pt-1">
                    <Text className="font-semibold">
                      {new URL(shownMenu.item.canonicalUrl).hostname}
                    </Text>
                    <Text className="text-muted">
                      Applications and official information are handled by the
                      provider, not NewsSpend.
                    </Text>
                    <Button
                      accessibilityLabel="Continue to Source"
                      onPress={() => {
                        const url = shownMenu.item.canonicalUrl;
                        setMenu(null);
                        run(() => Linking.openURL(url));
                      }}
                    >
                      <Button.Label>Continue to Source</Button.Label>
                    </Button>
                  </View>
                ) : null}
              </View>
            ) : null}
          </BottomSheet.Content>
        </BottomSheet.Portal>
      </BottomSheet>
    </Screen>
  );
}

/**
 * Resolves links against the whole navigator, built as the app builds it.
 *
 * React Navigation rejects every link when two screens claim one path, and
 * swallows the error, so the app just stays where it is. The other link tests
 * build one stack at a time and cannot see a clash between two of them.
 */
type LinkState = {
  routes: { name: string; params?: object; state?: LinkState }[];
};

const mockScreen = () => ({ __esModule: true, default: () => null });

jest.mock("expo-linking", () => ({
  createURL: (path: string) => `news-spend://${path}`,
}));
jest.mock("expo-notifications", () => ({}));
jest.mock("@swmansion/react-native-detour", () => ({
  DETOUR_LINKING_PREFIX: "detour://",
  Detour: {},
}));
jest.mock("#/lib/orpc", () => ({ orpc: {} }));
jest.mock("#/lib/icons", () => ({}));
jest.mock("#/lib/trackNotificationOpen", () => ({}));
jest.mock("#/lib/trackLegacyLink", () => ({}));
jest.mock("#/utils/storage", () => ({ load: () => null, save: () => true }));
jest.mock("#/state/auth", () => ({
  authState: { session: null, status: "signIn" },
  isAnonymous: () => true,
}));
jest.mock("#/state/onboarding", () => ({ useNeedsOnboarding: () => false }));
jest.mock("#/state/inbox-seen", () => ({}));
jest.mock("#/navigation/navigationUtils", () => ({ navigationRef: {} }));
jest.mock("#/components/ErrorBoundaries/NavigatorErrorBoundary", () => ({}));
jest.mock("#/components/heroui/icon", () => ({}));
jest.mock("#/components/heroui/text", () => ({}));
jest.mock("../native-header", () => ({
  nativeHeaderOptions: { headerShown: true, native: true },
  tabRootHeaderOptions: () => ({ headerShown: true, native: true }),
}));
jest.mock("#/screens/NotFound", () => mockScreen());
jest.mock("#/screens/tabs/home/NewsHome", () => mockScreen());
jest.mock("#/screens/tabs/home/notifications/NotificationsInbox", () => ({
  ...mockScreen(),
  NotificationsInbox: () => null,
}));
jest.mock("#/screens/tabs/home/search/SearchScreen", () => ({
  ...mockScreen(),
  SearchScreen: () => null,
}));
jest.mock("#/screens/tabs/discover/DiscoverHome", () => mockScreen());
jest.mock("#/screens/tabs/discover/Events/EventDetail", () => ({
  EventDetailScreen: () => null,
}));
jest.mock("#/screens/tabs/discover/Events/GetTickets", () => ({
  GetTicketsScreen: () => null,
}));
jest.mock("#/screens/tabs/discover/Events/MyTickets", () => ({
  MyTicketsScreen: () => null,
}));
jest.mock("#/screens/tabs/discover/Events/Order", () => ({
  OrderScreen: () => null,
}));
jest.mock("#/features/tabs/shop/screens/ShopHome", () => mockScreen());
jest.mock("#/features/tabs/settings/screens/SettingsHome", () => mockScreen());
jest.mock("#/features/for-you/ForYouScreen", () => ({
  ...mockScreen(),
  ForYouScreen: () => null,
}));
jest.mock("#/features/for-you/LiveScreen", () => ({
  ...mockScreen(),
  LiveScreen: () => null,
}));
jest.mock("#/features/tabs/more/MoreSheet", () => ({
  MoreSheet: () => null,
  MoreTabPlaceholder: () => null,
}));
jest.mock("#/features/auth/screens/change-password", () => mockScreen());
jest.mock("#/features/auth/screens/forgot-password", () => mockScreen());
jest.mock("#/features/auth/screens/onboarding", () => mockScreen());
jest.mock("#/features/auth/screens/privacy-policy", () => mockScreen());
jest.mock("#/features/auth/screens/reg-success", () => mockScreen());
jest.mock("#/features/auth/screens/sign-in", () => mockScreen());
jest.mock("#/features/auth/screens/sign-up", () => mockScreen());
jest.mock("#/features/auth/screens/term-of-use", () => mockScreen());
jest.mock("#/features/auth/screens/tos", () => mockScreen());
jest.mock("#/features/auth/screens/verification", () => mockScreen());
jest.mock("#/features/auth/screens/welcome", () => mockScreen());

const mockCreateStaticNavigation = jest.fn((_tree: unknown) => () => null);
jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  createStaticNavigation: (tree: unknown) => mockCreateStaticNavigation(tree),
}));

/** The app's link resolver, with the For You flag as given and events on. */
function loadResolver(forYou: boolean) {
  jest.resetModules();
  jest.doMock("#/utils/featureFlags", () => ({
    FOR_YOU_ENABLED: forYou,
    useForYouEnabled: () => forYou,
    useForYouDisabled: () => !forYou,
  }));
  mockCreateStaticNavigation.mockClear();
  require("../index");
  const tree = mockCreateStaticNavigation.mock.calls[0]?.[0];

  const { linking } = require("../linking");
  const { createPathConfigForStaticNavigation } =
    require("@react-navigation/core");
  const { getStateFromHref } =
    require("../../../../../node_modules/@react-navigation/native/src/getStateFromHref");
  require("#/state/feature-flags").featureFlagsState.events = true;

  // The same call `createStaticNavigation` makes, `linking.enabled` being true.
  const { initialRouteName } = linking.config;
  const config = {
    initialRouteName,
    screens: createPathConfigForStaticNavigation(
      tree,
      { initialRouteName },
      false
    ),
  };

  const stateFor = (url: string): LinkState | undefined =>
    getStateFromHref(url, { ...linking, config }, undefined);

  const resolve = (url: string) => {
    const names: string[] = [];
    let state = stateFor(url);
    while (state) {
      const route: LinkState["routes"][number] | undefined =
        state.routes.at(-1);
      names.push(route?.name ?? "");
      state = route?.state;
    }
    return names;
  };

  return { config, resolve, stateFor };
}

describe.each([
  ["off", false, ["Tab", "Shop"], ["Tab", "Me"]],
  ["on", true, ["Shop"], ["Me"]],
])("links with For You %s", (_label, forYou, shop, me) => {
  const { config, resolve, stateFor } = loadResolver(forYou);

  it.each([
    ["news-spend://news", ["Tab", "Home"]],
    ["news-spend://discover", ["Tab", "Discover"]],
    ["news-spend://shop", shop],
    ["news-spend://settings", me],
    ["news-spend://article/some-slug", ["News"]],
    ["https://link.newsspend.com/article/some-slug", ["News"]],
    ["news-spend://detail/some-prize", ["ShopDetails"]],
    // Buying a ticket opens over the tabs, so the tab bar is out of the way.
    ["news-spend://discover/events/evt-1", ["EventDetail"]],
    ["news-spend://events/order/ref-1", ["Order"]],
    ["news-spend://discover/events/order/ref-1", ["Order"]],
    ["news-spend://events/return?purchase=ref-1", ["Order"]],
    ["https://link.newsspend.com/events/return?purchase=ref-1", ["Order"]],
    // My tickets is a list people browse, so it keeps the tab bar.
    ["news-spend://events/my-tickets", ["Tab", "Discover", "MyTickets"]],
  ])("%s opens its screen", (url, screens) => {
    expect(resolve(url)).toEqual(screens);
  });

  it.each([
    ["news-spend://discover/events/evt-1", "EventDetail", { id: "evt-1" }],
    [
      "news-spend://events/return?purchase=ref%2F1%3Fx",
      "Order",
      { reference: "ref/1?x" },
    ],
  ])("%s has Discover underneath, so Back does not land on Home", (url, name, params) => {
    expect(stateFor(url)?.routes).toMatchObject([
      { name: "Tab", state: { routes: [{ name: "Discover" }] } },
      { name, params },
    ]);
  });

  it("only pushes the order when a link arrives in a running app", () => {
    const { getActionFromState } = require("@react-navigation/core");

    // A reset here would throw away whatever the person had open.
    expect(
      getActionFromState(stateFor("news-spend://events/order/ref-1"), config)
    ).toMatchObject({
      type: "NAVIGATE",
      payload: { name: "Order", params: { reference: "ref-1" } },
    });
  });
});

describe("screens with the phone's own header", () => {
  it.each([
    ["Comment", "Comments"],
    ["CommentReply", "Replies"],
    ["Profile", "Profile"],
    ["Notification", "Notification Manager"],
    ["PlayLottery", "Giveaway"],
    ["BoostLuck", "Boost Your Luck"],
    ["ShopDetails", ""],
    ["IdentityVerification", "Verify Identity"],
    ["LuckyAppWall", "Featured Offers"],
    ["MyGiveaways", "My Giveaways"],
    ["EntryDetails", "Entry"],
    ["ClaimPrize", "Claim Prize"],
    ["PrizeDetails", "Prize"],
    ["LotteryRules", "Giveaway Official Rules"],
    ["Game", "Games"],
    ["EventDetail", "Event"],
    ["GetTickets", "Get tickets"],
    ["Order", "Order"],
  ])("%s uses it", (name, title) => {
    const screens = {
      ...require("../shared-screens").sharedScreens,
      ...require("../event-screens").eventScreens,
    };
    const { options } = screens[name];

    expect(
      typeof options === "function" ? options({ route: { name } }) : options
    ).toMatchObject({ headerShown: true, native: true, title });
  });

  it.each([
    "InAppBrowser",
    "SurveyWebView",
  ])("%s uses it, except for a full-screen game", (name) => {
    const { options } = require("../shared-screens").sharedScreens[name];

    expect(options({ route: { params: {} } }).headerShown).toBe(true);
    expect(options({ route: {} }).headerShown).toBe(true);
    expect(options({ route: { params: { hideHeader: true } } })).toMatchObject({
      headerShown: false,
      gestureEnabled: false,
    });
  });

  it.each([
    "TermsOfUse",
    "PrivacyPolicy",
  ])("%s has it in the app, but not while signing up", (name) => {
    mockCreateStaticNavigation.mockClear();
    jest.resetModules();
    require("../index");
    const tree = mockCreateStaticNavigation.mock.calls[0]?.[0] as {
      config: {
        groups: Record<
          "LoggedIn" | "LoggedOut",
          { screens: Record<string, { options?: unknown }> }
        >;
      };
    };
    const { LoggedIn, LoggedOut } = tree.config.groups;

    expect(LoggedIn.screens[name]?.options).toEqual(expect.any(Function));
    expect(LoggedOut.screens[name]).toBeDefined();
    expect(LoggedOut.screens[name]?.options).toBeUndefined();
  });
});

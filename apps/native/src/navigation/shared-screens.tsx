import { createNativeStackScreen } from "@react-navigation/native-stack";
import { lazy } from "react";

import NotFound from "#/screens/NotFound";
import { FOR_YOU_ENABLED, useForYouEnabled } from "#/utils/featureFlags";
import { articleHeaderOptions } from "./article-back";
import { nativeHeaderOptions } from "./native-header";

/**
 * Non-initial screens are lazy-loaded so the heavy libraries they import
 * (videos, lottery/prize flows, settings tooling) are only fetched and
 * executed when the screen is first navigated to, keeping the startup bundle
 * small.
 *
 * These MUST stay at module scope: declaring `lazy()` inside the navigator
 * config makes screens unmount/remount on every render.
 */
const PrivacyPolicy = lazy(
  () => import("#/features/auth/screens/privacy-policy")
);
const OpportunityScreen = lazy(
  () => import("#/features/for-you/OpportunityScreen")
);
const ForYouPreferencesScreen = lazy(
  () => import("#/features/for-you/ForYouPreferencesScreen")
);
const TermOfUse = lazy(() => import("#/features/auth/screens/term-of-use"));
const Activities = lazy(
  () => import("#/features/tabs/settings/screens/activities")
);
const BlockedUsers = lazy(
  () => import("#/features/tabs/settings/screens/blocked-users")
);
const CommunityGuidelines = lazy(
  () => import("#/features/tabs/settings/screens/community-guidelines")
);
const DataManager = lazy(
  () => import("#/features/tabs/settings/screens/data-manager")
);
const DeleteAccount = lazy(
  () => import("#/features/tabs/settings/screens/delete-account")
);
const IdentityVerification = lazy(
  () => import("#/features/tabs/settings/screens/identity-verification")
);
const LegalAgreement = lazy(
  () => import("#/features/tabs/settings/screens/legal")
);
const Notifications = lazy(
  () => import("#/features/tabs/settings/screens/notification")
);
const Profile = lazy(() => import("#/features/tabs/settings/screens/profile"));
const Report = lazy(() => import("#/features/tabs/settings/screens/report"));
const ShareApp = lazy(
  () => import("#/features/tabs/settings/screens/share-app")
);
const Socials = lazy(() => import("#/features/tabs/settings/screens/socials"));
const Advertise = lazy(
  () => import("#/features/tabs/settings/screens/support/advertise")
);
const Call = lazy(
  () => import("#/features/tabs/settings/screens/support/call")
);
const Email = lazy(
  () => import("#/features/tabs/settings/screens/support/email")
);
const FAQs = lazy(
  () => import("#/features/tabs/settings/screens/support/faqs")
);
const Feedback = lazy(
  () => import("#/features/tabs/settings/screens/support/feedback")
);
const Support = lazy(
  () => import("#/features/tabs/settings/screens/support/support")
);
const ShopDetails = lazy(
  () => import("#/features/tabs/shop/screens/ShopDetails")
);
const InAppBrowser = lazy(() => import("#/screens/common/InAppBrowser"));
const GameLauncher = lazy(() => import("#/screens/tabs/discover/GameLauncher"));
const ToastLab = lazy(() => import("#/screens/dev/ToastLab"));
const BoostLuck = lazy(() => import("#/screens/tabs/discover/BoostLuck"));
const ClaimPrize = lazy(() => import("#/screens/tabs/discover/ClaimPrize"));
const PrizeDetails = lazy(() => import("#/screens/tabs/discover/PrizeDetails"));
const GetTicket = lazy(() => import("#/screens/tabs/discover/GetTicket"));
const LotteryRules = lazy(() => import("#/screens/tabs/discover/LotteryRules"));
const LuckyAppWall = lazy(() => import("#/screens/tabs/discover/LuckyAppWall"));
const MyGiveaways = lazy(() => import("#/screens/tabs/discover/MyGiveaways"));
const EntryDetails = lazy(() => import("#/screens/tabs/discover/EntryDetails"));
const PlayLottery = lazy(() => import("#/screens/tabs/discover/PlayLottery"));
const CommentReplies = lazy(
  () => import("#/screens/tabs/home/comments/CommentReply")
);
const Comments = lazy(() => import("#/screens/tabs/home/comments/Comments"));
const LiveRequestsScreen = lazy(
  () => import("#/features/live-requests/LiveRequestsScreen")
);
const LiveRequestScreen = lazy(
  () => import("#/features/live-requests/LiveRequestScreen")
);
const SingleNews = lazy(() => import("#/screens/tabs/home/news"));

const ROUTE_TITLES = {
  Comment: "Comments",
  CommentReply: "Replies",
  Report: "IWitness Report",
  LiveRequests: "Live Requests",
  LiveRequest: "Live Request",
  Notification: "Notification Manager",
  DataManager: "Data Manager",
  DeleteAccount: "Delete Account",
  Support: "Contact Us",
  FAQ: "Frequently Asked Questions",
  Advertise: "Advertising",
  Call: "Call Us",
  Email: "Email Customer Support",
  Feedback: "Send Feedback",
  Legal: "Legal Agreement",
  TermsOfUse: "Terms of Use",
  PrivacyPolicy: "Privacy Policy",
  ShareApp: "Share App",
  Socials: "Follow Us",
  IdentityVerification: "Verify Identity",
  CommunityGuidelines: "Community Guidelines",
  BlockedUsers: "Blocked Users",
  Profile: "Profile",
  Activities: "Activities",
  PlayLottery: "Giveaway",
  GetTicket: "Get Giveaway Entries",
  BoostLuck: "Boost Your Luck",
  LuckyAppWall: "Featured Offers",
  MyGiveaways: "My Giveaways",
  EntryDetails: "Entry",
  // Becomes "Update Details" for a prize that is already claimed.
  ClaimPrize: "Claim Prize",
  PrizeDetails: "Prize",
  LotteryRules: "Giveaway Official Rules",
  Game: "Games",
} as const;

type RouteNames = keyof typeof ROUTE_TITLES;

function getRouteTitle(routeName: string): string {
  return ROUTE_TITLES[routeName as RouteNames] ?? routeName;
}

/** A title and Back, on the phone's own header. */
const detailScreenOptions = ({ route }: { route: { name: string } }) => ({
  ...nativeHeaderOptions,
  title: getRouteTitle(route.name),
});

export const sharedScreens = {
  // Only reachable from For You, so registered only with
  // `EXPO_PUBLIC_FOR_YOU_ENABLED`; off, their deep links are not either.
  Opportunity: createNativeStackScreen({
    if: useForYouEnabled,
    screen: OpportunityScreen,
    linking: FOR_YOU_ENABLED ? { path: "/for-you/opportunity/:id" } : undefined,
    options: { headerShown: false },
  }),
  ForYouPreferences: createNativeStackScreen({
    if: useForYouEnabled,
    screen: ForYouPreferencesScreen,
    linking: FOR_YOU_ENABLED ? { path: "for-you/preferences" } : undefined,
    options: { headerShown: false },
  }),
  LiveRequests: createNativeStackScreen({
    screen: LiveRequestsScreen,
    linking: { path: "live-requests" },
    options: detailScreenOptions,
  }),
  LiveRequest: createNativeStackScreen({
    screen: LiveRequestScreen,
    linking: { path: "live-requests/:id" },
    options: detailScreenOptions,
  }),
  News: createNativeStackScreen({
    screen: SingleNews,
    getId: ({ params }) => params?.slug,
    linking: {
      path: "/article/:slug/:id?",
      // The tab-prefixed form the share sheet used to mint
      // (`link.newsspend.com/news/article/<slug>`), and that links already
      // shared carry. The link host preserves the path verbatim, so this
      // reaches the router unchanged. Declared here as well as normalized in
      // `legacy-tab-prefix.ts` so the router resolves it even on a code path
      // that skips normalization.
      alias: ["/news/article/:slug/:id?"],
    },
    options: articleHeaderOptions,
  }),
  Comment: createNativeStackScreen({
    screen: Comments,
    getId: ({ params }) => params?.newsSlug,
    linking: {
      path: "/article/:newsSlug/comment",
      alias: ["/news/article/:newsSlug/comment"],
    },
    options: {
      ...nativeHeaderOptions,
      title: getRouteTitle("Comment"),
      // slide up from bottom
      animation: "slide_from_bottom",
    },
  }),
  CommentReply: createNativeStackScreen({
    screen: CommentReplies,
    getId: ({ params }) => params?.newsSlug,
    linking: {
      path: "/article/:newsSlug/comment/:commentId/:highlightCommentId?",
      alias: [
        "/news/article/:newsSlug/comment/:commentId/:highlightCommentId?",
      ],
    },
    options: {
      ...nativeHeaderOptions,
      title: getRouteTitle("CommentReply"),
      animation: "slide_from_bottom",
    },
  }),
  ShopDetails: createNativeStackScreen({
    screen: ShopDetails,
    getId: ({ params }) => params?.slug,
    linking: {
      path: "/detail/:slug",
    },
    // The title is the store's name, set once it loads.
    options: { ...nativeHeaderOptions, title: "" },
  }),
  Profile: createNativeStackScreen({
    screen: Profile,
    linking: {
      path: "profile",
    },
    options: detailScreenOptions,
  }),
  Activities: createNativeStackScreen({
    screen: Activities,
    linking: {
      path: "activities",
    },
    options: detailScreenOptions,
  }),
  BlockedUsers: createNativeStackScreen({
    screen: BlockedUsers,
    linking: {
      path: "blocked-users",
    },
    options: detailScreenOptions,
  }),
  Report: createNativeStackScreen({
    screen: Report,
    linking: {
      path: "report",
    },
    options: detailScreenOptions,
  }),
  Notification: createNativeStackScreen({
    screen: Notifications,
    linking: {
      path: "notification",
    },
    options: detailScreenOptions,
  }),
  DataManager: createNativeStackScreen({
    screen: DataManager,
    linking: {
      path: "data-manager",
    },
    options: detailScreenOptions,
  }),
  DeleteAccount: createNativeStackScreen({
    screen: DeleteAccount,
    linking: {
      path: "delete-account",
    },
    options: detailScreenOptions,
  }),
  ShareApp: createNativeStackScreen({
    screen: ShareApp,
    linking: {
      path: "share-app",
    },
    options: detailScreenOptions,
  }),
  Socials: createNativeStackScreen({
    screen: Socials,
    linking: {
      path: "socials",
    },
    options: detailScreenOptions,
  }),
  Support: createNativeStackScreen({
    screen: Support,
    linking: {
      path: "support",
    },
    options: detailScreenOptions,
  }),
  IdentityVerification: createNativeStackScreen({
    screen: IdentityVerification,
    linking: {
      path: "identity-verification",
    },
    options: detailScreenOptions,
  }),
  Advertise: createNativeStackScreen({
    screen: Advertise,
    linking: {
      path: "advertise",
    },
    options: detailScreenOptions,
  }),
  Call: createNativeStackScreen({
    screen: Call,
    linking: {
      path: "call",
    },
    options: detailScreenOptions,
  }),
  Feedback: createNativeStackScreen({
    screen: Feedback,
    linking: {
      path: "feedback",
    },
    options: detailScreenOptions,
  }),
  FAQ: createNativeStackScreen({
    screen: FAQs,
    linking: {
      path: "faq",
    },
    options: detailScreenOptions,
  }),
  Email: createNativeStackScreen({
    screen: Email,
    linking: {
      path: "email",
    },
    options: detailScreenOptions,
  }),
  Legal: createNativeStackScreen({
    screen: LegalAgreement,
    linking: {
      path: "legal",
    },
    options: detailScreenOptions,
  }),
  TermsOfUse: createNativeStackScreen({
    screen: TermOfUse,
    linking: {
      path: "terms-of-use",
    },
    options: detailScreenOptions,
  }),
  PrivacyPolicy: createNativeStackScreen({
    screen: PrivacyPolicy,
    linking: {
      path: "privacy-policy",
    },
    options: detailScreenOptions,
  }),
  CommunityGuidelines: createNativeStackScreen({
    screen: CommunityGuidelines,
    linking: {
      path: "community-guidelines",
    },
    options: detailScreenOptions,
  }),
  // // Discover screens
  PlayLottery: createNativeStackScreen({
    screen: PlayLottery,
    linking: {
      path: "play-lottery",
    },
    options: detailScreenOptions,
  }),
  GetTicket: createNativeStackScreen({
    screen: GetTicket,
    linking: {
      path: "buy-ticket",
    },
    options: {
      ...nativeHeaderOptions,
      title: getRouteTitle("GetTicket"),
      // Continues the screen's own background, `p-300`. In hex because the
      // phone's header can't read oklch.
      headerStyle: { backgroundColor: "#003964" },
    },
  }),
  BoostLuck: createNativeStackScreen({
    screen: BoostLuck,
    linking: {
      path: "boost-luck",
    },
    options: detailScreenOptions,
  }),
  LuckyAppWall: createNativeStackScreen({
    screen: LuckyAppWall,
    linking: {
      path: "lucky-app-wall",
    },
    options: detailScreenOptions,
  }),
  MyGiveaways: createNativeStackScreen({
    screen: MyGiveaways,
    linking: {
      path: "my-giveaways",
    },
    options: detailScreenOptions,
  }),
  EntryDetails: createNativeStackScreen({
    screen: EntryDetails,
    linking: {
      path: "entry-details/:giveawayId",
    },
    options: detailScreenOptions,
  }),
  ClaimPrize: createNativeStackScreen({
    screen: ClaimPrize,
    linking: {
      path: "claim-prize/:winnerId",
    },
    options: detailScreenOptions,
  }),
  PrizeDetails: createNativeStackScreen({
    screen: PrizeDetails,
    linking: {
      path: "prize/:winnerId",
    },
    options: detailScreenOptions,
  }),
  LotteryRules: createNativeStackScreen({
    screen: LotteryRules,
    linking: {
      path: "lottery-rules",
    },
    options: detailScreenOptions,
  }),
  InAppBrowser: createNativeStackScreen({
    screen: InAppBrowser,
    linking: {
      path: "browser",
      // Query params arrive as strings; a campaign passes `confirmOnLeave=false`
      // so leaving a notification's page does not ask about losing points.
      parse: {
        confirmOnLeave: (value) => value === "true",
      },
    },
    options: ({ route }: { route: { params?: { hideHeader?: boolean } } }) => ({
      ...nativeHeaderOptions,
      headerShown: !route.params?.hideHeader,
      // The WebView owns the edge swipe (back through page history). Left on,
      // the stack pop and the WebView's goBack both fire, so one swipe closes
      // the browser and navigates back.
      gestureEnabled: false,
    }),
  }),
  // Where a game is opened from, in the app or by its universal link
  // (https://link.newsspend.com/games/<name>). See GameLauncher.
  Game: createNativeStackScreen({
    screen: GameLauncher,
    linking: {
      path: "games/:namespace",
    },
    options: detailScreenOptions,
  }),
  // Kept so the `survey` deep link and any cached navigation state keep working.
  SurveyWebView: createNativeStackScreen({
    screen: InAppBrowser,
    linking: {
      path: "survey",
    },
    options: ({ route }: { route: { params?: { hideHeader?: boolean } } }) => ({
      ...nativeHeaderOptions,
      headerShown: !route.params?.hideHeader,
      // Same screen as InAppBrowser: the stack gesture would double-fire.
      gestureEnabled: false,
    }),
  }),
  // Bench for the HeroUI toast wrapper. Dev builds only: `news-spend://toast-lab`.
  ...(__DEV__
    ? {
        ToastLab: createNativeStackScreen({
          screen: ToastLab,
          linking: {
            path: "toast-lab",
          },
          options: detailScreenOptions,
        }),
      }
    : {}),
  NotFound: createNativeStackScreen({
    screen: NotFound,
    linking: {
      path: "*",
    },
    options: detailScreenOptions,
  }),
};

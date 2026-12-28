# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

One NewsSpend brand on both iOS and Android, with each platform's own
conventions where they matter: the native tab bar (SF Symbols on iOS, Material
on Android), sheets, pickers, back gestures and the status bar.

## Users

Smartphone users in Nigeria for now; the product plans to expand to other
markets, so copy, currency and formats should not assume Nigeria forever.

They read news, watch videos and complete tasks (surveys, sponsored offers,
ads) to earn Dream Points, then spend them on rewards. Prices and rewards are
in naira today (airtime and data on Nigerian networks, gift cards, event
tickets).

## Product Purpose

NewsSpend is a rewards platform built around news: reading and engaging with
content earns Dream Points, and points turn into real things. Success is a
reader who comes back daily, earns, and redeems.

Ways to use points (from the in-app FAQ, `packages/payload/src/lib/faqSeed.ts`):

- **Dream Fulfillment:** save toward one personal wish per 12-month cycle; the
  wish is fulfilled when the target is reached.
- **Giveaways:** enter draws for prizes across tiers.
- **Points Mall:** spend in the Discover tab: surveys, offers, games, apps and
  event tickets (Shows.ng).

## Positioning

News reading itself pays. The mechanism a general news app cannot copy is the
points economy tied to concrete, local rewards (airtime, data, wishes, prize
draws, tickets).

## Operating Context

- Used on phones, often one-handed and on mobile data. Persisted query caches
  mean the app opens on cached content.
- Five tabs on the native tab bar: Home, Live, For You, Discover, More.
- Purchases (event tickets) hand off to a partner's hosted checkout in an
  in-app browser and return to an order screen; payment status comes from the
  server, never from the return page.
- Content is managed in a Payload CMS by staff; some screen titles are names the
  app does not control (articles, giveaways, events) and can be long.

## Capabilities and Constraints

- React Native / Expo app, HeroUI Native components, Tailwind via Uniwind.
  The app runs in light theme only (pinned in `src/app.tsx`); dark tokens exist
  in `src/styles/themes.css` but are not enabled.
- The native tab bar is translucent on iOS and draws over content; screens
  must leave clearance for it.
- App Store Guideline 1.2 (user-generated content) applies: comments carry
  report and block actions, and terms are accepted before sign-in.
- Undecided: which markets come after Nigeria, and when.

## Brand Commitments

- Name: NewsSpend (NewsSpend Media in legal contexts).
- Product terms used consistently in copy: **Dream Points**, **Dream
  Fulfillment**, **Giveaway**, **Points Mall**.
- Five real tabs on the tab bar, no overflow "More" tab as a permanent design
  (the current More sheet is interim).

## Evidence on Hand

- FAQ copy: `packages/payload/src/lib/faqSeed.ts`.
- App Store review history and replies: `docs/app-review-ugc-response.md`,
  `docs/app-store/`.
- Events design board: `docs/design/events-points-mall.html`.
- No testimonials, user counts, press or partner claims are on hand; do not
  invent them.

## Product Principles

1. Earning is the habit: every screen should make the next point easy to get
   and its value clear.
2. Rewards must be honest: points, prices and prize odds are stated plainly,
   and the app never implies a payment or award the server has not confirmed.
3. Built for the phone in hand: thumb reach, slow networks and interruptions
   are the normal case.
4. Local today, portable tomorrow: Nigerian specifics live in data and copy,
   not in assumptions baked into layouts.

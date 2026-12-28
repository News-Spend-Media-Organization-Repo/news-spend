---
name: NewsSpend
description: News that pays, in a deep navy and warm gold mobile app.
colors:
  navy: "oklch(0.245 0.0643 246.91)"
  navy-400: "oklch(0.269 0.0701 246.61)"
  navy-300: "oklch(0.337 0.0922 248.61)"
  navy-200: "oklch(0.454 0.0776 242.73)"
  navy-100: "oklch(0.624 0.053 241.35)"
  navy-75: "oklch(0.738 0.0363 238.87)"
  navy-50: "oklch(0.982 0.0017 247.84)"
  gold: "oklch(0.804 0.1163 73.49)"
  gold-deep: "oklch(0.559 0.0778 73.22)"
  gold-400: "oklch(0.617 0.0869 73.3)"
  gold-200: "oklch(0.835 0.0984 74.76)"
  gold-100: "oklch(0.884 0.0694 75.26)"
  gold-75: "oklch(0.917 0.0492 76.11)"
  background: "oklch(0.9702 0 0)"
  surface: "oklch(1 0 0)"
  foreground: "oklch(0.2103 0.0059 285.89)"
  muted: "oklch(0.5517 0.0138 285.94)"
  border: "oklch(0.9 0.004 286.32)"
  separator: "oklch(0.74 0.004 286.32)"
  background-dark: "oklch(0.12 0.005 285.823)"
  surface-dark: "oklch(0.2103 0.0059 285.89)"
  foreground-dark: "oklch(0.9911 0 0)"
  muted-dark: "oklch(0.705 0.015 286.067)"
  border-dark: "oklch(0.28 0.006 286.033)"
  success: "oklch(0.7329 0.1935 150.81)"
  warning: "oklch(0.7819 0.1585 72.33)"
  danger: "oklch(0.6532 0.2328 25.74)"
typography:
  headline-large:
    fontFamily: "Inter"
    fontSize: "24px"
    fontWeight: 600
    lineHeight: "33.6px"
  title:
    fontFamily: "Inter"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: "33.6px"
  headline-medium:
    fontFamily: "Inter"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: "28.8px"
  subtitle:
    fontFamily: "Inter"
    fontSize: "19px"
    fontWeight: 600
  section:
    fontFamily: "Inter"
    fontSize: "18px"
    fontWeight: 600
  body:
    fontFamily: "Inter"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "19.6px"
  label:
    fontFamily: "Inter"
    fontSize: "12px"
    fontWeight: 500
rounded:
  sm: "4px"
  md: "6px"
  lg: "8px"
  xl: "12px"
  2xl: "16px"
  field: "14px"
  full: "9999px"
spacing:
  1: "4px"
  2: "8px"
  3: "12px"
  4: "16px"
  6: "24px"
components:
  screen-header:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.surface}"
    typography: "{typography.body}"
  button-primary:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    height: "48px"
    padding: "0 16px"
  button-primary-sm:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    height: "36px"
    padding: "0 14px"
  button-primary-lg:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    height: "56px"
    padding: "0 20px"
  reward-callout:
    backgroundColor: "{colors.gold-75}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.xl}"
    padding: "12px 16px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.xl}"
    padding: "16px"
  tab-bar:
    backgroundColor: "{colors.navy}"
---

# Design System: NewsSpend

## Overview

**Creative North Star: "The Daily Dividend"**

News you can trust, paying out every day. The navy is the trust; the gold is
the dividend.

NewsSpend is a news reader that pays, and the system shows both halves. A deep
navy carries the frame: every screen header, the tab bar on Android, primary
buttons and focus. It reads as steady and trustworthy, which matters in an app
that holds people's points. A warm gold is the reward colour, kept for the
moments where value appears: prize panels, points callouts, giveaway accents.
Content sits on a quiet light-grey ground with white surfaces, set in Inter.

Density is phone-first and moderate: 16px side margins, 8–12px gaps inside
groups, generous breaks between sections. The system is flat; depth comes from
the navy frame against light content and from tonal surfaces, not shadows.

The app ships in light only: `src/app.tsx` pins the theme with
`Uniwind.setTheme("light")`. Dark tokens are defined (in dark the accent shifts
to the pale navy-75, since the navy is too dark to read there) but no user sees
them yet. Use theme tokens anyway so turning dark on later is a switch, not a
rewrite.

**Key Characteristics:**
- Navy frame, light content: a navy header bar tops every screen.
- Gold appears where points or prizes do, and almost nowhere else.
- Flat surfaces, rounded 8–16px, borders over shadows.
- Inter throughout, semibold and bold doing the hierarchy.
- Light theme in production; dark tokens are defined but not enabled.

## Colors

A two-colour brand (Press Navy for trust, Dream Gold for reward) on cool neutral greys.

### Primary
- **Press Navy** (`navy`): screen headers, primary buttons, the accent and focus
  ring in light theme, selected states. Also the Android tab bar.
- **Navy tints** (`navy-400` to `navy-50`): pressed and secondary navy surfaces
  (`navy-400`), and the dark-theme accent (`navy-75`). `navy-50` is a near-white
  wash for light selected backgrounds; it has no dark-theme counterpart.

### Secondary
- **Dream Gold** (`gold`): prize and giveaway panels, accent rules beside
  comments, highlighted reward moments.
- **Dream Gold Wash** (`gold-75`): soft background for points callouts ("Earn about
  N Dream Points").
- **Deep Dream Gold** (`gold-deep`, `gold-400`): gold text on light backgrounds, where
  `gold` itself is too light to read.

### Neutral
- **Ground** (`background` / `background-dark`): the screen behind content.
- **Surface** (`surface` / `surface-dark`): cards, sheets, inputs.
- **Ink** (`foreground` / `foreground-dark`): body text.
- **Muted** (`muted` / `muted-dark`): secondary text, metadata, captions.
- **Hairline** (`border` / `border-dark`): card and field borders;
  `separator` for dividers.

### Status
- **Success**, **Warning**, **Danger**: confirmations, cautions, destructive
  actions and errors. Never decorative.

### Named Rules
**The Gold Means Value Rule.** Dream Gold marks points, prizes and rewards. It is not
a general highlight; if nothing on the screen is earned or won, no gold.

**The Theme-Token Rule.** Text and surfaces use the theme tokens (`foreground`,
`muted`, `surface`, `background`, `border`), which switch with the theme. Raw
palette steps (`navy-50`, `gray-50`) as text or backgrounds would break the day
dark mode is enabled.

## Typography

**Display Font:** Inter (Bold)
**Body Font:** Inter (Regular, Medium, SemiBold)

**Character:** One sans family, so hierarchy comes from weight and size alone:
semibold for structure, bold for the single most important line.

### Hierarchy
- **Title** (700, 24px, 33.6px): the main heading of a detail screen.
- **Headline Large** (600, 24px, 33.6px) and **Headline Medium** (600, 20px,
  28.8px): page and large section headings.
- **Subtitle** (600, 19px): prominent sub-headings.
- **Section** (600, 18px): section headings inside a screen ("Tickets").
- **Body** (400, 14px, 19.6px): default text; descriptions may step up to 16px.
- **Label** (500, 12px): metadata, chips, small captions; 12px is the floor.
- **Header title** (500, 16px, white, one line): the navy header bar.

### Named Rules
**The One Line Header Rule.** Header titles stay on one line and truncate;
names the app does not control (articles, giveaways, events) must not grow the
bar.

## Layout

Single-column phone layout. Side margins are 16px (`px-4`), the most-used
inset. Inside a group, 4–12px gaps (`gap-1` to `gap-3`); between sections,
24px. Lists and grids scroll vertically. Horizontal strips (carousels, date
cards) bleed to the screen edge and keep the 16px inset on their content.

Every tab screen must leave room at the bottom for the native tab bar, which
draws over content on iOS (83pt clearance from `useTabBarHeight`). Primary
actions that must stay reachable pin to the bottom, above that clearance.

## Elevation & Depth

Flat by default. There is no shadow vocabulary in use; depth comes from the
navy header against the light ground, white surfaces on grey, and 1px borders.

### Named Rules
**The Border-Not-Shadow Rule.** Separate surfaces with a hairline border or a
tonal step. Shadows are not part of this system.

## Shapes

Gently rounded. Buttons use 8px corners. Cards, callouts and selectable tiles
use 12–16px. Fields use 14px. Avatars, badges, steppers and pills are fully
round. Square corners appear only on edge-to-edge media.

## Components

### Buttons
- **Shape:** gently rounded (8px).
- **Primary:** navy fill, white label; heights 36 / 48 / 56px (sm / md / lg),
  md by default.
- **Ghost / Secondary / Outline:** HeroUI variants for lower-emphasis actions;
  ghost is the most common secondary.
- **Disabled:** HeroUI's reduced-opacity state.
- **Pressed:** HeroUI's built-in press feedback.

### Screen Header
- **Style:** full-width navy bar under the status bar (light status-bar icons),
  back arrow on the left, centered white title (Inter Medium 16px, one line),
  optional right action.

### Cards / Containers
- **Corner Style:** 12–16px.
- **Background:** surface (white / dark surface).
- **Shadow Strategy:** none; see Elevation & Depth.
- **Border:** 1px hairline when on the same tone as the ground.
- **Internal Padding:** 12–16px.

### Reward Callout
- **Style:** gold-wash background, ink text, 12px corners, 12×16px padding.
  Used for "earn N Dream Points" lines.

### Selectable Tile
- **Style:** a bordered tile (1px hairline, 16px corners). Selected: 2px navy
  border, or a full navy fill with white text for compact date or option
  cards.

### Navigation
- **Tab bar:** native, five tabs. iOS uses the system glass bar with SF
  Symbols; Android uses the Material bar in navy with white active items and a
  translucent white indicator pill.

### Inputs / Fields
- **Style:** HeroUI fields, 1px hairline border, transparent in light and
  surface-filled in dark, 14px corners.
- **Focus:** the accent ring (navy in light, pale navy in dark).

## Do's and Don'ts

### Do:
- **Do** put a navy Screen Header on every pushed screen, titled with what the
  screen is about.
- **Do** use `text-muted` for secondary text so it dims correctly in both
  themes.
- **Do** keep touch targets at least 44pt (iOS) and 48dp (Android).
- **Do** pin a screen's one primary action above the tab-bar clearance when it
  must stay reachable.
- **Do** keep Inter and let weight carry hierarchy.

### Don't:
- **Don't** use `text-subtle-text`: no theme defines it, so it renders as full
  ink. Use `text-muted`.
- **Don't** use gold for anything that is not a point, prize or reward.
- **Don't** add drop shadows to cards or buttons.
- **Don't** use thick coloured left borders as a selection or callout marker.
- **Don't** use text glyphs (−, +, ⋮) as icons; use the Phosphor icon set
  through `#/lib/icons`.
- **Don't** hard-code light-only colours (`bg-p-50`, `text-gray-50`) where the
  theme tokens exist.

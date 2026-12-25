import type { Field, GlobalConfig } from "payload";

import { hasInternalsRole, isStaff } from "../../access/adminRoles";
import {
  DEFAULT_SHARE_MESSAGE,
  HOME_FEED_LIMITS,
  SHARE_LINK_TOKEN,
} from "../../lib/appSettings";

type HomeFeedNumber = keyof typeof HOME_FEED_LIMITS;

const homeFeedNumber = (
  name: HomeFeedNumber,
  label: string,
  description?: string,
  shownWith?: string
): Field => {
  const { min, max, fallback } = HOME_FEED_LIMITS[name];
  return {
    name,
    label,
    type: "number",
    min,
    max,
    defaultValue: fallback,
    admin: {
      step: 1,
      width: "50%",
      description,
      ...(shownWith
        ? {
            condition: (_, siblings) => siblings?.[shownWith] !== false,
          }
        : {}),
    },
  };
};

/** A section's switch, with how far down it appears beside it. */
const homeFeedSection = (
  show: string,
  after: HomeFeedNumber,
  section: string,
  description?: string
): Field => ({
  type: "row",
  fields: [
    {
      name: show,
      label: `Show ${section}`,
      type: "checkbox",
      defaultValue: true,
      admin: { width: "50%", description, style: { alignSelf: "center" } },
    },
    homeFeedNumber(after, `Stories before ${section}`, undefined, show),
  ],
});

/**
 * Copy and on/off features in the app that staff can change without a release.
 *
 * Every field has a code-level default in `lib/appSettings`, so an unsaved
 * global behaves as before. Changing it is limited to the roles trusted with
 * the panel's internals, because it reaches every user of the app.
 */
const AppSettings: GlobalConfig = {
  slug: "app-settings",
  label: "App Settings",
  admin: {
    group: "Settings",
  },
  access: {
    read: isStaff,
    update: hasInternalsRole,
  },
  fields: [
    {
      name: "shareMessage",
      label: "Share App message",
      type: "textarea",
      maxLength: 800,
      defaultValue: DEFAULT_SHARE_MESSAGE,
      admin: {
        rows: 6,
        description: `The invitation people send when they share the app by SMS, email, WhatsApp and the rest. Write ${SHARE_LINK_TOKEN} where the download link should go; if you leave it out, the link is added at the end. Leave the box empty to use the built-in message.`,
      },
    },
    {
      name: "features",
      label: "Features",
      type: "group",
      admin: {
        description:
          "Turn parts of the app on or off. People see the change the next time they open the app or come back to it.",
      },
      fields: [
        {
          name: "events",
          label: "Events and event tickets",
          type: "checkbox",
          defaultValue: false,
          admin: {
            description:
              "Shows the Events tab in Points Mall and My event tickets. Turning this off also hides tickets people have already bought.",
          },
        },
      ],
    },
    {
      name: "homeFeed",
      label: "Home feed",
      type: "group",
      admin: {
        description:
          "What appears between the stories on Home. Trending News is always shown. Changes reach the app within a few minutes.",
      },
      fields: [
        homeFeedSection(
          "showEvents",
          "eventsAfter",
          "upcoming events",
          "Only while Events and event tickets is on above."
        ),
        homeFeedSection(
          "showRelated",
          "relatedAfter",
          "People are also reading",
          "Comes back every 12 stories."
        ),
        homeFeedSection("showBooks", "booksAfter", "books"),
        {
          name: "showPromoVideos",
          label: "Show promo videos",
          type: "checkbox",
          defaultValue: true,
          admin: {
            description: "A promo video takes the place of one ad in three.",
          },
        },
        {
          type: "row",
          fields: [
            homeFeedNumber("firstAdAfter", "Stories before the first ad"),
            homeFeedNumber(
              "storiesBetweenAds",
              "Stories between ads",
              "At least 2."
            ),
          ],
        },
        homeFeedNumber(
          "partnerAdShare",
          "Partner ads, out of 100",
          "Google ads fill the rest, and every place when there are no partner ads."
        ),
      ],
    },
  ],
};

export default AppSettings;

import type { CollectionConfig } from "payload";
import { readOwnPartnerOrStaff } from "../access/adminRoles";

const ShopAnalytics: CollectionConfig = {
  slug: "shop-analytics",
  // Events are written by the API server through the local API, which skips
  // access rules, so nothing needs to be creatable over REST. It used to be
  // open to anyone, which let a caller forge or read any store's numbers.
  access: {
    read: readOwnPartnerOrStaff("store"),
    create: () => false,
    update: () => false,
    delete: () => false,
  },
  admin: {
    useAsTitle: "type",
    group: "Analytics",
  },
  fields: [
    {
      name: "store",
      type: "relationship",
      relationTo: "partners",
      required: true,
      index: true,
    },
    {
      name: "type",
      type: "select",
      required: true,
      options: [
        { label: "View", value: "view" },
        { label: "Click", value: "click" },
      ],
      index: true,
    },
    {
      name: "userId",
      type: "text",
    },
    {
      name: "sessionId",
      type: "text",
      admin: {
        description:
          "The app session it happened in, used to count unique views and clicks. Empty on events from app versions that do not send it.",
      },
    },
    {
      name: "device",
      type: "select",
      options: [
        { label: "Mobile", value: "mobile" },
        { label: "Tablet", value: "tablet" },
        { label: "Desktop", value: "desktop" },
        { label: "Unknown", value: "unknown" },
      ],
    },
    {
      name: "platform",
      type: "select",
      options: [
        { label: "Android", value: "android" },
        { label: "iOS", value: "ios" },
        { label: "Web", value: "web" },
      ],
    },
    {
      name: "timestamp",
      type: "date",
      required: true,
      defaultValue: () => new Date().toISOString(),
      index: true,
    },
  ],
};

export default ShopAnalytics;

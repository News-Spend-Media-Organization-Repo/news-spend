import type { CollectionConfig } from "payload";

import { isStaff } from "../access/adminRoles";
import { alertAreaOnOpen } from "../hooks/liveRequest/alertAreaOnOpen";
import { NATIONWIDE, NIGERIAN_STATES } from "../liveRequest/areas";

const group = "iWitness";
const staffAccess = {
  read: isStaff,
  create: isStaff,
  update: isStaff,
  delete: isStaff,
};
/** Written only by the API server's local API, which skips access rules. */
const serverOnly = {
  read: isStaff,
  create: () => false,
  update: () => false,
  delete: isStaff,
};

const LiveRequests: CollectionConfig = {
  slug: "live-requests",
  admin: {
    group,
    useAsTitle: "title",
    defaultColumns: ["title", "state", "status", "closesAt"],
  },
  access: staffAccess,
  hooks: {
    beforeChange: [
      ({ data, originalDoc }) => {
        // Stamped once, so editing or reopening a request never alerts twice.
        if (data.status === "open" && !originalDoc?.alertSentAt) {
          data.alertSentAt = new Date().toISOString();
        }
        return data;
      },
    ],
    afterChange: [alertAreaOnOpen],
  },
  fields: [
    { name: "title", type: "text", required: true, maxLength: 120 },
    {
      name: "instructions",
      type: "textarea",
      required: true,
      admin: {
        description:
          "What to send. Never ask for photos of ballot papers or from inside voting cubicles.",
      },
    },
    {
      name: "state",
      type: "select",
      required: true,
      options: [NATIONWIDE, ...NIGERIAN_STATES],
    },
    { name: "area", type: "text", admin: { description: "LGA or ward" } },
    {
      name: "status",
      type: "select",
      required: true,
      defaultValue: "draft",
      index: true,
      options: ["draft", "open", "closed"],
      admin: {
        description: "Opening a request alerts users who chose this state.",
      },
    },
    { name: "closesAt", type: "date", required: true },
    { name: "alertSentAt", type: "date", admin: { readOnly: true } },
  ],
};

const LiveRequestAreas: CollectionConfig = {
  slug: "live-request-areas",
  admin: { group, hidden: true },
  access: serverOnly,
  fields: [
    {
      name: "user",
      type: "relationship",
      relationTo: "users",
      required: true,
      unique: true,
    },
    {
      name: "state",
      type: "select",
      required: true,
      index: true,
      options: [...NIGERIAN_STATES],
    },
  ],
};

const LiveRequestConfirmations: CollectionConfig = {
  slug: "live-request-confirmations",
  admin: { group, hidden: true },
  access: serverOnly,
  fields: [
    {
      name: "report",
      type: "relationship",
      relationTo: "witness-reports",
      required: true,
      index: true,
    },
    { name: "user", type: "relationship", relationTo: "users", required: true },
    {
      name: "answer",
      type: "select",
      required: true,
      options: ["seen", "not-seen"],
    },
    // One answer per reader per report.
    { name: "key", type: "text", required: true, unique: true },
  ],
};

export const liveRequestCollections = [
  LiveRequests,
  LiveRequestAreas,
  LiveRequestConfirmations,
];

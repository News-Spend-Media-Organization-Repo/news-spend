import { type CollectionConfig, ValidationError } from "payload";

import { isStaff } from "../access/adminRoles";
import { notifyAdminsOnWitnessReport } from "../hooks/witnessReport/notifyAdmins";

const WitnessReport: CollectionConfig = {
  slug: "witness-reports",
  admin: {
    useAsTitle: "title",
  },
  // Holds the reporter's name and account of what they saw, so it is not
  // public. Reports arrive through the API server's local API, which skips
  // access rules; this used to be open to anyone, which let a caller read
  // every report and file new ones, each of which emails every admin.
  access: {
    read: isStaff,
    create: () => false,
  },
  hooks: {
    beforeValidate: [
      ({ data, originalDoc }) => {
        const report = { ...originalDoc, ...data };
        // Readers only ever see the editor's words, never the raw report.
        if (
          ["checking", "verified"].includes(report.reviewStatus) &&
          !report.publicSummary?.trim()
        ) {
          throw new ValidationError({
            errors: [
              {
                path: "publicSummary",
                message: "Write the summary readers will see first.",
              },
            ],
          });
        }
        return data;
      },
    ],
    afterChange: [notifyAdminsOnWitnessReport],
  },
  fields: [
    {
      name: "name",
      label: "Reporter's Name",
      type: "text",
      required: true,
    },
    {
      name: "title",
      label: "Report Title",
      type: "text",
      required: true,
    },
    {
      name: "description",
      type: "text",
    },
    {
      name: "reportType",
      type: "select",
      defaultValue: "shortMessage",
      options: [
        { label: "Short Message", value: "shortMessage" },
        { label: "Video", value: "video" },
        { label: "Picture", value: "picture" },
      ],
    },
    {
      name: "files",
      type: "relationship",
      required: true,
      hasMany: true,
      relationTo: "media",
    },
    {
      name: "liveRequest",
      type: "relationship",
      relationTo: "live-requests",
      index: true,
      admin: { readOnly: true },
    },
    {
      name: "reporter",
      type: "relationship",
      relationTo: "users",
      admin: { readOnly: true },
    },
    {
      name: "reviewStatus",
      type: "select",
      defaultValue: "pending",
      options: [
        { label: "Pending", value: "pending" },
        { label: "Ask nearby readers to confirm", value: "checking" },
        { label: "Verified", value: "verified" },
        { label: "Rejected", value: "rejected" },
      ],
      admin: { condition: (data) => Boolean(data?.liveRequest) },
    },
    {
      name: "publicSummary",
      type: "textarea",
      maxLength: 500,
      admin: {
        condition: (data) => Boolean(data?.liveRequest),
        description:
          "Shown to readers when asking to confirm or once verified. Leave out names, faces and exact locations.",
      },
    },
    // {
    //   name: "video",
    //   type: "blocks",
    //   blocks: [
    //     {
    //       type: "",
    //       fields: [
    //         {
    //           name: "muxAssetId",
    //           type: "text",
    //           label: "Mux Video Asset ID",
    //         },
    //         {
    //           name: "type",
    //           type: "select",
    //           label: "Video Type",
    //           defaultValue: "mux",
    //           options: [{ label: "Mux", value: "mux" }],
    //         },
    //       ],
    //     },
    //   ],
    // },
    // {
    //   name: "pictures",
    //   type: "array",

    // }
  ],
};

export default WitnessReport;

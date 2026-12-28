import type { CollectionConfig } from "payload";
import {
  canSeeInternals,
  isStaff,
  readOwnPartnerOrStaff,
} from "../access/adminRoles";

export const PartnerConversions: CollectionConfig = {
  slug: "partner-conversions",
  admin: {
    group: "Partners",
    defaultColumns: [
      "user",
      "partner",
      "content",
      "status",
      "userOrderNumber",
      "createdAt",
    ],
    listSearchableFields: ["clickId", "userOrderNumber", "partnerOrderId"],
    useAsTitle: "clickId",
  },
  // Rows carry click ids, partner order ids and the points awarded, so they
  // are not public. The API server writes through the local API, which skips
  // these rules; they govern the REST/GraphQL surface and the admin panel.
  access: {
    read: readOwnPartnerOrStaff("partner"),
    create: isStaff,
    update: isStaff,
    delete: isStaff,
  },
  endpoints: [
    {
      /**
       * Staff confirm a conversion the partner reported by email or list, and
       * pay it. The rules live in `confirmConversion`; this checks who is
       * asking, with the same roles that may edit the collection.
       */
      path: "/:id/confirm",
      method: "post",
      handler: async (req) => {
        if (!canSeeInternals(req.user)) {
          return Response.json(
            { message: "Only a super admin or content manager can do this." },
            { status: 403 }
          );
        }
        const id = req.routeParams?.id as string | undefined;
        if (!id) {
          return Response.json(
            { message: "Missing conversion id." },
            { status: 400 }
          );
        }
        const body = req.json
          ? ((await req.json().catch(() => null)) as {
              orderNumber?: unknown;
            } | null)
          : null;

        const { confirmConversion } = await import(
          "../lib/partnerConversions/confirmConversion"
        );
        try {
          const result = await confirmConversion(req.payload, {
            conversionId: id,
            orderNumber:
              typeof body?.orderNumber === "string" ? body.orderNumber : "",
            req,
          });
          return Response.json(
            { message: result.message },
            { status: result.ok ? 200 : result.status }
          );
        } catch (error) {
          req.payload.logger.error(
            { err: error, conversionId: id },
            "[partner] could not confirm a conversion"
          );
          return Response.json(
            {
              message:
                "Something went wrong. Reload and check the status and points before trying again.",
            },
            { status: 500 }
          );
        }
      },
    },
  ],
  fields: [
    {
      name: "confirmConversion",
      type: "ui",
      admin: {
        components: {
          Field:
            "@news-spend-media/payload/components/ConfirmConversion#ConfirmConversion",
        },
      },
    },
    {
      name: "user",
      type: "relationship",
      relationTo: "users",
      required: true,
      index: true,
    },
    {
      name: "partner",
      type: "relationship",
      relationTo: "partners",
      required: true,
      index: true,
    },
    {
      name: "content",
      type: "relationship",
      relationTo: "partner-content",
      required: true,
      index: true,
    },
    {
      name: "clickId",
      type: "text",
      required: true,
      unique: true,
      index: true,
      admin: {
        description: "Unique tracking ID for this click/conversion",
      },
    },
    {
      name: "surface",
      type: "text",
      index: true,
      admin: {
        readOnly: true,
        description: "Where the tap came from; set by the app",
      },
    },
    {
      name: "status",
      type: "select",
      required: true,
      defaultValue: "clicked",
      options: [
        { label: "Clicked", value: "clicked" },
        { label: "Converted", value: "converted" },
        { label: "Points Awarded", value: "awarded" },
        { label: "Failed", value: "failed" },
      ],
      index: true,
      admin: {
        description:
          'Changing this by hand does not pay any points. Use "Confirm and award points".',
      },
    },
    {
      name: "userOrderNumber",
      type: "text",
      index: true,
      admin: {
        readOnly: true,
        description:
          "What the user typed in the app. Not proof: check it against the partner's list.",
      },
    },
    {
      name: "orderNumberSubmittedAt",
      type: "date",
      admin: {
        readOnly: true,
        description: "When the user sent their order number",
        position: "sidebar",
      },
    },
    {
      name: "pointsAwarded",
      type: "number",
      defaultValue: 0,
      admin: {
        description: "Points awarded to user upon conversion",
      },
    },
    {
      name: "partnerOrderId",
      type: "text",
      admin: {
        description: "Order/transaction ID from partner",
      },
    },
    {
      name: "metadata",
      type: "json",
      admin: {
        description: "Additional data from partner (IP, device info, etc.)",
      },
    },
    {
      name: "clickedAt",
      type: "date",
      required: true,
      defaultValue: () => new Date().toISOString(),
      admin: {
        position: "sidebar",
      },
    },
    {
      name: "convertedAt",
      type: "date",
      admin: {
        description: "When partner confirmed conversion",
        position: "sidebar",
      },
    },
    {
      name: "awardedAt",
      type: "date",
      admin: {
        description: "When points were awarded to user",
        position: "sidebar",
      },
    },
  ],
};

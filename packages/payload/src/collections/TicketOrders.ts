import type { CollectionConfig } from "payload";

import { isStaff, readOwnOrStaff } from "../access/adminRoles";

/**
 * One row per Shows purchase, written by the API server through the Local
 * API. `clientRef` and the order references are unique so a retried request
 * cannot book the same seat twice; the buyer signs in to read their own
 * orders, staff read all.
 */
export const TicketOrders: CollectionConfig = {
  slug: "ticket-orders",
  admin: {
    group: "Events",
    useAsTitle: "clientRef",
    defaultColumns: ["clientRef", "eventName", "state", "amountMinor", "user"],
  },
  access: {
    read: readOwnOrStaff,
    create: isStaff,
    update: isStaff,
    delete: isStaff,
  },
  fields: [
    {
      name: "user",
      type: "relationship",
      relationTo: "users",
      // Optional because the FK is ON DELETE SET NULL: a required column makes
      // deleting a ticket buyer fail. The auth beforeDelete hook anonymises the
      // buyer fields; the order row stays for accounting.
      index: true,
    },
    {
      name: "clientRef",
      type: "text",
      required: true,
      unique: true,
      index: true,
    },
    {
      name: "idempotencyKey",
      type: "text",
      required: true,
      unique: true,
      index: true,
    },
    {
      name: "reference",
      type: "text",
      unique: true,
      index: true,
    },
    {
      name: "orderReference",
      type: "text",
      unique: true,
      index: true,
    },
    {
      name: "checkoutUrl",
      type: "text",
    },
    {
      name: "checkoutExpiresAt",
      type: "date",
    },
    {
      // Shows accepts a repeated checkout only with an identical body, so the
      // URLs it was first made with are kept for every replay.
      name: "checkoutOrigin",
      type: "text",
      admin: { readOnly: true },
    },
    {
      name: "checkoutReturnUrl",
      type: "text",
      admin: { readOnly: true },
    },
    {
      name: "purchaseExpiresAt",
      type: "date",
    },
    {
      name: "state",
      type: "select",
      defaultValue: "pending",
      options: [
        { label: "Pending", value: "pending" },
        { label: "Paid", value: "paid" },
        { label: "Expired", value: "expired" },
        { label: "Cancelled", value: "cancelled" },
        { label: "Refunded", value: "refunded" },
        { label: "Failed", value: "failed" },
      ],
    },
    {
      // No default: empty means we have not heard from Shows.
      name: "paymentStage",
      type: "select",
      options: [
        { label: "Unpaid", value: "unpaid" },
        { label: "Checking", value: "checking" },
      ],
    },
    {
      name: "orderVersion",
      type: "text",
    },
    {
      name: "refundVersion",
      type: "text",
    },
    {
      name: "eventId",
      type: "text",
    },
    {
      name: "eventName",
      type: "text",
    },
    {
      name: "eventImageUrl",
      type: "text",
    },
    {
      name: "eventVenue",
      type: "text",
    },
    {
      name: "eventAddress",
      type: "text",
    },
    {
      name: "eventEndsAt",
      type: "date",
      index: true,
    },
    {
      name: "eventTimezone",
      type: "text",
    },
    {
      name: "eventCancelledAt",
      type: "date",
    },
    {
      name: "sessionId",
      type: "text",
      index: true,
    },
    {
      // Stored so a retried checkout rebuilds a byte-identical request body.
      name: "sessionRevision",
      type: "text",
    },
    {
      name: "sessionAt",
      type: "date",
    },
    {
      // Each entry may also carry the ticket type's `name`, or null.
      name: "items",
      type: "json",
    },
    {
      name: "amountMinor",
      type: "number",
    },
    {
      name: "currency",
      type: "text",
      defaultValue: "NGN",
    },
    {
      name: "refundedMinor",
      type: "number",
      defaultValue: 0,
    },
    {
      name: "buyer",
      type: "group",
      fields: [
        { name: "name", type: "text" },
        { name: "email", type: "text" },
        { name: "phone", type: "text" },
      ],
    },
    {
      name: "pointsAwarded",
      type: "number",
      defaultValue: 0,
    },
    {
      name: "pointsReversed",
      type: "number",
      defaultValue: 0,
    },
    {
      name: "awardAttemptedAt",
      type: "date",
    },
    {
      name: "lastSyncedAt",
      type: "date",
    },
  ],
};

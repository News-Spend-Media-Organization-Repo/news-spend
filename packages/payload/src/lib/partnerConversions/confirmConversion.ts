import type { BasePayload, PayloadRequest } from "payload";
import { paysFromOffer } from "./paysFromOffer";
import { settleConversion } from "./settleConversion";

type Result =
  | { ok: true; points: number; message: string }
  | { ok: false; status: 400 | 404 | 409; message: string };

const relationId = (value: unknown): string | null => {
  const id =
    value && typeof value === "object" && "id" in value ? value.id : value;
  return typeof id === "string" || typeof id === "number" ? String(id) : null;
};

const refuse = (status: 400 | 404 | 409, message: string): Result => ({
  ok: false,
  status,
  message,
});

/**
 * Staff confirm a conversion by hand, for a partner with no webhook.
 *
 * The order number is required because it is the only link to the partner's
 * list, and one order pays one person: the same number confirmed for somebody
 * else at the same partner is refused. The same person may reuse it, since one
 * order can cover two offers.
 */
export async function confirmConversion(
  payload: BasePayload,
  {
    conversionId,
    orderNumber,
    req,
  }: { conversionId: string; orderNumber: string; req?: PayloadRequest }
): Promise<Result> {
  const number = orderNumber.trim();
  if (!number) {
    return refuse(400, "Enter the order number from the partner's list.");
  }

  const conversion = await payload.findByID({
    collection: "partner-conversions",
    id: conversionId,
    depth: 0,
    disableErrors: true,
  });
  if (!conversion) {
    return refuse(404, "This conversion no longer exists.");
  }
  if (conversion.status === "converted" || conversion.status === "awarded") {
    return refuse(409, "This conversion has already been confirmed.");
  }

  const userId = relationId(conversion.user);
  const contentId = relationId(conversion.content);
  const content = contentId
    ? await payload.findByID({
        collection: "partner-content",
        id: contentId,
        depth: 0,
        disableErrors: true,
      })
    : null;
  if (!(userId && content)) {
    return refuse(409, "The user or the offer has been deleted.");
  }
  if (!paysFromOffer({ surface: conversion.surface, content })) {
    return refuse(
      409,
      "This tap came from an ad, not an offer, so it cannot pay points."
    );
  }

  // `like` ignores case but also matches part of a number, so compare exactly.
  const sameNumber = await payload.find({
    collection: "partner-conversions",
    where: {
      and: [
        { partner: { equals: relationId(conversion.partner) } },
        { status: { in: ["converted", "awarded"] } },
        { partnerOrderId: { like: number } },
      ],
    },
    depth: 0,
    pagination: false,
  });
  const usedByAnother = sameNumber.docs.some(
    (doc) =>
      doc.partnerOrderId?.trim().toLowerCase() === number.toLowerCase() &&
      relationId(doc.user) !== userId
  );
  if (usedByAnother) {
    return refuse(
      409,
      "This order number was already used to pay a different user."
    );
  }

  const settled = await settleConversion(payload, {
    conversion,
    content,
    partnerOrderId: number,
    req,
  });
  if (!settled.claimed) {
    return refuse(409, "This user has already been paid for this offer.");
  }
  return {
    ok: true,
    points: settled.points,
    message:
      settled.points > 0
        ? `Confirmed. ${settled.points} points awarded.`
        : "Confirmed. This offer pays no points.",
  };
}

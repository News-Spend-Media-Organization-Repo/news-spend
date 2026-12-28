import type { BasePayload, PayloadRequest } from "payload";
import { activityPoints } from "../activityPoints";
import { recordFeaturedOffer } from "../giveaway/featuredOffer";
import { claimConversion } from "./claimConversion";

/**
 * Turn a click into a completed, paid-for conversion.
 *
 * One implementation for every way a conversion can settle: a verified partner
 * postback, the award-on-click relaxation for a partner who cannot post back
 * yet, and staff confirming an order number in the CMS. They award the same
 * points and record the same Featured Offer because they mean the same thing;
 * separate copies would be separate things to keep in step.
 *
 * The conversion is claimed before anything is paid (see `claimConversion`):
 * the pre-checks callers run are only a cheap shortcut, and the claim is what
 * actually stops two simultaneous settlements for one person and offer both
 * paying. A refused claim pays nothing and reports `claimed: false`, so the
 * caller can answer it as the duplicate it is.
 *
 * Returns whether the claim was won, and the points credited (0 if refused).
 */
export async function settleConversion(
  payload: BasePayload,
  {
    conversion,
    content,
    partnerOrderId,
    req,
  }: {
    conversion: Record<string, any>;
    content: Record<string, any> | null;
    partnerOrderId?: string;
    /** The staff request, so the audit fields name who confirmed it. */
    req?: PayloadRequest;
  }
): Promise<{ claimed: boolean; points: number }> {
  const contentId =
    typeof conversion.content === "string"
      ? conversion.content
      : conversion.content?.id;
  const decidedPoints = activityPoints(content?.points);
  if (decidedPoints === null) {
    payload.logger.error(
      { contentId, points: content?.points },
      "Partner content points outside the allowed range"
    );
  }
  const pointsToAward = decidedPoints ?? 0;

  const userId =
    typeof conversion.user === "string" ? conversion.user : conversion.user?.id;

  if (contentId && userId) {
    const claimed = await claimConversion(payload, {
      conversionId: String(conversion.id),
      userId: String(userId),
      contentId: String(contentId),
      partnerOrderId,
    });
    if (!claimed) {
      return { claimed: false, points: 0 };
    }
  } else {
    // Nobody to pay, or no offer to be paid for once: record it and stop here,
    // so a payment can never happen without a successful claim.
    await payload.update({
      collection: "partner-conversions",
      id: conversion.id,
      data: {
        status: "converted",
        partnerOrderId,
        convertedAt: new Date().toISOString(),
      },
      req,
    });
    return { claimed: true, points: 0 };
  }

  if (pointsToAward > 0 && userId) {
    await payload.create({
      collection: "activities",
      data: {
        user: userId,
        type: "point",
        action: "partnerContentTask",
        point: pointsToAward,
        description: `Completed task: ${content?.title || "Partner task"}`,
      },
      req,
    });

    await payload.update({
      collection: "partner-conversions",
      id: conversion.id,
      data: {
        status: "awarded",
        pointsAwarded: pointsToAward,
        awardedAt: new Date().toISOString(),
      },
      req,
    });
  }

  /**
   * A settled conversion on an app-wall item is a Featured Offer (8).
   *
   * Deliberately last and deliberately incapable of throwing: the points are
   * already credited, so a giveaway that is closed, or an offer already
   * counted, must not turn a settled conversion into a failure.
   */
  if (contentId && userId) {
    await recordFeaturedOffer(payload, { userId, contentId });
  }

  return { claimed: true, points: pointsToAward };
}

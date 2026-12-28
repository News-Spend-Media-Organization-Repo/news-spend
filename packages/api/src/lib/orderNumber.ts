import { paysFromOffer } from "@news-spend-media/payload/lib/partnerConversions/paysFromOffer";
import type { BasePayload } from "payload";
import z from "zod";

export const orderNumberSchema = z
  .string()
  .trim()
  .min(2, "Enter your order number.")
  .max(64, "That order number is too long.");

/**
 * Whether staff confirm this partner's conversions by hand. A webhook partner
 * confirms its own, and an award-on-click partner has already paid.
 */
export const takesOrderNumber = (
  partner:
    | { integrationMethod?: string | null; awardOnClick?: boolean | null }
    | null
    | undefined
): boolean =>
  (partner?.integrationMethod === "manual" ||
    partner?.integrationMethod === "csv") &&
  !partner.awardOnClick;

/**
 * The click an order number belongs on: the one that already carries a number,
 * so a correction replaces it, otherwise the latest. Null when the user has no
 * open click that could pay at a partner staff confirm by hand.
 */
export async function findOrderNumberClick(
  payload: BasePayload,
  { userId, contentId }: { userId: string; contentId: string }
): Promise<{ id: string } | null> {
  const open = await payload.find({
    collection: "partner-conversions",
    where: {
      and: [
        { user: { equals: userId } },
        { content: { equals: contentId } },
        { status: { equals: "clicked" } },
      ],
    },
    sort: "-clickedAt",
    depth: 1,
    pagination: false,
  });

  const payable = open.docs.filter(
    ({ surface, content, partner }) =>
      typeof content === "object" &&
      paysFromOffer({ surface, content }) &&
      typeof partner === "object" &&
      takesOrderNumber(partner)
  );
  const click = payable.find((doc) => doc.userOrderNumber) ?? payable[0];
  return click ? { id: click.id } : null;
}

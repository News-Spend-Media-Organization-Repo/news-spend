import { isOfferPlacement } from "../earnPlacements";

/**
 * Whether a tapped conversion may pay when it is confirmed. Partner ads pay
 * from offer placements only.
 *
 * A missing surface is a click from before the field existed; it pays only
 * when the item itself has an offer placement. Deleted content pays nothing
 * either way, so it is let through to settle.
 */
export const paysFromOffer = ({
  surface,
  content,
}: {
  surface: string | null | undefined;
  content: { placements?: readonly string[] | null } | null | undefined;
}): boolean => {
  if (surface) {
    return isOfferPlacement(surface);
  }
  return !content || (content.placements ?? []).some(isOfferPlacement);
};

import { formatNaira } from "./EventRow";

/** v1 sells at most four of one tier per order. */
const MAX_PER_TYPE = 4;

/** Orders made before ticket names were stored have none. */
const UNNAMED_TICKET = "Ticket";

export type TicketTier = {
  id: string;
  name: string | null;
  priceMinor: number;
  available: number | null;
  soldOut: boolean;
};

/** Ticket type id to how many are wanted. A type at zero is left out. */
export type Quantities = Record<string, number>;

export function tierQuantityLimit(tier: TicketTier) {
  return Math.min(MAX_PER_TYPE, tier.available ?? MAX_PER_TYPE);
}

export function tierAvailable(tier: TicketTier) {
  return !tier.soldOut && (tier.available == null || tier.available > 0);
}

/** "Free" reads better than "₦0" on a price or a total. */
export function formatPrice(minor: number) {
  return minor === 0 ? "Free" : formatNaira(minor);
}

/** With one ticket type there is nothing to choose, so it starts at one. */
export function initialQuantities(tiers: TicketTier[]): Quantities {
  const [only, ...others] = tiers;
  return only && others.length === 0 && tierAvailable(only)
    ? { [only.id]: 1 }
    : {};
}

export function setQuantity(
  quantities: Quantities,
  tier: TicketTier,
  next: number
): Quantities {
  const { [tier.id]: _previous, ...others } = quantities;
  const quantity = tierAvailable(tier)
    ? Math.min(next, tierQuantityLimit(tier))
    : 0;
  return quantity > 0 ? { ...others, [tier.id]: quantity } : others;
}

/**
 * The choices these tiers can still satisfy in full. One that no longer fits
 * is cleared and named, never lowered: the buyer decides what to take instead.
 */
export function fitToStock(
  quantities: Quantities,
  tiers: TicketTier[]
): { quantities: Quantities; removed: string[] } {
  const kept: Quantities = {};
  const removed: string[] = [];

  for (const [id, quantity] of Object.entries(quantities)) {
    const tier = tiers.find((candidate) => candidate.id === id);
    if (tier && tierAvailable(tier) && quantity <= tierQuantityLimit(tier)) {
      kept[id] = quantity;
    } else {
      removed.push(tier?.name ?? UNNAMED_TICKET);
    }
  }

  return { quantities: kept, removed };
}

export function totalMinor(quantities: Quantities, tiers: TicketTier[]) {
  return tiers.reduce(
    (total, tier) => total + tier.priceMinor * (quantities[tier.id] ?? 0),
    0
  );
}

/** "2 × Regular, 1 × VIP" */
export function ticketsLabel(
  items: Array<{ name: string | null; quantity: number }>
): string {
  return items
    .map(({ name, quantity }) => `${quantity} × ${name ?? UNNAMED_TICKET}`)
    .join(", ");
}

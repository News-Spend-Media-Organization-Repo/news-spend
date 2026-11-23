/**
 * Shapes returned by the Shows.ng ticketing API, captured from the sandbox.
 *
 * Wire fields stay snake_case; the router maps them to the app-facing shapes.
 * Checkout follows the documented contract; purchase is still a design-spec
 * guess: no sandbox purchase response has been captured yet.
 */

export type ShowsPrice = {
  currency: string;
  scale: number;
  /** Decimal string: "500000" is 5,000.00 at scale 2. */
  minor: string;
};

export type ShowsLocation = {
  venue?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
};

export type ShowsEvent = {
  reference: string;
  name: string;
  description?: string | null;
  location?: ShowsLocation | null;
  category?: string | null;
  image_url?: string | null;
  image_urls?: string[] | null;
  starts_at: string;
  ends_at?: string | null;
  sales_end_at?: string | null;
  currency?: string | null;
  price_from?: ShowsPrice | null;
  availability?: string | null;
  status?: string | null;
};

/**
 * The client's own input. `listEvents` maps it to the snake_case wire params
 * Shows expects, so callers keep the app's vocabulary.
 */
export type ShowsEventQuery = {
  q?: string;
  place?: string;
  category?: string;
  startsAfter?: string;
  startsBefore?: string;
  free?: boolean;
  onSale?: boolean;
  limit?: number;
  cursor?: string;
  changedSince?: string;
};

export type ShowsSession = {
  reference: string;
  revision?: number | null;
  starts_at: string;
  ends_at?: string | null;
  timezone?: string | null;
  location?: ShowsLocation | null;
  sales_open?: boolean | null;
};

export type ShowsInventoryItem = {
  reference: string;
  kind?: string | null;
  name?: string | null;
  description?: string | null;
  price?: ShowsPrice | null;
  available_quantity?: number | null;
  purchase_limit?: number | null;
  seating?: unknown;
  fulfilment_method?: string | null;
};

/** The `data` member of an inventory response. */
export type ShowsInventory = {
  checked_at?: string | null;
  event?: string | null;
  items: ShowsInventoryItem[];
  session?: string | null;
  session_revision?: number | null;
  next_cursor?: string | null;
};

/** `GET /products/ticketing/events`. */
export type ShowsListResponse<T> = {
  data: {
    checked_at?: string | null;
    items: T[];
    next_cursor?: string | null;
  };
};

/** A single resource, such as `GET /products/ticketing/events/{ref}`. */
export type ShowsDetailResponse<T> = {
  data: T;
};

export type ShowsSessionsResponse = {
  data: {
    event?: string | null;
    items: ShowsSession[];
    schedule_revision?: number | null;
    page?: number | null;
    pages?: number | null;
    next_page?: number | null;
  };
};

export type ShowsInventoryResponse = {
  data: ShowsInventory;
};

export type ShowsEventPage = {
  items: ShowsEvent[];
  nextCursor: string | null;
};

export type ShowsSessionsPage = {
  items: ShowsSession[];
  scheduleRevision: number | null;
};

/**
 * Sent to `POST /products/ticketing/checkouts`. The caller must reuse this body
 * with its key, so it is built only from the stored order row.
 */
export type ShowsCheckoutRequest = {
  origin: string;
  return_url: string;
  customer: {
    reference: string;
    first_name: string;
    last_name: string;
    email: string;
    phone?: string;
  };
  items: Array<{
    event: string;
    inventory: string;
    kind: "ticket";
    quantity: number;
    seats: unknown[];
    session: string;
    session_revision: number;
  }>;
};

/** `POST /products/ticketing/checkouts`. */
export type ShowsCheckoutResponse = {
  data: {
    purchase: string;
    environment: "live" | "sandbox";
    checkout_url: string;
    expires_at: string;
  };
};

/** The app-facing checkout the router returns and stores. */
export type ShowsCheckout = {
  reference: string;
  checkoutUrl: string;
  expiresAt: string;
};

/**
 * A purchase. `amountMinor` is kobo for NGN; the spec has not confirmed the
 * unit against a sandbox response.
 */
export type ShowsPurchase = {
  reference: string;
  orderReference?: string | null;
  state?: string | null;
  status?: string | null;
  eventId?: string | null;
  sessionId?: string | null;
  amountMinor: number;
  currency: string;
  refundedMinor?: number | null;
  items?: Array<{ type?: string; quantity: number; unitPriceMinor: number }>;
  createdAt?: string | null;
};

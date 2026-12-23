/**
 * Shows.ng credentials are server-only.
 *
 * Shows exposes one API host; the *credential* selects sandbox or live, not
 * the URL. `SHOWS_ENV` therefore gates the webhook's environment check rather
 * than the client: it is not a safety switch for calls, and pretending it is
 * only disables checkout in environments that have a valid sandbox key.
 * `SHOWS_BASE_URL` exists for a proxy or a future sandbox host.
 */

/** The live API host is the origin and return route registered with Shows. */
const DEFAULT_ORIGIN = "https://api.newsspend.com";
const DEFAULT_RETURN_URL = "https://api.newsspend.com/events/return";

export type ShowsConfig = {
  credential: string;
  /** The registered origin Shows trusts for a hosted checkout. */
  origin: string;
  /** Where Shows sends the buyer back; the app opens its browser session on it. */
  returnUrl: string;
  /** Absent means the live host; set for a proxy or a sandbox host. */
  baseUrl?: string;
  /** Per-request timeout; defaults to 10 seconds. Webhooks pass less. */
  timeoutMs?: number;
  /** Epoch ms by which all requests on this config must be done, retries included. */
  deadlineAt?: number;
  /** Injectable for tests; defaults to global fetch. */
  fetchImpl?: typeof fetch;
};

export function showsConfigFromEnv(): ShowsConfig | null {
  const credential = process.env.SHOWS_API_CREDENTIAL?.trim();

  if (!credential) {
    return null;
  }

  const baseUrl = process.env.SHOWS_BASE_URL?.trim();

  return {
    credential,
    origin: process.env.SHOWS_ORIGIN?.trim() || DEFAULT_ORIGIN,
    returnUrl: process.env.SHOWS_RETURN_URL?.trim() || DEFAULT_RETURN_URL,
    ...(baseUrl ? { baseUrl } : {}),
  };
}

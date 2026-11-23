/**
 * Shows.ng credentials are server-only.
 *
 * Shows exposes one API host; the *credential* selects sandbox or live, not
 * the URL. `SHOWS_ENV` therefore gates the webhook's environment check rather
 * than the client: it is not a safety switch for calls, and pretending it is
 * only disables checkout in environments that have a valid sandbox key.
 * `SHOWS_BASE_URL` exists for a proxy or a future sandbox host.
 */
export type ShowsConfig = {
  credential: string;
  /** Absent means the live host; set for a proxy or a sandbox host. */
  baseUrl?: string;
  /** Injectable for tests; defaults to global fetch. */
  fetchImpl?: typeof fetch;
};

export function showsConfigFromEnv(): ShowsConfig | null {
  const credential = process.env.SHOWS_API_CREDENTIAL?.trim();

  if (!credential) {
    return null;
  }

  const baseUrl = process.env.SHOWS_BASE_URL?.trim();

  return { credential, ...(baseUrl ? { baseUrl } : {}) };
}

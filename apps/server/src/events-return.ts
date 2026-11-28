const APP_URL = "https://link.newsspend.com";

/**
 * Where Shows sends the buyer after checkout: the app's order page for the
 * purchase it named, or the app root when it named none. No payment claim is
 * made here; the app asks the API what happened.
 */
export function eventsReturnLocation(purchase?: string | null): string {
  if (!purchase) {
    return `${APP_URL}/`;
  }

  return `${APP_URL}/events/order/${encodeURIComponent(purchase)}`;
}

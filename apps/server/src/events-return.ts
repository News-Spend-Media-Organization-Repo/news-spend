/** The app's own scheme (`apps/native/app.json`), shared by every build variant. */
const APP_URL = "news-spend://";

/**
 * Where Shows' buyer is sent after checkout: the app's order page for the
 * purchase it named, or the app root when it named none. A scheme link rather
 * than a universal link, so the in-app checkout session closes on it. No
 * payment claim is made here; the app asks the API what happened.
 */
export function eventsReturnLocation(purchase?: string | null): string {
  if (!purchase) {
    return APP_URL;
  }

  return `${APP_URL}events/order/${encodeURIComponent(purchase)}`;
}

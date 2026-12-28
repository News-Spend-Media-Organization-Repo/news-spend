import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";

/**
 * Opens Shows' hosted checkout in a session that closes as soon as the return
 * page sends the buyer to the app's own scheme. The bare scheme is the match:
 * Android compares it as a prefix of whichever app link comes back.
 *
 * A private session, because iOS otherwise asks the buyer to let the app "Sign
 * In" with Shows each time. Checkout needs no Shows account.
 */
export function openCheckout(checkoutUrl: string) {
  return WebBrowser.openAuthSessionAsync(checkoutUrl, Linking.createURL(""), {
    preferEphemeralSession: true,
  });
}

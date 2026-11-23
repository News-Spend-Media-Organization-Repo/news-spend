import { describe, expect, it } from "bun:test";

import { eventsReturnLocation } from "./events-return";

describe("eventsReturnLocation", () => {
  it("sends a purchase reference to the app's order page", () => {
    expect(eventsReturnLocation("abc")).toBe(
      "https://link.newsspend.com/events/order/abc"
    );
  });

  it("encodes reserved characters exactly once", () => {
    expect(eventsReturnLocation("a/b?c&d=e f")).toBe(
      "https://link.newsspend.com/events/order/a%2Fb%3Fc%26d%3De%20f"
    );
  });

  it("falls back to the app root without a purchase", () => {
    expect(eventsReturnLocation(undefined)).toBe("https://link.newsspend.com/");
    expect(eventsReturnLocation(null)).toBe("https://link.newsspend.com/");
    expect(eventsReturnLocation("")).toBe("https://link.newsspend.com/");
  });
});

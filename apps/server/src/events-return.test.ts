import { describe, expect, it } from "bun:test";

import { eventsReturnLocation } from "./events-return";

describe("eventsReturnLocation", () => {
  it("opens the app on the order page through its own scheme", () => {
    expect(eventsReturnLocation("abc")).toBe("news-spend://events/order/abc");
  });

  it("encodes reserved characters exactly once", () => {
    expect(eventsReturnLocation("a/b?c&d=e f")).toBe(
      "news-spend://events/order/a%2Fb%3Fc%26d%3De%20f"
    );
  });

  it("falls back to the app root without a purchase", () => {
    expect(eventsReturnLocation(undefined)).toBe("news-spend://");
    expect(eventsReturnLocation(null)).toBe("news-spend://");
    expect(eventsReturnLocation("")).toBe("news-spend://");
  });
});

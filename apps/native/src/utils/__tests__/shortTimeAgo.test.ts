import { shortAge, shortTimeAgo } from "../shortTimeAgo";

const NOW = Date.parse("2026-12-25T12:00:00.000Z");

describe("shortTimeAgo", () => {
  it.each([
    ["2026-12-25T11:59:30.000Z", "now"],
    ["2026-12-25T11:55:00.000Z", "5m ago"],
    ["2026-12-25T09:00:00.000Z", "3h ago"],
    ["2026-12-22T12:00:00.000Z", "3d ago"],
    ["2026-12-04T12:00:00.000Z", "3w ago"],
    ["2025-12-20T12:00:00.000Z", "1y ago"],
    // A phone clock behind the server's.
    ["2026-12-25T12:01:00.000Z", "now"],
  ])("shows %s as %s", (date, expected) => {
    expect(shortTimeAgo(date, NOW)).toBe(expected);
  });

  it("shows nothing for a missing or broken date", () => {
    expect(shortTimeAgo(null, NOW)).toBe("");
    expect(shortTimeAgo("soon", NOW)).toBe("");
  });

  it("leaves out the word where there is little room", () => {
    expect(shortAge("2026-12-25T09:00:00.000Z", NOW)).toBe("3h");
    expect(shortAge("2026-12-25T11:59:30.000Z", NOW)).toBe("now");
    expect(shortAge(null, NOW)).toBe("");
  });
});

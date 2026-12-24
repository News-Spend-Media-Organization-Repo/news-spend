import { runInThisContext } from "node:vm";
import { formatEventDate, formatEventSpan } from "../eventDate";

// Jest hands tests a copy of `process.env`, so the timezone has to be set on
// the real one for `Date` and `Intl` to notice.
const realEnv: NodeJS.ProcessEnv = runInThisContext("process.env");
const originalZone = realEnv.TZ;

const SHOW = "2026-01-15T18:00:00Z";
const LAGOS = "Africa/Lagos";

describe("formatEventDate", () => {
  beforeAll(() => {
    realEnv.TZ = "America/New_York";
  });

  afterAll(() => {
    if (originalZone === undefined) {
      Reflect.deleteProperty(realEnv, "TZ");
    } else {
      realEnv.TZ = originalZone;
    }
  });

  it("runs with the phone in New York", () => {
    expect(new Date(SHOW).getHours()).toBe(13);
  });

  it.each([
    ["card", "Thu 15 Jan, 7:00 PM"],
    ["long", "Thursday 15 January, 7:00 PM"],
    ["time", "7:00 PM"],
    ["weekday", "Thu"],
    ["day", "15 Jan"],
  ] as const)("shows %s in the event's timezone", (style, expected) => {
    expect(formatEventDate(SHOW, LAGOS, style)).toBe(expected);
  });

  it("moves to the event's day when the phone is still on the one before", () => {
    expect(formatEventDate("2026-01-15T23:30:00Z", LAGOS, "card")).toBe(
      "Fri 16 Jan, 12:30 AM"
    );
  });

  it.each([
    ["no timezone", null],
    ["an unknown timezone", "Mars/Olympus_Mons"],
    ["an empty timezone", ""],
  ])("uses the phone's timezone for %s", (_name, timezone) => {
    expect(formatEventDate(SHOW, timezone, "card")).toBe("Thu 15 Jan, 1:00 PM");
    expect(formatEventDate(SHOW, timezone, "long")).toBe(
      "Thursday 15 January, 1:00 PM"
    );
  });

  it("reads a time without an offset as UTC", () => {
    expect(formatEventDate("2026-01-15T18:00:00", LAGOS, "time")).toBe(
      "7:00 PM"
    );
  });

  it.each([
    "",
    "soon",
    "2026-13-45T00:00:00Z",
  ])("returns null for the invalid date %p", (iso) => {
    expect(formatEventDate(iso, LAGOS, "card")).toBeNull();
    expect(formatEventDate(iso, null, "time")).toBeNull();
  });

  it("uses plain spaces, whatever the platform puts before AM and PM", () => {
    const formatter = new Intl.DateTimeFormat("en-US");
    Object.defineProperty(formatter, "format", { value: () => "7:00\u202FPM" });
    const build = jest
      .spyOn(Intl, "DateTimeFormat")
      .mockImplementation(() => formatter);

    // A timezone no other test uses, so no cached formatter is involved.
    expect(formatEventDate(SHOW, "Africa/Accra", "time")).toBe("7:00 PM");
    build.mockRestore();
  });
});

describe("formatEventSpan", () => {
  const FRIDAY = "2027-01-15T18:00:00Z";

  beforeAll(() => {
    realEnv.TZ = "America/New_York";
  });

  afterAll(() => {
    if (originalZone === undefined) {
      Reflect.deleteProperty(realEnv, "TZ");
    } else {
      realEnv.TZ = originalZone;
    }
  });

  it("gives the start date and time when the event ends the same day", () => {
    expect(formatEventSpan(FRIDAY, "2027-01-15T21:00:00Z", LAGOS)).toBe(
      "Fri 15 Jan, 7:00 PM"
    );
  });

  it("gives the start date when it ends before 6 AM the next day", () => {
    expect(formatEventSpan(FRIDAY, "2027-01-16T04:59:00Z", LAGOS)).toBe(
      "Fri 15 Jan, 7:00 PM"
    );
  });

  it("gives the start date when there is no end time", () => {
    expect(formatEventSpan(FRIDAY, null, LAGOS)).toBe("Fri 15 Jan, 7:00 PM");
  });

  it("shows both days with one month inside a month", () => {
    expect(
      formatEventSpan("2027-01-15T18:00:00Z", "2027-01-17T10:00:00Z", LAGOS)
    ).toBe("Fri 15 to Sun 17 Jan");
  });

  it("shows both months across a month boundary", () => {
    expect(
      formatEventSpan("2027-01-30T18:00:00Z", "2027-02-01T20:00:00Z", LAGOS)
    ).toBe("Sat 30 Jan to Mon 1 Feb");
  });

  it("starts a span when the next-day end reaches 6 AM", () => {
    expect(formatEventSpan(FRIDAY, "2027-01-16T05:00:00Z", LAGOS)).toBe(
      "Fri 15 to Sat 16 Jan"
    );
  });

  it("judges the same day in the event's timezone", () => {
    expect(
      formatEventSpan("2026-01-15T23:30:00Z", "2026-01-16T00:30:00Z", LAGOS)
    ).toBe("Fri 16 Jan, 12:30 AM");
  });

  it.each([
    "",
    "soon",
    "2026-13-45T00:00:00Z",
  ])("returns null for the invalid start %p", (iso) => {
    expect(formatEventSpan(iso, "2026-01-16T00:30:00Z", LAGOS)).toBeNull();
    expect(formatEventSpan(iso, null, LAGOS)).toBeNull();
  });

  it("falls back to the start for an invalid end", () => {
    expect(formatEventSpan(FRIDAY, "not-a-date", LAGOS)).toBe(
      "Fri 15 Jan, 7:00 PM"
    );
  });
});

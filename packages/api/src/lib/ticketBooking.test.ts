import { describe, expect, it } from "bun:test";

import { normalizeBookingPhone, splitBookingName } from "./ticketBooking";

describe("splitBookingName", () => {
  it("splits a first and last name", () => {
    expect(splitBookingName("Ada Obi")).toEqual({
      firstName: "Ada",
      lastName: "Obi",
    });
  });

  it("keeps every later word in the last name", () => {
    expect(splitBookingName("  Ada  Mary Obi ")).toEqual({
      firstName: "Ada",
      lastName: "Mary Obi",
    });
  });

  it("refuses a name with no last name", () => {
    expect(splitBookingName("Ada")).toBeNull();
    expect(splitBookingName("  ")).toBeNull();
    expect(splitBookingName("")).toBeNull();
  });

  it("refuses a part longer than Shows accepts", () => {
    const longest = "a".repeat(100);
    expect(splitBookingName(`${longest} ${longest}`)).not.toBeNull();
    expect(splitBookingName(`${longest}a Obi`)).toBeNull();
    expect(splitBookingName(`Ada ${longest}a`)).toBeNull();
  });
});

describe("normalizeBookingPhone", () => {
  it("turns a local Nigerian number into its international form", () => {
    expect(normalizeBookingPhone("0803 123 4567")).toBe("+2348031234567");
    expect(normalizeBookingPhone("08031234567")).toBe("+2348031234567");
    expect(normalizeBookingPhone("(0803) 123-4567")).toBe("+2348031234567");
  });

  it("accepts an international number with or without a plus", () => {
    expect(normalizeBookingPhone("+234 803 123 4567")).toBe("+2348031234567");
    expect(normalizeBookingPhone("2348031234567")).toBe("2348031234567");
    expect(normalizeBookingPhone("1234567")).toBe("1234567");
    expect(normalizeBookingPhone("+123456789012345")).toBe("+123456789012345");
  });

  it("refuses anything else", () => {
    for (const value of [
      "12345",
      "abc",
      "",
      "   ",
      "+1234567890123456",
      "0803123456x",
      "++2348031234567",
    ]) {
      expect(normalizeBookingPhone(value)).toBeNull();
    }
  });
});

import {
  fitToStock,
  formatPrice,
  initialQuantities,
  setQuantity,
  stockNotice,
  type TicketTier,
  ticketsLabel,
  tierAvailable,
  tierQuantityLimit,
  totalMinor,
} from "../selection";

const tier = (overrides: Partial<TicketTier> = {}): TicketTier => ({
  id: "regular",
  name: "Regular",
  priceMinor: 500_000,
  available: 10,
  soldOut: false,
  ...overrides,
});

const vip = (overrides: Partial<TicketTier> = {}) =>
  tier({ id: "vip", name: "VIP", priceMinor: 1_500_000, ...overrides });

describe("moved helpers", () => {
  it("keep their behaviour", () => {
    expect(tierQuantityLimit(tier())).toBe(4);
    expect(tierQuantityLimit(tier({ available: 3 }))).toBe(3);
    expect(tierQuantityLimit(tier({ available: null }))).toBe(4);
    expect(tierAvailable(tier({ available: 0 }))).toBe(false);
    expect(tierAvailable(tier({ soldOut: true }))).toBe(false);
    expect(tierAvailable(tier({ available: null }))).toBe(true);
    expect(formatPrice(0)).toBe("Free");
    expect(formatPrice(500_000)).toBe("₦5,000");
  });
});

describe("initialQuantities", () => {
  it("starts a single ticket type at one", () => {
    expect(initialQuantities([tier()])).toEqual({ regular: 1 });
  });

  it("chooses nothing for a sold out type, several types or none", () => {
    expect(initialQuantities([tier({ soldOut: true })])).toEqual({});
    expect(initialQuantities([tier(), vip()])).toEqual({});
    expect(initialQuantities([tier(), vip({ soldOut: true })])).toEqual({});
    expect(initialQuantities([])).toEqual({});
  });
});

describe("setQuantity", () => {
  it("sets one type and leaves the others and the original alone", () => {
    const before = { vip: 1 };
    expect(setQuantity(before, tier(), 2)).toEqual({ vip: 1, regular: 2 });
    expect(before).toEqual({ vip: 1 });
  });

  it("stops at four, or at what is left", () => {
    expect(setQuantity({}, tier(), 9)).toEqual({ regular: 4 });
    expect(setQuantity({}, tier({ available: 2 }), 3)).toEqual({ regular: 2 });
  });

  it("drops a type at zero instead of storing it", () => {
    expect(setQuantity({ regular: 1, vip: 1 }, tier(), 0)).toEqual({ vip: 1 });
    expect(setQuantity({ regular: 1 }, tier(), -1)).toEqual({});
  });

  it("never adds a sold out type", () => {
    expect(
      setQuantity({}, tier({ soldOut: true, available: null }), 1)
    ).toEqual({});
  });
});

describe("fitToStock", () => {
  it("names a type cut from 3 to 0 and keeps one that still fits", () => {
    expect(
      fitToStock({ regular: 3, vip: 1 }, [tier({ available: 0 }), vip()])
    ).toEqual({ quantities: { vip: 1 }, removed: ["Regular"] });
  });

  it("clears a type with too few left rather than choosing a new number", () => {
    expect(fitToStock({ regular: 3 }, [tier({ available: 2 })])).toEqual({
      quantities: {},
      removed: ["Regular"],
    });
  });

  it("clears a type that is not sold for this date, or has no name", () => {
    expect(
      fitToStock({ regular: 1, vip: 1 }, [vip({ name: null, soldOut: true })])
    ).toEqual({ quantities: {}, removed: ["Ticket", "Ticket"] });
  });

  it("changes nothing when everything fits", () => {
    expect(fitToStock({ regular: 2 }, [tier({ available: 2 })])).toEqual({
      quantities: { regular: 2 },
      removed: [],
    });
  });
});

describe("stockNotice", () => {
  it("says each reason in the buyer's words", () => {
    expect(
      stockNotice(
        { regular: 2, vip: 3, table: 1, gone: 1 },
        [
          tier({ available: 0 }),
          vip({ available: 2 }),
          tier({ id: "other", name: "Other" }),
        ],
        { table: "Table" },
        "Friday"
      )
    ).toBe(
      "Regular just sold out for Friday. Only 2 VIP left for Friday. Table isn't available for Friday. A ticket you chose isn't available for Friday"
    );
  });

  it("is empty when everything fits", () => {
    expect(stockNotice({ regular: 1 }, [tier()], {}, "Friday")).toBeNull();
  });
});

describe("totalMinor", () => {
  it("adds up every chosen type", () => {
    expect(totalMinor({ regular: 2, vip: 1 }, [tier(), vip()])).toBe(2_500_000);
    expect(totalMinor({}, [tier()])).toBe(0);
  });
});

describe("ticketsLabel", () => {
  it("lists each type", () => {
    expect(
      ticketsLabel([
        { name: "Regular", quantity: 2 },
        { name: "VIP", quantity: 1 },
      ])
    ).toBe("2 × Regular, 1 × VIP");
  });

  it("calls a type without a name a ticket", () => {
    expect(ticketsLabel([{ name: null, quantity: 2 }])).toBe("2 × Ticket");
  });

  it("is empty when nothing is chosen", () => {
    expect(ticketsLabel([])).toBe("");
  });
});

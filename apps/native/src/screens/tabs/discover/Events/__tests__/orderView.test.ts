import { formatEventDate } from "../eventDate";
import { type Order, orderView, supportReference } from "../orderView";

const NOW = new Date("2026-12-23T18:00:00.000Z").getTime();
const PAY_BY = "2026-12-23T18:42:00.000Z";

const BASE: Order = {
  reference: "a1b2c3",
  orderReference: null,
  state: "pending",
  paymentStage: "unpaid",
  payBy: PAY_BY,
  eventId: "evt-1",
  eventName: "Lagos Live",
  eventCancelled: false,
  venue: "Eko Centre",
  address: null,
  imageUrl: null,
  endsAt: null,
  // Not the phone's: the payment deadline must ignore it.
  timezone: "Asia/Tokyo",
  sessionId: "sess-1",
  sessionAt: "2027-01-15T18:00:00.000Z",
  items: [
    { type: "tier-1", name: "Regular", quantity: 2, unitPriceMinor: 500_000 },
  ],
  amountMinor: 1_000_000,
  currency: "NGN",
  refundedMinor: 0,
  pointsAwarded: 0,
  pointsReversed: 0,
  createdAt: "2026-12-23T17:42:00.000Z",
  resumeCheckout: null,
};

// The API only pairs a payment stage with a pending order; a test may not.
const order = (overrides: Partial<Order> = {}) =>
  ({ ...BASE, ...overrides }) as Order;

const CLAIMS_NO_PAYMENT = /no payment was taken/i;
const NOT_HELD = "Tickets aren't held for you until you pay.";

const NOT_COMPLETED = {
  title: "This order wasn't completed",
  body: "No tickets were issued. If money left your account, contact us with reference a1b2c3 before trying again.",
  muted: true,
  primary: "tryAgain",
  secondary: "contactSupport",
};

const REFUNDED = {
  title: "Refunded ₦10,000",
  body: "These tickets are no longer valid.",
  muted: true,
  primary: "receipt",
  secondary: null,
};

const EVENT_CANCELLED = {
  title: "Event cancelled",
  body: "If money left your account, contact us with reference a1b2c3.",
  muted: true,
  primary: "contactSupport",
  secondary: null,
};

const BUYING = ["continuePayment", "changeTickets", "tryAgain"];

/** Every order the API could describe, however unlikely. */
const everyOrder = (eventCancelled: boolean) =>
  (
    ["pending", "paid", "expired", "cancelled", "refunded", "failed"] as const
  ).flatMap((state) =>
    (["unpaid", "checking", null] as const).flatMap((paymentStage) =>
      [0, 40, 500_000, 1_000_000].map((refundedMinor) =>
        order({ state, paymentStage, eventCancelled, refundedMinor })
      )
    )
  );

describe("orderView", () => {
  beforeEach(() => {
    jest.spyOn(Date, "now").mockReturnValue(NOW);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("says until when an unpaid order can be finished, on the phone's clock", () => {
    const time = formatEventDate(PAY_BY, null, "time");
    expect(time).not.toBeNull();
    expect(orderView(order())).toEqual({
      title: "Not paid yet",
      body: `You can finish until ${time}. ${NOT_HELD}`,
      muted: true,
      primary: "continuePayment",
      secondary: "changeTickets",
    });
  });

  it.each([
    ["missing", null],
    ["already past", "2026-12-23T17:59:59.000Z"],
    ["unreadable", "soon"],
  ])("leaves the time out when it is %s", (_name, payBy) => {
    expect(orderView(order({ payBy })).body).toBe(NOT_HELD);
  });

  it("asks a buyer whose payment is being checked not to pay again", () => {
    const checking = {
      title: "Shows is checking your payment",
      body: "Bank transfers can take longer. If you've paid, please don't pay again. We'll notify you when it's confirmed. You can find this order in My tickets.",
      muted: true,
      primary: "myTickets",
      secondary: "continuePayment",
    };
    expect(orderView(order({ paymentStage: "checking" }))).toEqual(checking);
    // Only Shows can say an order is unpaid.
    expect(orderView(order({ paymentStage: null }))).toEqual(checking);
  });

  it("confirms a paid order and offers its receipt", () => {
    expect(orderView(order({ state: "paid", paymentStage: null }))).toEqual({
      title: "Your tickets are confirmed",
      body: null,
      muted: false,
      primary: "receipt",
      secondary: null,
    });
  });

  it("keeps a partly refunded order a ticket", () => {
    const view = orderView(order({ state: "paid", refundedMinor: 500_000 }));
    expect(view.body).toBe("₦5,000 refunded");
    expect(view.muted).toBe(false);
  });

  it.each([
    "expired",
    "failed",
    "cancelled",
  ] as const)("gives the reference for an order that ended %s", (state) => {
    expect(orderView(order({ state }))).toEqual(NOT_COMPLETED);
  });

  it.each([
    "cancelled",
    "expired",
    "failed",
  ] as const)("says the event is off for an order that ended %s, and mentions only a real refund", (state) => {
    const calledOff = { state, eventCancelled: true };
    expect(orderView(order(calledOff))).toEqual(EVENT_CANCELLED);
    expect(
      orderView(order({ ...calledOff, refundedMinor: 1_000_000 }))
    ).toEqual({
      ...EVENT_CANCELLED,
      body: "Refunded ₦10,000.",
      primary: "receipt",
    });
  });

  it("never offers tickets for a cancelled event", () => {
    for (const each of everyOrder(true)) {
      const { primary, secondary } = orderView(each);
      expect(BUYING).not.toContain(primary);
      expect(BUYING).not.toContain(secondary);
    }
  });

  it.each([
    [500_050, "₦5,000.50"],
    [40, "₦0.40"],
    [123_405, "₦1,234.05"],
    [500_000, "₦5,000"],
  ])("shows a refund of %d kobo to the kobo", (refundedMinor, amount) => {
    expect(orderView(order({ state: "refunded", refundedMinor })).title).toBe(
      `Refunded ${amount}`
    );
    expect(orderView(order({ state: "paid", refundedMinor })).body).toBe(
      `${amount} refunded`
    );
    expect(
      orderView(
        order({ state: "cancelled", eventCancelled: true, refundedMinor })
      ).body
    ).toBe(`Refunded ${amount}.`);
  });

  it("shows a refunded order as refunded", () => {
    const refunded = { state: "refunded", refundedMinor: 1_000_000 } as const;
    expect(orderView(order(refunded))).toEqual(REFUNDED);
    expect(orderView(order({ ...refunded, refundedMinor: 0 })).title).toBe(
      "Refunded"
    );
  });

  it.each([
    "cancelled",
    "expired",
    "failed",
  ] as const)("shows a refunded order stored as %s as refunded", (state) => {
    expect(orderView(order({ state, refundedMinor: 1_000_000 }))).toEqual(
      REFUNDED
    );
  });

  it("never asks for payment once the event is called off", () => {
    expect(orderView(order({ eventCancelled: true }))).toEqual(EVENT_CANCELLED);

    const checking = orderView(
      order({ eventCancelled: true, paymentStage: "checking" })
    );
    expect(checking.title).toBe("Shows is checking your payment");
    expect(checking.secondary).toBeNull();
  });

  it.each([
    [40, "₦0.40"],
    [500_000, "₦5,000"],
    [1_000_000, "₦10,000"],
  ])("mentions a refund of %d kobo in every state that has one", (refundedMinor, amount) => {
    for (const each of [...everyOrder(false), ...everyOrder(true)]) {
      if (each.refundedMinor !== refundedMinor) {
        continue;
      }
      const { title, body } = orderView(each);
      expect(`${title} ${body}`).toContain(amount);
    }
  });

  it("never claims that no payment was taken", () => {
    for (const each of [...everyOrder(true), ...everyOrder(false)]) {
      const { title, body } = orderView(each);
      expect(`${title} ${body}`).not.toMatch(CLAIMS_NO_PAYMENT);
    }
  });
});

describe("supportReference", () => {
  it("gives the number Shows uses, and ours until there is one", () => {
    expect(
      supportReference({ reference: "a1b2c3", orderReference: "321798098047" })
    ).toBe("321798098047");
    expect(
      supportReference({ reference: "a1b2c3", orderReference: null })
    ).toBe("a1b2c3");
  });
});

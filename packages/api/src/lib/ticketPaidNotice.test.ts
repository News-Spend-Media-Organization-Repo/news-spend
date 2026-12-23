import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { createHmac } from "node:crypto";
import { call } from "@orpc/server";

const sendMock = mock((_message: Record<string, unknown>) => Promise.resolve());
mock.module("@news-spend-media/payload/lib/send-notification", () => ({
  sendNotification: sendMock,
}));

import { resolveNotificationUrl } from "@news-spend-media/payload/lib/notification-link";
import { reconcileTicketOrders } from "../jobs/ticketOrders";
import { eventsRouter } from "../router/events";
import { applyEvent, showsWebhookHandler } from "../router/events/webhook";
import { createFakePayload, mockContext } from "../test-utils";
import type { ShowsConfig } from "./shows/config";
import { notifyTicketPaid } from "./ticketPaidNotice";

const SECRET = Buffer.alloc(32, 7).toString("base64url");
const KEY_ID = "key_test_1";
const REFERENCE = "ref/1?x";
const MINUTES_AGO = () => new Date(Date.now() - 5 * 60_000).toISOString();

function order(overrides: Record<string, unknown> = {}) {
  return {
    id: "order-1",
    user: "user-1",
    reference: REFERENCE,
    state: "pending",
    eventId: "event-1",
    eventName: "Lagos Live",
    amountMinor: 850_000,
    refundedMinor: 0,
    pointsAwarded: 0,
    pointsReversed: 0,
    createdAt: MINUTES_AGO(),
    ...overrides,
  };
}

function payloadWith(
  overrides: Record<string, unknown> = {},
  tokens: Record<string, unknown>[] = [
    { id: "token-1", user: "user-1", token: "ExponentPushToken[a]" },
    { id: "token-2", user: "user-2", token: "ExponentPushToken[b]" },
  ]
) {
  return createFakePayload({
    collections: {
      "ticket-orders": [order(overrides)],
      "push-tokens": tokens,
    },
  });
}

/** Shows answering with a committed, confirmed order. */
function shows(orderOverrides: Record<string, unknown> = {}): ShowsConfig {
  return {
    credential: "test-credential",
    origin: "https://cms.newsspend.com",
    returnUrl: "https://cms.newsspend.com/events/return",
    baseUrl: "https://shows.test",
    fetchImpl: ((input: Parameters<typeof fetch>[0]) =>
      Promise.resolve(
        Response.json({
          data: String(input).includes("/orders/")
            ? {
                reference: "ord_1",
                purchase: REFERENCE,
                payment_state: "confirmed",
                refund_state: null,
                currency: "NGN",
                scale: 2,
                total_minor: "850000",
                refunded_minor: "0",
                ...orderOverrides,
              }
            : {
                reference: REFERENCE,
                state: "confirmed",
                order_reference: "ord_1",
              },
        })
      )) as typeof fetch,
  };
}

/** A signed `order.transitioned` delivery through the real handler. */
function deliver(
  payload: ReturnType<typeof createFakePayload>,
  config = shows()
) {
  const body = JSON.stringify({
    id: "evt_1",
    type: "order.transitioned",
    data: { purchase: REFERENCE },
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const digest = createHmac("sha256", Buffer.from(SECRET, "base64url"))
    .update(`v1.${timestamp}.${KEY_ID}.${body}`, "utf-8")
    .digest("hex");
  return showsWebhookHandler(
    new Request("http://x/api/events/shows", {
      method: "POST",
      headers: {
        "Shows-Webhook-Timestamp": timestamp,
        "Shows-Webhook-Key-Id": KEY_ID,
        "Shows-Webhook-Signature": `v1=${digest}`,
      },
      body,
    }),
    (event) => applyEvent(event, payload as never, config)
  );
}

/** The send is not awaited by its callers, so let it run. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

const state = (payload: ReturnType<typeof createFakePayload>) =>
  payload.docs("ticket-orders")[0]?.state;

const saved = {
  SHOWS_WEBHOOK_SECRET: process.env.SHOWS_WEBHOOK_SECRET,
  SHOWS_ENV: process.env.SHOWS_ENV,
  SHOWS_PROJECT_ID: process.env.SHOWS_PROJECT_ID,
};

beforeEach(() => {
  sendMock.mockReset();
  sendMock.mockImplementation(() => Promise.resolve());
  process.env.SHOWS_WEBHOOK_SECRET = SECRET;
  delete process.env.SHOWS_ENV;
  delete process.env.SHOWS_PROJECT_ID;
});

afterEach(() => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
});

describe("payment confirmed push", () => {
  it("is sent once when the webhook moves a pending order to paid", async () => {
    const payload = payloadWith();

    expect((await deliver(payload)).status).toBe(200);
    await settled();

    expect(state(payload)).toBe("paid");
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock.mock.calls[0]?.[0]).toEqual({
      pushTokens: [expect.objectContaining({ id: "token-1" })],
      title: "Your tickets are confirmed",
      body: "Lagos Live: open your ticket in NewsSpend.",
      data: { url: "events/order/ref%2F1%3Fx" },
      publish: true,
    });
  });

  // The collection refuses to publish a destination it does not know.
  it("links to a destination the notifications collection accepts", () => {
    expect(resolveNotificationUrl({ url: "events/order/ref%2F1%3Fx" })).toEqual(
      { url: "events/order/ref%2F1%3Fx" }
    );
  });

  it("is not repeated by the same webhook", async () => {
    const payload = payloadWith();

    await deliver(payload);
    await deliver(payload);
    await settled();

    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it("is sent once when the webhook and the job settle together", async () => {
    const payload = payloadWith();

    await Promise.all([
      deliver(payload),
      reconcileTicketOrders(payload as never, { shows: shows() }),
    ]);
    await settled();

    expect(state(payload)).toBe("paid");
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it("is sent once when the job finds an expired order paid", async () => {
    const payload = payloadWith({ state: "expired" });

    await reconcileTicketOrders(payload as never, { shows: shows() });
    await reconcileTicketOrders(payload as never, { shows: shows() });
    await settled();

    expect(state(payload)).toBe("paid");
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  for (const before of ["paid", "failed", "refunded"]) {
    it(`is not sent for an order already ${before}`, async () => {
      const payload = payloadWith({ state: before });

      await deliver(payload);
      await settled();

      expect(sendMock).not.toHaveBeenCalled();
    });
  }

  it("is not sent when Shows says the purchase expired", async () => {
    const payload = payloadWith();

    await deliver(payload, shows({ payment_state: "expired" }));
    await settled();

    expect(state(payload)).toBe("expired");
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("is not sent for a paid order of a called-off event", async () => {
    const payload = payloadWith({ eventCancelledAt: MINUTES_AGO() });

    await deliver(payload);
    await settled();

    expect(state(payload)).toBe("cancelled");
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("is not sent for an order already fully refunded", async () => {
    const payload = payloadWith();

    await deliver(payload, shows({ refunded_minor: "850000" }));
    await settled();

    expect(state(payload)).toBe("refunded");
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("is not sent when the buyer's own order screen sees the payment", async () => {
    const payload = payloadWith();

    const result = await call(
      eventsRouter.order,
      { reference: REFERENCE },
      {
        context: {
          ...mockContext({
            user: { id: "user-1", isAnonymous: false } as never,
            payload,
          }),
          shows: shows(),
        },
      }
    );
    await settled();

    expect(result.state).toBe("paid");
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("does not undo the payment when the send throws", async () => {
    sendMock.mockImplementation(() => Promise.reject(new Error("down")));
    const payload = payloadWith();

    expect((await deliver(payload)).status).toBe(200);
    await settled();

    expect(state(payload)).toBe("paid");
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it("does not hold up the webhook's answer", async () => {
    sendMock.mockImplementation(() => new Promise<void>(() => undefined));
    const payload = payloadWith();

    expect((await deliver(payload)).status).toBe(200);
    await settled();

    expect(sendMock).toHaveBeenCalledTimes(1);
  });
});

describe("notifyTicketPaid", () => {
  it("leaves out a missing event name", async () => {
    await notifyTicketPaid(
      payloadWith() as never,
      order({ eventName: null }) as never
    );

    expect(sendMock.mock.calls[0]?.[0]).toMatchObject({
      body: "Open your ticket in NewsSpend.",
    });
  });

  it("does nothing for a buyer with no push token", async () => {
    await notifyTicketPaid(payloadWith({}, []) as never, order() as never);

    expect(sendMock).not.toHaveBeenCalled();
  });

  it("logs the error's name only, never its message", async () => {
    sendMock.mockImplementation(() =>
      Promise.reject(new Error("buyer@example.com"))
    );
    const warn = console.warn;
    const logged: unknown[] = [];
    console.warn = (...args: unknown[]) => {
      logged.push(args);
    };
    try {
      await notifyTicketPaid(payloadWith() as never, order() as never);
    } finally {
      console.warn = warn;
    }

    expect(logged).toHaveLength(1);
    expect(JSON.stringify(logged)).not.toContain("buyer@example.com");
  });
});

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  setSystemTime,
} from "bun:test";
import { createHmac } from "node:crypto";

import type { ShowsConfig } from "../../lib/shows/config";
import {
  createFakePayload,
  databaseError,
  quotedBuyerData,
} from "../../test-utils";
import { applyEvent, showsWebhookHandler } from "./webhook";

/**
 * Shows' webhook entrypoint. Status codes are a retry protocol: 2xx for
 * anything we have finished dealing with (including "not something we act
 * on"), 401 only for a bad signature, 405 for the wrong method, 503 when the
 * secret is missing or Shows cannot be read yet, and 5xx only for a fault on
 * our side.
 *
 * Every request here is signed from a fixed secret and a fixed timestamp, so
 * the window is exercised without sleeping.
 */

const SECRET = Buffer.alloc(32, 11).toString("base64url");
const KEY_ID = "key_test_1";
const ENDPOINT = "http://x/api/events/shows";
const PURCHASE = "purchase_1";

function currentTimestamp(): string {
  return String(Math.floor(Date.now() / 1000));
}

function envelope(overrides: Record<string, unknown> = {}) {
  return {
    id: "evt_1",
    type: "order.transitioned",
    schema_version: "1",
    environment: "sandbox",
    project: "proj_test",
    occurred_at: "2026-11-17T12:00:00Z",
    aggregate: { type: "order", reference: "ord_1", version: "2" },
    data: {
      purchase: PURCHASE,
      entity: "order",
      dimension: "payment",
      previous_state: "pending",
      state: "confirmed",
    },
    ...overrides,
  };
}

function sign(rawBody: string, timestamp = currentTimestamp()) {
  const digest = createHmac("sha256", Buffer.from(SECRET, "base64url"))
    .update(`v1.${timestamp}.${KEY_ID}.${rawBody}`, "utf-8")
    .digest("hex");
  return `v1=${digest}`;
}

function request({
  body = envelope(),
  raw,
  method = "POST",
  timestamp = currentTimestamp(),
  keyId = KEY_ID,
  signature,
  test = false,
}: {
  body?: unknown;
  raw?: string;
  method?: string;
  timestamp?: string;
  keyId?: string | null;
  signature?: string | null;
  test?: boolean;
} = {}): Request {
  const rawBody = raw ?? JSON.stringify(body);
  const result = new Headers({ "Content-Type": "application/json" });
  result.set("Shows-Webhook-Timestamp", timestamp);
  if (keyId !== null) {
    result.set("Shows-Webhook-Key-Id", keyId);
  }
  if (test) {
    result.set("Shows-Webhook-Test", "true");
  }
  const value = signature === undefined ? sign(rawBody, timestamp) : signature;
  if (value !== null) {
    result.set("Shows-Webhook-Signature", value);
  }

  return new Request(ENDPOINT, {
    method,
    headers: result,
    ...(method === "POST" ? { body: rawBody } : {}),
  });
}

type Reply = { status?: number; body?: unknown; throws?: unknown };

/** A Shows config answering purchase and order reads from canned replies. */
function fakeShows(replies: { purchase?: Reply; order?: Reply } = {}): {
  config: ShowsConfig;
  calls: string[];
} {
  const calls: string[] = [];
  const purchase = replies.purchase ?? {
    body: {
      data: {
        reference: PURCHASE,
        state: "confirmed",
        order_reference: "ord_1",
      },
    },
  };
  const order = replies.order ?? {
    body: {
      data: {
        reference: "ord_1",
        purchase: PURCHASE,
        payment_state: "confirmed",
        refund_state: null,
        currency: "NGN",
        scale: 2,
        total_minor: "850000",
        refunded_minor: "0",
      },
    },
  };

  const fetchImpl = ((input: Parameters<typeof fetch>[0]) => {
    const url = String(input);
    calls.push(url);
    const reply = url.includes("/orders/") ? order : purchase;
    if (reply.throws) {
      throw reply.throws;
    }
    return Response.json(reply.body ?? {}, { status: reply.status ?? 200 });
  }) as unknown as typeof fetch;

  return {
    calls,
    config: {
      credential: "test-credential",
      origin: "https://cms.newspend.com",
      returnUrl: "https://cms.newspend.com/events/return",
      baseUrl: "https://shows.test",
      fetchImpl,
    },
  };
}

function paidPayload() {
  return createFakePayload({
    collections: {
      "ticket-orders": [
        {
          id: "order-1",
          user: "user-1",
          reference: PURCHASE,
          state: "pending",
          eventId: "event-1",
          eventName: "Lagos Live",
          amountMinor: 850_000,
          refundedMinor: 0,
          pointsAwarded: 0,
          createdAt: new Date().toISOString(),
        },
      ],
    },
  });
}

const savedSecret = process.env.SHOWS_WEBHOOK_SECRET;
const savedEnvironment = process.env.SHOWS_ENV;
const savedProject = process.env.SHOWS_PROJECT_ID;

function restore(name: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

beforeEach(() => {
  process.env.SHOWS_WEBHOOK_SECRET = SECRET;
  // The environment/project guard is asserted below, so start from unset.
  delete process.env.SHOWS_ENV;
  delete process.env.SHOWS_PROJECT_ID;
});

afterEach(() => {
  restore("SHOWS_WEBHOOK_SECRET", savedSecret);
  restore("SHOWS_ENV", savedEnvironment);
  restore("SHOWS_PROJECT_ID", savedProject);
});

describe("showsWebhookHandler", () => {
  it("answers 503 when the secret is not configured", async () => {
    delete process.env.SHOWS_WEBHOOK_SECRET;

    let applied = 0;
    const response = await showsWebhookHandler(request(), () => {
      applied += 1;
      return "ignored";
    });

    expect(response.status).toBe(503);
    expect(applied).toBe(0);
  });

  it("refuses anything but POST", async () => {
    let applied = 0;
    const response = await showsWebhookHandler(
      request({ method: "GET" }),
      () => {
        applied += 1;
        return "ignored";
      }
    );

    expect(response.status).toBe(405);
    expect(applied).toBe(0);
  });

  it("rejects a forged signature with 401 before applying anything", async () => {
    let applied = 0;
    const response = await showsWebhookHandler(
      request({ signature: `v1=${"a".repeat(64)}` }),
      () => {
        applied += 1;
        return "ignored";
      }
    );

    expect(response.status).toBe(401);
    expect(applied).toBe(0);
  });

  it("rejects a missing signature with 401 before applying anything", async () => {
    let applied = 0;
    const response = await showsWebhookHandler(
      request({ signature: null }),
      () => {
        applied += 1;
        return "ignored";
      }
    );

    expect(response.status).toBe(401);
    expect(applied).toBe(0);
  });

  it("answers 401 for a signed body with the wrong secret", async () => {
    let applied = 0;
    // A plausible-looking but differently keyed signature.
    const other = Buffer.alloc(32, 12).toString("base64url");
    const timestamp = currentTimestamp();
    const digest = createHmac("sha256", Buffer.from(other, "base64url"))
      .update(
        `v1.${timestamp}.${KEY_ID}.${JSON.stringify(envelope())}`,
        "utf-8"
      )
      .digest("hex");

    const response = await showsWebhookHandler(
      request({ timestamp, signature: `v1=${digest}` }),
      () => {
        applied += 1;
        return "ignored";
      }
    );

    expect(response.status).toBe(401);
    expect(applied).toBe(0);
  });

  it("asks for a retry on a stale but genuine signature", async () => {
    const timestamp = String(Math.floor(Date.now() / 1000) - 301);
    let applied = 0;
    const response = await showsWebhookHandler(request({ timestamp }), () => {
      applied += 1;
      return "ignored";
    });

    expect(response.status).toBe(503);
    expect(applied).toBe(0);
  });

  it("rejects an oversized body with 413 before verifying", async () => {
    const raw = JSON.stringify(
      envelope({ data: { pad: "x".repeat(1024 * 1024) } })
    );
    let applied = 0;
    const response = await showsWebhookHandler(request({ raw }), () => {
      applied += 1;
      return "ignored";
    });

    expect(response.status).toBe(413);
    expect(applied).toBe(0);
  });

  it("acknowledges webhook.test without applying anything", async () => {
    let applied = 0;
    const response = await showsWebhookHandler(
      request({ body: envelope({ type: "webhook.test", data: null }) }),
      () => {
        applied += 1;
        return "ignored";
      }
    );

    expect(response.status).toBe(200);
    expect(applied).toBe(0);
    await expect(response.json()).resolves.toMatchObject({
      acknowledged: true,
    });
  });

  it("acknowledges a synthetic send without applying anything", async () => {
    let applied = 0;
    const response = await showsWebhookHandler(request({ test: true }), () => {
      applied += 1;
      return "ignored";
    });

    expect(response.status).toBe(200);
    expect(applied).toBe(0);
    await expect(response.json()).resolves.toMatchObject({
      acknowledged: true,
    });
  });

  it("ignores an event from another environment or project", async () => {
    process.env.SHOWS_ENV = "live";
    process.env.SHOWS_PROJECT_ID = "proj_live";

    let applied = 0;
    const apply = () => {
      applied += 1;
      return "applied" as const;
    };

    const wrongEnvironment = await showsWebhookHandler(
      request({ body: envelope({ environment: "sandbox" }) }),
      apply
    );
    const wrongProject = await showsWebhookHandler(
      request({ body: envelope({ project: "proj_other" }) }),
      apply
    );
    const ours = await showsWebhookHandler(
      request({
        body: envelope({ environment: "live", project: "proj_live" }),
      }),
      apply
    );

    expect(wrongEnvironment.status).toBe(200);
    expect(wrongProject.status).toBe(200);
    expect(applied).toBe(1);
    expect(ours.status).toBe(200);

    delete process.env.SHOWS_ENV;
    delete process.env.SHOWS_PROJECT_ID;
  });

  it("acknowledges a signed body that is not JSON", async () => {
    // Verification happens on the raw text, before parsing: a correctly signed
    // request whose bytes are not JSON must not throw or be refused as forged.
    let applied = 0;
    const raw = "{not json";

    const response = await showsWebhookHandler(
      request({ raw, signature: sign(raw) }),
      () => {
        applied += 1;
        return "ignored";
      }
    );

    expect(response.status).toBe(200);
    expect(applied).toBe(0);
    await expect(response.json()).resolves.toMatchObject({
      acknowledged: true,
    });
  });

  it("acknowledges signed JSON that is not an envelope", async () => {
    let applied = 0;
    const response = await showsWebhookHandler(
      request({ body: [1, 2, 3] }),
      () => {
        applied += 1;
        return "ignored";
      }
    );

    expect(response.status).toBe(200);
    expect(applied).toBe(0);
  });

  it("passes a parsed envelope to the effect seam", async () => {
    const seen: unknown[] = [];
    const response = await showsWebhookHandler(request(), (event) => {
      seen.push(event);
      return "ignored";
    });

    expect(response.status).toBe(200);
    expect(seen).toEqual([envelope()]);
    await expect(response.json()).resolves.toMatchObject({
      result: "ignored",
    });
  });

  it("acknowledges an unknown event type", async () => {
    const response = await showsWebhookHandler(
      request({ body: envelope({ type: "event.something_new" }) }),
      () => "ignored"
    );

    expect(response.status).toBe(200);
  });

  it("asks for a retry when the effect cannot be applied yet", async () => {
    const response = await showsWebhookHandler(request(), () => "failed");

    expect(response.status).toBe(503);
  });

  it("answers 500 when the effect fails, and logs only the error's code", async () => {
    const original = console.error;
    const logged: unknown[][] = [];
    console.error = (...args: unknown[]) => {
      logged.push(args);
    };

    try {
      const response = await showsWebhookHandler(request(), () => {
        throw databaseError();
      });

      expect(response.status).toBe(500);
      expect(logged).toHaveLength(1);
      expect(logged[0]?.[1]).toMatchObject({ error: { code: "40001" } });
      expect(quotedBuyerData(logged)).toEqual([]);
    } finally {
      console.error = original;
    }
  });

  it("logs only the event id and type", async () => {
    const original = console.info;
    const calls: unknown[][] = [];
    console.info = (...args: unknown[]) => {
      calls.push(args);
    };
    const raw = JSON.stringify(envelope());
    const signature = sign(raw);

    try {
      const response = await showsWebhookHandler(
        request({ raw, signature }),
        () => "ignored"
      );

      expect(response.status).toBe(200);
      const meta = calls.at(-1)?.[1] as Record<string, unknown> | undefined;
      expect(Object.keys(meta ?? {}).sort()).toEqual(["id", "type"]);
      // The body and the signature must never reach a log line.
      for (const call of calls) {
        const serialized = JSON.stringify(call);
        expect(serialized).not.toContain(raw);
        expect(serialized).not.toContain(signature);
      }
    } finally {
      console.info = original;
    }
  });
});

describe("applyEvent", () => {
  it("settles a paid order from the order read and awards points once", async () => {
    const payload = paidPayload();
    const { config, calls } = fakeShows();

    await expect(
      applyEvent(envelope() as never, payload as never, config)
    ).resolves.toBe("applied");
    await expect(
      applyEvent(envelope() as never, payload as never, config)
    ).resolves.toBe("applied");

    expect(calls).toHaveLength(4);
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "paid",
      amountMinor: 850_000,
      orderReference: "ord_1",
      pointsAwarded: 250,
    });
    expect(
      payload.docs("activities").filter((row) => row.action === "eventTicket")
    ).toHaveLength(1);
  });

  it("reads the purchase only while no order is committed", async () => {
    const payload = paidPayload();
    const { config, calls } = fakeShows({
      purchase: {
        body: {
          data: {
            reference: PURCHASE,
            state: "payment_pending",
            order_reference: null,
          },
        },
      },
    });

    await expect(
      applyEvent(envelope() as never, payload as never, config)
    ).resolves.toBe("ignored");

    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain(`/purchases/${PURCHASE}`);
    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "pending",
      lastSyncedAt: expect.any(String),
    });
  });

  it("asks Shows to retry when it cannot be reached", async () => {
    const payload = paidPayload();
    const { config } = fakeShows({
      purchase: { throws: new Error("Shows is down") },
    });

    await expect(
      applyEvent(envelope() as never, payload as never, config)
    ).resolves.toBe("failed");
    expect(payload.docs("ticket-orders")[0]?.state).toBe("pending");
  });

  it("acknowledges a purchase this app does not know", async () => {
    const payload = createFakePayload();

    await expect(
      applyEvent(envelope() as never, payload as never, fakeShows().config)
    ).resolves.toBe("ignored");
  });

  it("expires a pending purchase", async () => {
    const payload = paidPayload();

    await expect(
      applyEvent(
        envelope({
          type: "purchase.expired",
          aggregate: { type: "purchase", reference: PURCHASE },
          data: { purchase: PURCHASE, state: "expired" },
        }) as never,
        payload as never,
        fakeShows().config
      )
    ).resolves.toBe("applied");
    expect(payload.docs("ticket-orders")[0]?.state).toBe("expired");
  });

  it("expires only pending orders", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [
          {
            id: "order-1",
            user: "user-1",
            reference: PURCHASE,
            state: "paid",
            amountMinor: 850_000,
            refundedMinor: 0,
            pointsAwarded: 0,
          },
        ],
      },
    });

    const result = await applyEvent(
      envelope({
        type: "purchase.expired",
        aggregate: { type: "purchase", reference: PURCHASE },
        data: { purchase: PURCHASE, state: "expired" },
      }) as never,
      payload as never,
      fakeShows().config
    );

    expect(result).toBe("ignored");
    expect(payload.docs("ticket-orders")[0]?.state).toBe("paid");
  });

  it("records and reverses a refund from the order read", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [
          {
            id: "order-1",
            user: "user-1",
            reference: PURCHASE,
            state: "paid",
            eventId: "event-1",
            eventName: "Lagos Live",
            amountMinor: 850_000,
            refundedMinor: 0,
            pointsAwarded: 250,
            pointsReversed: 0,
          },
        ],
      },
    });
    const { config } = fakeShows({
      order: {
        body: {
          data: {
            reference: "ord_1",
            purchase: PURCHASE,
            payment_state: "confirmed",
            refund_state: "completed",
            currency: "NGN",
            scale: 2,
            total_minor: "850000",
            refunded_minor: "425000",
          },
        },
      },
    });
    const refund = envelope({
      type: "refund.updated",
      aggregate: { type: "order", reference: "ord_1", version: "1" },
      data: {
        purchase: PURCHASE,
        entity: "refund_request",
        dimension: "refund",
        previous_state: "pending",
        state: "completed",
      },
    });

    await expect(
      applyEvent(refund as never, payload as never, config)
    ).resolves.toBe("applied");
    await expect(
      applyEvent(refund as never, payload as never, config)
    ).resolves.toBe("ignored");

    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      refundedMinor: 425_000,
      pointsReversed: 125,
    });
    expect(
      payload.docs("activities").filter((row) => row.action === "pointReversal")
    ).toHaveLength(1);
  });

  it("cancels an event's paid orders without reversing points", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [
          {
            id: "order-1",
            user: "user-1",
            reference: "ref_1",
            state: "paid",
            eventId: "event-1",
            eventName: "Lagos Live",
            amountMinor: 850_000,
            refundedMinor: 0,
            pointsAwarded: 250,
            pointsReversed: 0,
          },
          {
            id: "order-2",
            user: "user-2",
            reference: "ref_2",
            state: "paid",
            eventId: "event-2",
            amountMinor: 100_000,
            pointsAwarded: 50,
            refundedMinor: 0,
          },
        ],
        activities: [
          {
            id: "activity-1",
            user: "user-1",
            action: "eventTicket",
            point: 250,
          },
        ],
      },
    });

    const result = await applyEvent(
      envelope({
        type: "event.cancelled",
        aggregate: { type: "event", reference: "event-1", version: "2" },
        data: { event: "event-1", state: "cancelled" },
      }) as never,
      payload as never,
      fakeShows().config
    );

    expect(result).toBe("applied");
    expect(payload.docs("ticket-orders")[0]?.state).toBe("cancelled");
    expect(payload.docs("ticket-orders")[1]?.state).toBe("paid");
    expect(payload.docs("ticket-orders")[0]?.pointsReversed).toBe(0);
    expect(
      payload.docs("activities").filter((row) => row.action === "pointReversal")
    ).toHaveLength(0);
  });

  it("caps one cancellation delivery and asks for a retry", async () => {
    const rows = Array.from({ length: 600 }, (_, index) => ({
      id: `order-${index}`,
      user: "user-1",
      reference: `ref-${index}`,
      state: "paid",
      eventId: "event-1",
      eventName: "Lagos Live",
      amountMinor: 100_000,
      refundedMinor: 0,
      pointsAwarded: 50,
      pointsReversed: 0,
    }));
    const payload = createFakePayload({
      collections: { "ticket-orders": rows },
    });
    const cancelled = envelope({
      type: "event.cancelled",
      aggregate: { type: "event", reference: "event-1", version: "2" },
      data: { event: "event-1", state: "cancelled" },
    });

    // A full budget means Shows must redeliver; the next delivery resumes.
    await expect(
      applyEvent(cancelled as never, payload as never, fakeShows().config)
    ).resolves.toBe("failed");
    expect(
      payload.docs("ticket-orders").filter((row) => row.state === "cancelled")
    ).toHaveLength(500);

    await expect(
      applyEvent(cancelled as never, payload as never, fakeShows().config)
    ).resolves.toBe("applied");
    expect(
      payload.docs("ticket-orders").filter((row) => row.state === "cancelled")
    ).toHaveLength(600);
  });

  it("cancels every paid order for an event, past the first page", async () => {
    const rows = Array.from({ length: 150 }, (_, index) => ({
      id: `order-${index}`,
      user: "user-1",
      reference: `ref-${index}`,
      state: "paid",
      eventId: "event-1",
      eventName: "Lagos Live",
      amountMinor: 100_000,
      refundedMinor: 0,
      pointsAwarded: 50,
      pointsReversed: 0,
    }));
    const payload = createFakePayload({
      collections: { "ticket-orders": rows },
    });

    const result = await applyEvent(
      envelope({
        type: "event.cancelled",
        aggregate: { type: "event", reference: "event-1", version: "2" },
        data: { event: "event-1", state: "cancelled" },
      }) as never,
      payload as never,
      fakeShows().config
    );

    expect(result).toBe("applied");
    expect(
      payload.docs("ticket-orders").filter((row) => row.state === "cancelled")
    ).toHaveLength(150);
  });

  it("ignores an order transition it does not act on", async () => {
    const payload = paidPayload();
    const { config } = fakeShows({
      purchase: {
        body: {
          data: {
            reference: PURCHASE,
            state: "ready",
            order_reference: null,
          },
        },
      },
    });

    const result = await applyEvent(
      envelope({
        data: {
          purchase: PURCHASE,
          entity: "checkout_attempt",
          dimension: "checkout",
          previous_state: "pending",
          state: "ready",
        },
      }) as never,
      payload as never,
      config
    );

    expect(result).toBe("ignored");
    expect(payload.docs("ticket-orders")[0]?.state).toBe("pending");
  });

  it("ignores inventory and earnings events", async () => {
    const payload = createFakePayload();

    await expect(
      applyEvent(
        envelope({
          type: "inventory.sold_out",
          aggregate: { type: "event", reference: "event-1", version: "2" },
          data: { event: "event-1", state: "sold_out" },
        }) as never,
        payload as never,
        fakeShows().config
      )
    ).resolves.toBe("ignored");
    await expect(
      applyEvent(
        envelope({
          type: "earnings.paid",
          aggregate: { type: "payout", reference: "payout-1", version: "1" },
          data: { payout: "payout-1" },
        }) as never,
        payload as never,
        fakeShows().config
      )
    ).resolves.toBe("ignored");
  });

  const CANCELLED_EVENT = envelope({
    type: "event.cancelled",
    aggregate: { type: "event", reference: "event-1", version: "2" },
    data: { event: "event-1", state: "cancelled" },
  });
  const REFUND = envelope({
    type: "refund.updated",
    aggregate: { type: "order", reference: "ord_1", version: "1" },
    data: { purchase: PURCHASE, entity: "refund_request", state: "completed" },
  });

  function eventRow(overrides: Record<string, unknown> = {}) {
    return {
      id: "order-1",
      user: "user-1",
      reference: PURCHASE,
      state: "paid",
      eventId: "event-1",
      eventName: "Lagos Live",
      amountMinor: 850_000,
      refundedMinor: 0,
      pointsAwarded: 250,
      pointsReversed: 0,
      createdAt: new Date().toISOString(),
      ...overrides,
    };
  }

  function withRows(...rows: Record<string, unknown>[]) {
    return createFakePayload({
      collections: {
        "ticket-orders": rows,
        activities: [
          {
            id: "activity-1",
            user: "user-1",
            action: "eventTicket",
            point: 250,
            providerRef: `shows:order:${PURCHASE}`,
          },
        ],
      },
    });
  }

  /** Shows still calls the order confirmed, with this much given back. */
  function refundedShows(refundedMinor: string) {
    return fakeShows({
      order: {
        body: {
          data: {
            reference: "ord_1",
            purchase: PURCHASE,
            payment_state: "confirmed",
            refund_state: "completed",
            currency: "NGN",
            scale: 2,
            total_minor: "850000",
            refunded_minor: refundedMinor,
          },
        },
      },
    }).config;
  }

  it("records event cancellation on paid and pending orders", async () => {
    const payload = withRows(
      eventRow(),
      eventRow({
        id: "order-2",
        reference: "ref_2",
        state: "pending",
        pointsAwarded: 0,
      }),
      eventRow({
        id: "order-3",
        reference: null,
        state: "pending",
        pointsAwarded: 0,
      })
    );

    await expect(
      applyEvent(CANCELLED_EVENT as never, payload as never, fakeShows().config)
    ).resolves.toBe("applied");

    const [paid, pending, noReference] = payload.docs("ticket-orders");
    expect(paid).toMatchObject({
      state: "cancelled",
      eventCancelledAt: expect.any(String),
      pointsAwarded: 250,
      pointsReversed: 0,
    });
    for (const row of [pending, noReference]) {
      expect(row).toMatchObject({
        state: "pending",
        eventCancelledAt: expect.any(String),
        pointsAwarded: 0,
      });
    }
    expect(payload.docs("activities")).toHaveLength(1);

    // Nothing is left to stamp, so a redelivery changes nothing.
    await expect(
      applyEvent(CANCELLED_EVENT as never, payload as never, fakeShows().config)
    ).resolves.toBe("ignored");
  });

  it("stamps an expired order when its event is cancelled, keeping it expired", async () => {
    const payload = withRows(eventRow({ state: "expired", pointsAwarded: 0 }));

    await expect(
      applyEvent(CANCELLED_EVENT as never, payload as never, fakeShows().config)
    ).resolves.toBe("applied");

    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "expired",
      eventCancelledAt: expect.any(String),
      pointsAwarded: 0,
    });
  });

  it("does not expire an order whose payment lands after the pending check", async () => {
    const payload = withRows(eventRow({ state: "pending" }));
    const find = payload.find;
    payload.find = async (args) => {
      const result = await find(args);
      const docs = result.docs.map((doc) => ({ ...doc }));
      Object.assign(payload.docs("ticket-orders")[0] ?? {}, { state: "paid" });
      return { ...result, docs };
    };

    await expect(
      applyEvent(
        envelope({
          type: "purchase.expired",
          aggregate: { type: "purchase", reference: PURCHASE },
          data: { purchase: PURCHASE, state: "expired" },
        }) as never,
        payload as never,
        fakeShows().config
      )
    ).resolves.toBe("ignored");
    expect(payload.docs("ticket-orders")[0]?.state).toBe("paid");
  });

  it("stores an expired order paid after event cancellation as cancelled", async () => {
    const payload = createFakePayload({
      collections: {
        "ticket-orders": [eventRow({ state: "expired", pointsAwarded: 0 })],
      },
    });
    await applyEvent(
      CANCELLED_EVENT as never,
      payload as never,
      fakeShows().config
    );

    await expect(
      applyEvent(envelope() as never, payload as never, fakeShows().config)
    ).resolves.toBe("applied");

    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "cancelled",
      eventCancelledAt: expect.any(String),
      pointsAwarded: 0,
      awardAttemptedAt: expect.any(String),
    });
    expect(payload.docs("activities")).toHaveLength(0);
  });

  it("cancels an order whose payment lands while the event is being cancelled", async () => {
    const payload = withRows(eventRow({ state: "pending" }));
    const find = payload.find;
    let raced = false;
    payload.find = async (args) => {
      const result = await find(args);
      const docs = result.docs.map((doc) => ({ ...doc }));
      if (!raced) {
        raced = true;
        Object.assign(payload.docs("ticket-orders")[0] ?? {}, {
          state: "paid",
        });
      }
      return { ...result, docs };
    };

    await applyEvent(
      CANCELLED_EVENT as never,
      payload as never,
      fakeShows().config
    );

    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "cancelled",
      eventCancelledAt: expect.any(String),
    });
  });

  it("counts pending and paid orders against one cancellation budget", async () => {
    const rows = Array.from({ length: 600 }, (_, index) =>
      eventRow({
        id: `order-${index}`,
        reference: `ref-${index}`,
        state: index % 2 === 0 ? "paid" : "pending",
      })
    );
    const payload = withRows(...rows);
    const stamped = () =>
      payload.docs("ticket-orders").filter((row) => row.eventCancelledAt);

    await expect(
      applyEvent(CANCELLED_EVENT as never, payload as never, fakeShows().config)
    ).resolves.toBe("failed");
    expect(stamped()).toHaveLength(500);

    await expect(
      applyEvent(CANCELLED_EVENT as never, payload as never, fakeShows().config)
    ).resolves.toBe("applied");
    expect(stamped()).toHaveLength(600);
  });

  it("stays cancelled when a partial refund follows event cancellation", async () => {
    const payload = withRows(eventRow());
    await applyEvent(
      CANCELLED_EVENT as never,
      payload as never,
      fakeShows().config
    );

    await applyEvent(
      REFUND as never,
      payload as never,
      refundedShows("425000")
    );

    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "cancelled",
      refundedMinor: 425_000,
      pointsReversed: 125,
      eventCancelledAt: expect.any(String),
    });
  });

  it("becomes refunded when a full refund follows event cancellation", async () => {
    const payload = withRows(eventRow());
    await applyEvent(
      CANCELLED_EVENT as never,
      payload as never,
      fakeShows().config
    );
    const cancelledAt = payload.docs("ticket-orders")[0]?.eventCancelledAt;
    expect(cancelledAt).toEqual(expect.any(String));

    await applyEvent(
      REFUND as never,
      payload as never,
      refundedShows("850000")
    );

    expect(payload.docs("ticket-orders")[0]).toMatchObject({
      state: "refunded",
      refundedMinor: 850_000,
      pointsReversed: 250,
      eventCancelledAt: cancelledAt,
    });
  });

  it("answers inside Shows' 10 seconds even when a cancellation needs confirming", async () => {
    const start = new Date("2026-12-23T12:00:00.000Z");
    const payload = withRows(eventRow());
    let elapsed = 0;
    const { config, calls } = fakeShows({
      order: {
        body: {
          data: {
            reference: "ord_1",
            purchase: PURCHASE,
            payment_state: "cancelled",
            refund_state: null,
            currency: "NGN",
            scale: 2,
            total_minor: "850000",
            refunded_minor: "0",
          },
        },
      },
    });
    const answer = config.fetchImpl as typeof fetch;
    config.fetchImpl = ((...args: Parameters<typeof fetch>) => {
      // Slow, but each read is inside its own five seconds.
      elapsed += 3000;
      setSystemTime(new Date(start.getTime() + elapsed));
      return answer(...args);
    }) as typeof fetch;

    setSystemTime(start);
    try {
      await expect(
        applyEvent(envelope() as never, payload as never, config)
      ).resolves.toBe("failed");
    } finally {
      setSystemTime();
    }

    // The fourth read would start at the nine-second deadline.
    expect(calls).toHaveLength(3);
    expect(payload.docs("ticket-orders")[0]?.state).toBe("paid");
  });
});

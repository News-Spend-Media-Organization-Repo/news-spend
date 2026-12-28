import { afterEach, describe, expect, it } from "bun:test";

import {
  createCheckout,
  getEvent,
  getInventory,
  getOrder,
  getPurchase,
  getSessions,
  listEvents,
  ShowsApiError,
  showsRequest,
} from "./client";
import { type ShowsConfig, showsConfigFromEnv } from "./config";

type Reply = {
  status?: number;
  body?: unknown;
  text?: string;
  headers?: Record<string, string>;
};

type Call = { url: string; init: RequestInit };

const ORIGIN = "https://api.newsspend.com";
const RETURN_URL = `${ORIGIN}/events/return`;

/** The fields every call needs; tests override only what they exercise. */
function cfg(overrides: Partial<ShowsConfig> = {}): ShowsConfig {
  return {
    credential: "c",
    origin: ORIGIN,
    returnUrl: RETURN_URL,
    ...overrides,
  };
}

/**
 * Bun's `fetch` carries a `preconnect` member, so a bare function is not
 * assignable to `typeof fetch`; this keeps the mocks honest without a cast.
 */
function asFetch(
  handler: (input: unknown, init?: RequestInit) => Promise<Response>
): typeof fetch {
  return Object.assign(handler, { preconnect: () => undefined });
}

function fakeFetch(replies: Reply[]) {
  const calls: Call[] = [];

  const fetchImpl = asFetch((input, init) => {
    calls.push({ url: String(input), init: init ?? {} });
    const reply = replies[Math.min(calls.length - 1, replies.length - 1)] ?? {};

    if (reply.text !== undefined) {
      return Promise.resolve(
        new Response(reply.text, {
          status: reply.status ?? 200,
          headers: reply.headers,
        })
      );
    }

    return Promise.resolve(
      Response.json(reply.body ?? {}, {
        status: reply.status ?? 200,
        headers: reply.headers,
      })
    );
  });

  return { calls, fetchImpl };
}

function headersOf(call: Call | undefined): Headers {
  return new Headers(call?.init.headers);
}

async function rejects(promise: Promise<unknown>): Promise<ShowsApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ShowsApiError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected the request to reject");
}

describe("showsRequest", () => {
  it("sends the credential as a bearer token to the default base url", async () => {
    const { calls, fetchImpl } = fakeFetch([{ body: { data: [] } }]);

    await showsRequest(
      cfg({ credential: "secret-cred", fetchImpl }),
      "/products/ticketing/events"
    );

    expect(calls[0]?.url).toBe(
      "https://api.shows.ng/v1/products/ticketing/events"
    );
    expect(headersOf(calls[0]).get("authorization")).toBe("Bearer secret-cred");
  });

  it("joins an overridden base url without doubling the slash", async () => {
    const { calls, fetchImpl } = fakeFetch([{ body: {} }]);

    await showsRequest(
      cfg({ baseUrl: "https://sandbox.example/v1/", fetchImpl }),
      "products/ticketing/events"
    );

    expect(calls[0]?.url).toBe(
      "https://sandbox.example/v1/products/ticketing/events"
    );
  });

  it("encodes the query and drops null or undefined values", async () => {
    const { calls, fetchImpl } = fakeFetch([{ body: { data: [] } }]);

    await showsRequest(
      cfg({ credential: "c", fetchImpl }),
      "/products/ticketing/events",
      {
        query: {
          q: "lagos concert",
          limit: 20,
          free: false,
          cursor: undefined,
          page: null,
        },
      }
    );

    expect(calls[0]?.url).toBe(
      "https://api.shows.ng/v1/products/ticketing/events?q=lagos+concert&limit=20&free=false"
    );
  });

  it("sends the idempotency key it was given", async () => {
    const { calls, fetchImpl } = fakeFetch([{ body: { reference: "p-1" } }]);

    await showsRequest(cfg({ credential: "c", fetchImpl }), "/checkouts", {
      method: "POST",
      body: { eventId: "e-1" },
      idempotencyKey: "uuid-1",
    });

    expect(headersOf(calls[0]).get("idempotency-key")).toBe("uuid-1");
    expect(headersOf(calls[0]).get("content-type")).toBe("application/json");
    expect(calls[0]?.init.body).toBe(JSON.stringify({ eventId: "e-1" }));
  });

  it("maps a 409 to ShowsApiError with its code and request id", async () => {
    const { fetchImpl } = fakeFetch([
      {
        status: 409,
        body: {
          error: { code: "insufficient_stock", message: "Sold out" },
        },
        headers: { "x-request-id": "req-9" },
      },
    ]);

    const error = await rejects(
      showsRequest(
        cfg({ credential: "secret-cred", fetchImpl }),
        "/products/ticketing/events"
      )
    );

    expect(error).toMatchObject({
      status: 409,
      code: "insufficient_stock",
      requestId: "req-9",
    });
    expect(error.message).toBe("Sold out");
    expect(error.message).not.toContain("secret-cred");
  });

  it("falls back to an http code when the error body is not json", async () => {
    const { fetchImpl } = fakeFetch([{ status: 502, text: "bad gateway" }]);

    const error = await rejects(
      showsRequest(
        cfg({ credential: "c", fetchImpl }),
        "/products/ticketing/events"
      )
    );

    expect(error).toMatchObject({ status: 502, code: "http_502" });
  });

  it("retries a GET on 503 and then succeeds", async () => {
    const { calls, fetchImpl } = fakeFetch([
      { status: 503, headers: { "retry-after": "0" } },
      { status: 503, headers: { "retry-after": "0" } },
      { body: { data: [] } },
    ]);

    const result = await showsRequest(
      cfg({ credential: "c", fetchImpl }),
      "/products/ticketing/events"
    );

    expect(result).toEqual({ data: [] });
    expect(calls.length).toBe(3);
  });

  it("stops after two retries when a GET keeps failing", async () => {
    const reply = { status: 503, headers: { "retry-after": "0" } };
    const { calls, fetchImpl } = fakeFetch([reply, reply, reply]);

    const error = await rejects(
      showsRequest(
        cfg({ credential: "c", fetchImpl }),
        "/products/ticketing/events"
      )
    );

    expect(error).toMatchObject({ status: 503, code: "http_503" });
    expect(calls.length).toBe(3);
  });

  it("retries a rate-limited GET and then gives up", async () => {
    const reply = { status: 429, headers: { "retry-after": "0" } };
    const { calls, fetchImpl } = fakeFetch([reply, reply, reply]);

    const error = await rejects(
      showsRequest(
        cfg({ credential: "c", fetchImpl }),
        "/products/ticketing/events"
      )
    );

    expect(error).toMatchObject({ status: 429, code: "http_429" });
    expect(calls.length).toBe(3);
  });

  it("does not retry a POST, even a 5xx one", async () => {
    const { calls, fetchImpl } = fakeFetch([{ status: 503 }]);

    const error = await rejects(
      showsRequest(cfg({ credential: "c", fetchImpl }), "/checkouts", {
        method: "POST",
        body: { eventId: "e-1" },
        idempotencyKey: "uuid-1",
      })
    );

    expect(error).toMatchObject({ status: 503, code: "http_503" });
    expect(calls.length).toBe(1);
  });

  it("maps a network failure to a typed error", async () => {
    const fetchImpl = asFetch(() =>
      Promise.reject(new TypeError("connection refused"))
    );

    const error = await rejects(
      showsRequest(
        cfg({ credential: "c", fetchImpl }),
        "/products/ticketing/events"
      )
    );

    expect(error).toMatchObject({ status: 0, code: "network_error" });
  });

  it("returns undefined for an empty 204 response", async () => {
    const { fetchImpl } = fakeFetch([{ status: 204 }]);

    const result = await showsRequest(
      cfg({ credential: "c", fetchImpl }),
      "/checkouts/abc"
    );

    expect(result).toBeUndefined();
  });
});

describe("showsRequest deadline", () => {
  it("does not start a request after the deadline", async () => {
    const { calls, fetchImpl } = fakeFetch([{ body: {} }]);

    await expect(
      showsRequest(cfg({ fetchImpl, deadlineAt: Date.now() - 1 }), "/x")
    ).rejects.toMatchObject({ code: "timeout", status: 0 });
    expect(calls).toHaveLength(0);
  });

  it("cuts a request and its retries short at the deadline", async () => {
    const started = performance.now();
    const hang = asFetch(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(init.signal?.reason)
          );
        })
    );
    await expect(
      showsRequest(cfg({ fetchImpl: hang, deadlineAt: Date.now() + 50 }), "/x")
    ).rejects.toMatchObject({ code: "timeout" });

    const { fetchImpl } = fakeFetch([
      { status: 429, headers: { "retry-after": "60" }, body: {} },
    ]);
    await expect(
      showsRequest(cfg({ fetchImpl, deadlineAt: Date.now() + 50 }), "/x")
    ).rejects.toMatchObject({ code: "timeout" });

    // Without the deadline: 10 seconds, then two waits of 2 seconds each.
    expect(performance.now() - started).toBeLessThan(1500);
  });
});

describe("typed calls", () => {
  it("builds the purchase, event and checkout paths", async () => {
    const { calls, fetchImpl } = fakeFetch([
      { body: { data: { items: [], next_cursor: "next" } } },
      { body: { data: { reference: "e-1", name: "X", starts_at: "s" } } },
      { body: { data: { items: [], schedule_revision: 3 } } },
      { body: { data: { event: "e-1", items: [] } } },
      {
        body: {
          data: {
            purchase: "p-1",
            environment: "sandbox",
            checkout_url: "https://pay.test/p-1",
            expires_at: "2026-11-23T10:15:00.000Z",
          },
        },
      },
      {
        body: {
          data: {
            reference: "p-1",
            state: "confirmed",
            order_reference: "o-1",
            expires_at: "2026-11-23T10:30:00.000Z",
          },
        },
      },
      {
        body: {
          data: {
            reference: "o-1",
            purchase: "p-1",
            payment_state: "confirmed",
            fulfilment_state: "pending",
            refund_state: "completed",
            currency: "NGN",
            scale: 2,
            total_minor: "850000",
            refunded_minor: "425000",
            submitted_at: "2026-11-23T10:15:00.000Z",
          },
        },
      },
    ]);
    const config = cfg({ credential: "c", fetchImpl });

    const page = await listEvents(config, {
      q: "jazz",
      startsAfter: "2026-01-01",
      startsBefore: "2026-02-01",
      onSale: true,
      changedSince: "2026-01-15",
    });
    const event = await getEvent(config, "e 1");
    const sessions = await getSessions(config, "e 1");
    await getInventory(config, "e 1", "s-1", "rev-7");
    const checkout = await createCheckout(
      config,
      {
        origin: "https://link.newsspend.com",
        return_url: "https://link.newsspend.com/events/return",
        customer: {
          reference: "user-1",
          first_name: "Ada",
          last_name: "Obi",
          email: "ada@test.dev",
          phone: "+2348012345678",
        },
        items: [
          {
            event: "e-1",
            inventory: "tier-1",
            kind: "ticket",
            quantity: 1,
            seats: [],
            session: "s-1",
            session_revision: 7,
          },
        ],
      },
      "uuid-1"
    );
    const purchase = await getPurchase(config, "p-1");
    const order = await getOrder(config, "o-1");

    expect(calls.map((call) => call.url)).toEqual([
      "https://api.shows.ng/v1/products/ticketing/events?q=jazz&starts_after=2026-01-01&starts_before=2026-02-01&on_sale=true&changed_since=2026-01-15",
      "https://api.shows.ng/v1/products/ticketing/events/e%201",
      "https://api.shows.ng/v1/products/ticketing/events/e%201/sessions",
      "https://api.shows.ng/v1/products/ticketing/events/e%201/inventory?session=s-1&session_revision=rev-7",
      "https://api.shows.ng/v1/products/ticketing/checkouts",
      "https://api.shows.ng/v1/products/ticketing/purchases/p-1",
      "https://api.shows.ng/v1/products/ticketing/orders/o-1",
    ]);
    expect(purchase).toEqual({
      reference: "p-1",
      state: "confirmed",
      orderReference: "o-1",
      expiresAt: "2026-11-23T10:30:00.000Z",
    });
    expect(order).toEqual({
      reference: "o-1",
      purchase: "p-1",
      paymentState: "confirmed",
      refundState: "completed",
      currency: "NGN",
      totalMinor: 850_000,
      refundedMinor: 425_000,
    });
    expect(page).toEqual({ items: [], nextCursor: "next" });
    expect(event.reference).toBe("e-1");
    expect(sessions).toEqual({ items: [], scheduleRevision: 3 });
    expect(checkout).toEqual({
      reference: "p-1",
      checkoutUrl: "https://pay.test/p-1",
      expiresAt: "2026-11-23T10:15:00.000Z",
    });
    expect(calls[4]?.init.method).toBe("POST");
    expect(headersOf(calls[4]).get("idempotency-key")).toBe("uuid-1");
    expect(JSON.parse(String(calls[4]?.init.body))).toEqual({
      origin: "https://link.newsspend.com",
      return_url: "https://link.newsspend.com/events/return",
      customer: {
        reference: "user-1",
        first_name: "Ada",
        last_name: "Obi",
        email: "ada@test.dev",
        phone: "+2348012345678",
      },
      items: [
        {
          event: "e-1",
          inventory: "tier-1",
          kind: "ticket",
          quantity: 1,
          seats: [],
          session: "s-1",
          session_revision: 7,
        },
      ],
    });
  });

  it("scales an order's amount to the app's scale-2 minor units", async () => {
    const { fetchImpl } = fakeFetch([
      {
        body: {
          data: {
            reference: "o-1",
            purchase: "p-1",
            payment_state: "confirmed",
            refund_state: null,
            currency: "NGN",
            scale: 0,
            total_minor: "5000",
            refunded_minor: "0",
          },
        },
      },
    ]);

    const order = await getOrder(cfg({ fetchImpl }), "o-1");

    expect(order.totalMinor).toBe(500_000);
    expect(order.refundedMinor).toBe(0);
  });

  it.each([
    ["missing", {}],
    ["null", { expires_at: null }],
  ])("reads a %s purchase expiry as null", async (_label, extra) => {
    const { fetchImpl } = fakeFetch([
      { body: { data: { reference: "p-1", state: "ready", ...extra } } },
    ]);

    await expect(getPurchase(cfg({ fetchImpl }), "p-1")).resolves.toEqual({
      reference: "p-1",
      state: "ready",
      orderReference: null,
      expiresAt: null,
    });
  });
});

describe("showsConfigFromEnv", () => {
  const saved = {
    credential: process.env.SHOWS_API_CREDENTIAL,
    environment: process.env.SHOWS_ENV,
    baseUrl: process.env.SHOWS_BASE_URL,
    origin: process.env.SHOWS_ORIGIN,
    returnUrl: process.env.SHOWS_RETURN_URL,
  };

  afterEach(() => {
    const restore = (name: string, value: string | undefined) => {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    };
    restore("SHOWS_API_CREDENTIAL", saved.credential);
    restore("SHOWS_ENV", saved.environment);
    restore("SHOWS_BASE_URL", saved.baseUrl);
    restore("SHOWS_ORIGIN", saved.origin);
    restore("SHOWS_RETURN_URL", saved.returnUrl);
  });

  it("returns null when the credential is missing", () => {
    delete process.env.SHOWS_API_CREDENTIAL;
    process.env.SHOWS_ENV = "live";

    expect(showsConfigFromEnv()).toBeNull();
  });

  it("uses the live host when SHOWS_ENV is live", () => {
    process.env.SHOWS_API_CREDENTIAL = "secret-cred";
    process.env.SHOWS_ENV = "live";
    delete process.env.SHOWS_BASE_URL;
    delete process.env.SHOWS_ORIGIN;
    delete process.env.SHOWS_RETURN_URL;

    expect(showsConfigFromEnv()).toEqual({
      credential: "secret-cred",
      origin: ORIGIN,
      returnUrl: RETURN_URL,
    });
  });

  it("uses the default host in sandbox, because the credential picks the environment", () => {
    process.env.SHOWS_API_CREDENTIAL = "secret-cred";
    process.env.SHOWS_ENV = "sandbox";
    delete process.env.SHOWS_BASE_URL;
    delete process.env.SHOWS_ORIGIN;
    delete process.env.SHOWS_RETURN_URL;

    expect(showsConfigFromEnv()).toEqual({
      credential: "secret-cred",
      origin: ORIGIN,
      returnUrl: RETURN_URL,
    });
  });

  it("uses SHOWS_BASE_URL when one is configured", () => {
    process.env.SHOWS_API_CREDENTIAL = "secret-cred";
    process.env.SHOWS_ENV = "sandbox";
    process.env.SHOWS_BASE_URL = "https://sandbox.shows.test/v1";
    delete process.env.SHOWS_ORIGIN;
    delete process.env.SHOWS_RETURN_URL;

    expect(showsConfigFromEnv()).toEqual({
      credential: "secret-cred",
      origin: ORIGIN,
      returnUrl: RETURN_URL,
      baseUrl: "https://sandbox.shows.test/v1",
    });
  });

  it("uses the configured origin and return URL", () => {
    process.env.SHOWS_API_CREDENTIAL = "secret-cred";
    process.env.SHOWS_ORIGIN = "https://staging-api.newsspend.com";
    process.env.SHOWS_RETURN_URL =
      "https://staging-api.newsspend.com/events/return";

    expect(showsConfigFromEnv()).toEqual({
      credential: "secret-cred",
      origin: "https://staging-api.newsspend.com",
      returnUrl: "https://staging-api.newsspend.com/events/return",
    });
  });
});

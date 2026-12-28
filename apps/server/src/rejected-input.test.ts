import { describe, expect, it } from "bun:test";
import { inspect } from "node:util";
import { eventsRouter } from "@news-spend-media/api/router/events/index";
import {
  createFakePayload,
  mockContext,
  quotedBuyerData,
} from "@news-spend-media/api/test-utils";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { BatchLinkPlugin } from "@orpc/client/plugins";
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { ORPCError, onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { BatchHandlerPlugin } from "@orpc/server/plugins";

import { type HandlerErrorLog, handlerErrorLog } from "./rejected-input";

/** The values `quotedBuyerData` looks for. */
const BOOKING = { name: "Ada Obi", phone: "+2348012345678" };
const INPUT = {
  eventId: "evt-1",
  sessionId: "sess-1",
  sessionRevision: "1",
  tickets: [{ type: "tier-1", quantity: 9 }],
  booking: BOOKING,
};
const CHECKOUT = ["events", "checkout"];

/** The real events router behind both handlers, wired as index.ts wires them. */
function setup() {
  const logs: HandlerErrorLog[] = [];
  const record = (error: unknown, path: readonly string[]) => {
    logs.push(handlerErrorLog(error, path));
  };
  const router = { events: eventsRouter };
  const context = mockContext({
    user: { id: crypto.randomUUID(), isAnonymous: false } as never,
    payload: createFakePayload(),
  });
  const rpc = new RPCHandler(router, {
    plugins: [new BatchHandlerPlugin()],
    interceptors: [onError((error, { path }) => record(error, path))],
  });
  const api = new OpenAPIHandler(router, {
    plugins: [new BatchHandlerPlugin()],
    interceptors: [onError((error, { path }) => record(error, path))],
  });
  const post = async (scope: "rpc" | "api", body: string) => {
    const request = new Request(`http://localhost/${scope}/events/checkout`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    const handler = scope === "rpc" ? rpc : api;
    const { response } = await handler.handle(request, {
      prefix: `/${scope}`,
      context,
    });
    return response;
  };
  const wrap = (scope: "rpc" | "api", input: unknown) =>
    JSON.stringify(scope === "rpc" ? { json: input } : input);
  return { logs, rpc, context, post, wrap };
}

describe("a rejected events.checkout call", () => {
  for (const scope of ["rpc", "api"] as const) {
    it(`logs what was wrong but not the booking (${scope})`, async () => {
      const { logs, post, wrap } = setup();

      const response = await post(scope, wrap(scope, INPUT));

      expect(response?.status).toBe(400);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        validationIssues: [
          {
            path: ["tickets", 0, "quantity"],
            message: "Too big: expected number to be <=4",
          },
        ],
        invalidData: { ...INPUT, booking: "[REDACTED]" },
      });
      expect(quotedBuyerData(logs)).toEqual([]);
    });

    it(`does not log the word that broke the JSON (${scope})`, async () => {
      const { logs, post } = setup();

      const response = await post(scope, '{"booking":{"name":Ada}}');

      expect(response?.status).toBe(400);
      expect(logs).toHaveLength(1);
      expect(logs[0]?.err).toBeInstanceOf(SyntaxError);
      expect(inspect(logs, { depth: 9 })).not.toContain("Ada");
    });

    it(`does not log input that is not an object (${scope})`, async () => {
      const { logs, post, wrap } = setup();

      await post(scope, wrap(scope, JSON.stringify(INPUT)));

      expect(logs[0]?.invalidData).toBe("[REDACTED]");
      expect(quotedBuyerData(logs)).toEqual([]);
    });
  }

  it("names the bad booking fields without echoing them", async () => {
    const { logs, post, wrap } = setup();

    for (const booking of [
      { name: BOOKING.name.repeat(100), phone: BOOKING.phone.repeat(20) },
      { name: [BOOKING.name], phone: { value: BOOKING.phone } },
      { [BOOKING.name]: 1, name: 2_348_012_345_678 },
      `${BOOKING.name} ${BOOKING.phone}`,
      [BOOKING.name],
    ]) {
      await post("rpc", wrap("rpc", { ...INPUT, booking }));
    }

    const issues = logs.map(({ validationIssues }) =>
      (validationIssues as { path: unknown[]; message: string }[])
        .filter(({ path }) => path[0] === "booking")
        .map(({ path, message }) => `${path.join(".")}: ${message}`)
    );
    expect(issues).toEqual([
      [
        "booking.name: Too big: expected string to have <=500 characters",
        "booking.phone: Too big: expected string to have <=100 characters",
      ],
      [
        "booking.name: Invalid input: expected string, received array",
        "booking.phone: Invalid input: expected string, received object",
      ],
      ["booking.name: Invalid input: expected string, received number"],
      ["booking: Invalid input: expected object, received string"],
      ["booking: Invalid input: expected object, received array"],
    ]);
    expect(quotedBuyerData(logs)).toEqual([]);
    expect(inspect(logs, { depth: 9 })).not.toContain("2348012345678");
  });

  it("covers every call in a batch", async () => {
    const { logs, rpc, context } = setup();
    const urls: string[] = [];
    const link = new RPCLink({
      origin: "http://localhost",
      url: "/rpc",
      plugins: [
        new BatchLinkPlugin({
          groups: [{ condition: () => true, context: {} }],
        }),
      ],
      fetch: async (url, init) => {
        const request = new Request(url, init);
        urls.push(request.url);
        const { response } = await rpc.handle(request, {
          prefix: "/rpc",
          context,
        });
        return response ?? new Response(null, { status: 404 });
      },
    });
    const client = createORPCClient<{
      events: { checkout: (input: unknown) => Promise<unknown> };
    }>(link as never);

    await Promise.allSettled([
      client.events.checkout(INPUT),
      client.events.checkout(INPUT),
    ]);

    expect(urls).toHaveLength(1);
    expect(logs).toHaveLength(2);
    expect(quotedBuyerData(logs)).toEqual([]);
  });
});

describe("handlerErrorLog", () => {
  const rejected = (invalidData: unknown) =>
    new ORPCError("BAD_REQUEST", {
      message: "Input validation failed",
      cause: Object.assign(new Error("Input validation failed"), {
        issues: [{ path: ["name"], message: "Required" }],
        invalidData,
      }),
    });

  it("leaves the thrown error as it was", () => {
    const error = rejected(INPUT);

    const { err } = handlerErrorLog(error, CHECKOUT);

    expect(error.cause).toMatchObject({ invalidData: INPUT });
    expect(err).toMatchObject({
      code: "BAD_REQUEST",
      message: "Input validation failed",
      stack: error.stack,
    });
  });

  it("logs other procedures exactly as before", () => {
    const error = rejected({ booking: BOOKING, password: "x", name: "Ada" });
    const malformed = new SyntaxError('Unexpected identifier "Ada"');

    expect(handlerErrorLog(error, ["events", "list"])).toEqual({
      err: error,
      validationIssues: [{ path: ["name"], message: "Required" }],
      invalidData: { booking: BOOKING, password: "[REDACTED]", name: "Ada" },
    });
    expect(handlerErrorLog(error, ["events", "list"]).err).toBe(error);
    expect(handlerErrorLog(malformed, ["events", "list"]).err).toBe(malformed);
  });

  it("logs any other checkout error untouched", () => {
    const error = new Error("Ticket order write failed");

    expect(handlerErrorLog(error, CHECKOUT)).toEqual({ err: error });
    expect(handlerErrorLog(error, CHECKOUT).err).toBe(error);
  });
});

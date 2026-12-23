import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";

/**
 * The notifications collection has drafts on and `targetType` defaults to
 * "all": a push meant to leave now, for these users only, has to say so.
 */

const realGetPayload = { ...(await import("../src/lib/getPayload")) };
const create = mock((_args: Record<string, unknown>) => Promise.resolve({}));
mock.module("../src/lib/getPayload", () => ({
  ...realGetPayload,
  getPayload: () => Promise.resolve({ create }),
}));
afterAll(() => {
  mock.module("../src/lib/getPayload", () => realGetPayload);
});

const { sendNotification } = await import("../src/lib/send-notification");

const message = { title: "Title", body: "Body", data: { url: "activities" } };
const tokens = [{ user: "user-1" }, { user: { id: "user-1" } }] as never;

describe("sendNotification with publish", () => {
  beforeEach(() => {
    create.mockClear();
  });

  it("publishes for those users only and leaves the send to the queue", async () => {
    await sendNotification({ pushTokens: tokens, ...message, publish: true });

    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0]).toMatchObject({
      collection: "notifications",
      context: { deferSend: true },
      data: {
        _status: "published",
        deliveryAction: "send-now",
        targetType: "specific",
        specificUsers: ["user-1"],
      },
    });
  });

  // An empty "specific" audience must not be published at all.
  it("creates nothing when no token names a user", async () => {
    await sendNotification({
      pushTokens: [{ user: null }] as never,
      ...message,
      publish: true,
    });

    expect(create).not.toHaveBeenCalled();
  });

  it("leaves other callers as they were", async () => {
    await sendNotification({ pushTokens: tokens, ...message });

    const args = create.mock.calls[0]?.[0] as { data: object };
    expect(args).not.toHaveProperty("context");
    expect(args.data).not.toHaveProperty("_status");
    expect(args.data).not.toHaveProperty("targetType");
  });
});

import { describe, expect, it } from "bun:test";
import { call } from "@orpc/server";

import { createFakePayload, expectError, mockContext } from "../test-utils";
import { liveRequestRouter } from "./liveRequest";

const requestId = "11111111-1111-4111-8111-111111111111";
const closedId = "22222222-2222-4222-8222-222222222222";
const reportId = "33333333-3333-4333-8333-333333333333";
const hiddenId = "44444444-4444-4444-8444-444444444444";
const sampleId = "55555555-5555-4555-8555-555555555555";

const later = new Date(Date.now() + 86_400_000).toISOString();

function seeded() {
  return createFakePayload({
    collections: {
      "live-requests": [
        {
          id: requestId,
          title: "Polling unit update",
          instructions: "Tell us what you see.",
          state: "Lagos",
          status: "open",
          closesAt: later,
        },
        {
          id: sampleId,
          title: "[SAMPLE] Power outage in your area",
          instructions:
            "Tell us when it started and which streets are affected.",
          state: "Nationwide",
          status: "open",
          closesAt: later,
        },
        {
          id: closedId,
          title: "Old",
          instructions: "-",
          state: "Lagos",
          status: "closed",
          closesAt: later,
        },
      ],
      "witness-reports": [
        {
          id: reportId,
          liveRequest: requestId,
          reporter: "reporter",
          reviewStatus: "checking",
          publicSummary: "Voting started late.",
          name: "Private Name",
          description: "Raw private account",
          files: ["media-1"],
        },
        {
          id: hiddenId,
          liveRequest: requestId,
          reporter: "reporter",
          reviewStatus: "pending",
        },
      ],
    },
  });
}

const context = (payload: ReturnType<typeof seeded>, id = "reader") =>
  mockContext({ payload, user: { id, name: "Reader" } as never });

describe("liveRequest", () => {
  it("hides preview sample requests from the public list", async () => {
    const result = await call(liveRequestRouter.list, undefined, {
      context: context(seeded()),
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.id).toBe(requestId);
    expect(JSON.stringify(result)).not.toContain("[SAMPLE]");
  });

  it("does not load a preview sample request by direct link", async () => {
    const error = await expectError(
      call(
        liveRequestRouter.detail,
        { id: sampleId },
        { context: context(seeded()) }
      )
    );

    expect(error.code).toBe("NOT_FOUND");
  });

  it("shows only the editor's summary of reviewed reports", async () => {
    const result = await call(
      liveRequestRouter.detail,
      { id: requestId },
      { context: context(seeded()) }
    );
    expect(result.updates).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain("Private");
    expect(JSON.stringify(result)).not.toContain("media-1");
  });

  it("hides closed requests", async () => {
    const error = await expectError(
      call(
        liveRequestRouter.detail,
        { id: closedId },
        { context: context(seeded()) }
      )
    );
    expect(error.code).toBe("NOT_FOUND");
  });

  it("counts one answer per reader and lets them change it", async () => {
    const payload = seeded();
    const answer = (value: "seen" | "not-seen") =>
      call(
        liveRequestRouter.confirm,
        { reportId, answer: value },
        { context: context(payload) }
      );
    await answer("seen");
    await answer("not-seen");
    expect(payload.docs("live-request-confirmations")).toHaveLength(1);
    expect(payload.docs("live-request-confirmations")[0]?.answer).toBe(
      "not-seen"
    );
  });

  it("refuses self-confirmation and unreviewed reports", async () => {
    const payload = seeded();
    const own = await expectError(
      call(
        liveRequestRouter.confirm,
        { reportId, answer: "seen" },
        { context: context(payload, "reporter") }
      )
    );
    expect(own.code).toBe("BAD_REQUEST");
    const hidden = await expectError(
      call(
        liveRequestRouter.confirm,
        { reportId: hiddenId, answer: "seen" },
        { context: context(payload) }
      )
    );
    expect(hidden.code).toBe("NOT_FOUND");
  });

  it("files evidence against the request and the signed-in reader", async () => {
    const payload = seeded();
    await call(
      liveRequestRouter.submit,
      {
        requestId,
        title: "Queue at the unit",
        reportType: "picture",
        description: "Long queue at the unit",
        files: [new File(["abc"], "queue.jpg", { type: "image/jpeg" })],
      },
      { context: context(payload) }
    );
    expect(payload.docs("witness-reports").at(-1)).toMatchObject({
      liveRequest: requestId,
      reporter: "reader",
      name: "Reader",
    });
  });

  it("saves, changes and removes a reader's area", async () => {
    const payload = seeded();
    const set = (state: "Lagos" | "Kano" | null) =>
      call(liveRequestRouter.setArea, { state }, { context: context(payload) });
    await set("Lagos");
    await set("Kano");
    expect(payload.docs("live-request-areas")).toHaveLength(1);
    await set(null);
    expect(payload.docs("live-request-areas")).toHaveLength(0);
  });
});

import { describe, expect, it } from "bun:test";
import { PartnerConversions } from "@news-spend-media/payload/collections";
import { confirmConversion } from "@news-spend-media/payload/lib/partnerConversions/confirmConversion";
import { call } from "@orpc/server";
import {
  createFakePayload,
  type Doc,
  expectError,
  mockContext,
  stubConversionClaims,
} from "../test-utils";
import { partnerConversionRouter } from "./partner-conversions";

const user = { id: "user-1", isAnonymous: false };
const partner = { id: "p1", integrationMethod: "manual" };
const content = {
  id: "pc1",
  title: "Buy a book",
  points: 50,
  placements: ["points-mall-books"],
};

const conversion = (overrides: Doc = {}): Doc => ({
  id: "conv1",
  user: "user-1",
  partner,
  content,
  surface: "points-mall-books",
  clickId: "clk_abc1234567890123",
  status: "clicked",
  clickedAt: "2026-12-01T10:00:00.000Z",
  ...overrides,
});

const setup = (conversions: Doc[], options?: { refuse?: boolean }) => {
  const payload = createFakePayload({
    collections: {
      "partner-conversions": conversions,
      "partner-content": [content],
      activities: [],
      giveaways: [],
    },
  });
  stubConversionClaims(payload, options);
  return payload;
};

describe("partnerConversions.submitOrderNumber", () => {
  const submit = (
    payload: ReturnType<typeof setup>,
    orderNumber = " A-100 ",
    as: Doc = user
  ) =>
    call(
      partnerConversionRouter.submitOrderNumber,
      { contentId: "pc1", orderNumber },
      { context: mockContext({ user: as as never, payload }) }
    );

  it("saves the trimmed number on the latest click and pays nothing", async () => {
    const payload = setup([
      conversion({ id: "old", clickedAt: "2026-11-01T10:00:00.000Z" }),
      conversion({ id: "new" }),
    ]);
    await submit(payload);
    const docs = payload.docs("partner-conversions");
    expect(docs.find((d) => d.id === "new")).toMatchObject({
      userOrderNumber: "A-100",
      status: "clicked",
    });
    expect(docs.find((d) => d.id === "old")?.userOrderNumber).toBeUndefined();
    expect(payload.docs("activities")).toHaveLength(0);
  });

  it("replaces an earlier number rather than adding a second", async () => {
    const payload = setup([
      conversion({ id: "new" }),
      conversion({
        id: "old",
        clickedAt: "2026-11-01T10:00:00.000Z",
        userOrderNumber: "typo",
      }),
    ]);
    await submit(payload);
    const docs = payload.docs("partner-conversions");
    expect(docs.find((d) => d.id === "old")?.userOrderNumber).toBe("A-100");
    expect(docs.find((d) => d.id === "new")?.userOrderNumber).toBeUndefined();
  });

  it("refuses when there is no click of the user's that staff could pay", async () => {
    const cases = [
      conversion({ user: "someone-else" }),
      conversion({ surface: "news-post" }),
      conversion({ partner: { id: "p1", integrationMethod: "webhook" } }),
      conversion({ partner: { ...partner, awardOnClick: true } }),
    ];
    for (const doc of cases) {
      const error = await expectError(submit(setup([doc])));
      expect(error.code).toBe("NOT_FOUND");
    }
  });

  it("refuses a settled offer, a blank number and a guest", async () => {
    const settled = setup([conversion({ status: "awarded" }), conversion()]);
    expect((await expectError(submit(settled))).code).toBe("BAD_REQUEST");
    const open = setup([conversion()]);
    expect((await expectError(submit(open, "   "))).code).toBe("BAD_REQUEST");
    const guest = { id: "user-1", isAnonymous: true };
    expect((await expectError(submit(open, "A-1", guest))).code).toBe(
      "FORBIDDEN"
    );
  });
});

describe("confirmConversion", () => {
  const confirm = (payload: ReturnType<typeof setup>, orderNumber = "A-100") =>
    confirmConversion(payload as never, { conversionId: "conv1", orderNumber });

  it("pays the offer's points once", async () => {
    const payload = setup([conversion()]);
    expect(await confirm(payload)).toMatchObject({ ok: true, points: 50 });
    expect(await confirm(payload)).toMatchObject({ ok: false, status: 409 });
    expect(payload.docs("activities")).toHaveLength(1);
    expect(payload.docs("activities")[0]).toMatchObject({
      user: "user-1",
      point: 50,
    });
  });

  it("refuses an order number that already paid another user", async () => {
    const payload = setup([
      conversion(),
      conversion({
        id: "paid",
        user: "user-2",
        status: "awarded",
        partner: "p1",
        partnerOrderId: "a-100",
      }),
    ]);
    // The fake compares relations as stored, so store the id.
    for (const doc of payload.docs("partner-conversions")) {
      doc.partner = "p1";
    }
    expect(await confirm(payload)).toMatchObject({ ok: false, status: 409 });
    expect(payload.docs("activities")).toHaveLength(0);
    // Only part of the used number: a different order.
    expect(await confirm(payload, "a-10")).toMatchObject({ ok: true });
  });

  it("pays nothing without a number, for an ad tap, or on a lost claim", async () => {
    const cases = [
      { payload: setup([conversion()]), number: "  ", status: 400 },
      {
        payload: setup([conversion({ surface: "news-post" })]),
        number: "A-1",
        status: 409,
      },
      {
        payload: setup([conversion()], { refuse: true }),
        number: "A-1",
        status: 409,
      },
      { payload: setup([]), number: "A-1", status: 404 },
    ];
    for (const { payload, number, status } of cases) {
      expect(await confirm(payload, number)).toMatchObject({
        ok: false,
        status,
      });
      expect(payload.docs("activities")).toHaveLength(0);
    }
  });
});

describe("POST /partner-conversions/:id/confirm", () => {
  const post = (role: string, payload: ReturnType<typeof setup>) => {
    const endpoint = (PartnerConversions.endpoints || []).find(
      (e) => e.path === "/:id/confirm"
    );
    return endpoint?.handler({
      user: { collection: "admins", role },
      routeParams: { id: "conv1" },
      json: async () => ({ orderNumber: "A-100" }),
      payload,
    } as never) as Promise<Response>;
  };

  it("is only for roles that may manage points", async () => {
    for (const role of ["partner", "editor", "viewer"]) {
      const payload = setup([conversion()]);
      expect((await post(role, payload)).status).toBe(403);
      expect(payload.docs("activities")).toHaveLength(0);
    }
    const payload = setup([conversion()]);
    const res = await post("content-manager", payload);
    expect(res.status).toBe(200);
    expect((await res.json()).message).toBe("Confirmed. 50 points awarded.");
  });
});

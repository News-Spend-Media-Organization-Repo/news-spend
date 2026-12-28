import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { BasePayload } from "payload";
import { confirmConversion } from "../src/lib/partnerConversions/confirmConversion";
import { getTestPayload } from "./helpers/testPayload";

/**
 * Against a real database, because the claim that stops a second payment is
 * SQL, and so is the search for an order number that was already used.
 */
let payload: BasePayload;
const stamp = `${Date.now()}`;
const ids: Record<string, string> = {};

const addUser = async (name: string) => {
  const user = await payload.create({
    collection: "users",
    data: {
      name,
      email: `${name}-${stamp}@example.invalid`,
      username: `${name}${stamp}`,
      wish: "Books",
    } as never,
  });
  return String(user.id);
};

const addClick = async (user: string) => {
  const click = await payload.create({
    collection: "partner-conversions",
    data: {
      user,
      partner: ids.partner as string,
      content: ids.content as string,
      clickId: `clk_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`,
      surface: "points-mall-books",
      status: "clicked",
      clickedAt: new Date().toISOString(),
    },
  });
  return String(click.id);
};

beforeAll(async () => {
  payload = await getTestPayload();
  const partner = await payload.create({
    collection: "partners",
    data: {
      companyName: `Partner ${stamp}`,
      websiteUrl: "https://example.invalid",
      integrationMethod: "manual",
    } as never,
  });
  ids.partner = String(partner.id);
  const content = await payload.create({
    collection: "partner-content",
    data: {
      title: "Buy a book",
      adCopy: "Books",
      condition: "Buy a book",
      type: "book",
      partner: ids.partner,
      points: 50,
      placements: ["points-mall-books"],
      status: "draft",
    } as never,
  });
  ids.content = String(content.id);
  ids.ada = await addUser("ada");
  ids.bola = await addUser("bola");
}, 120_000);

afterAll(async () => {
  await payload?.destroy();
});

describe("confirmConversion, against a real database", () => {
  test("pays once, and never twice for one order number", async () => {
    const first = await addClick(ids.ada as string);
    const second = await addClick(ids.ada as string);
    const other = await addClick(ids.bola as string);

    // Two clicks of one user confirmed together: only one may pay.
    const results = await Promise.all(
      [first, second].map((conversionId) =>
        confirmConversion(payload, { conversionId, orderNumber: "ORD-9" })
      )
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);

    expect(
      await confirmConversion(payload, {
        conversionId: other,
        orderNumber: "ord-9",
      })
    ).toMatchObject({ ok: false, status: 409 });
    expect(
      await confirmConversion(payload, {
        conversionId: other,
        orderNumber: "ORD-10",
      })
    ).toMatchObject({ ok: true, points: 50 });

    const paid = await payload.find({
      collection: "activities",
      where: { user: { in: [ids.ada, ids.bola] } },
      depth: 0,
    });
    expect(paid.docs.map((doc) => doc.point)).toEqual([50, 50]);
  });
});

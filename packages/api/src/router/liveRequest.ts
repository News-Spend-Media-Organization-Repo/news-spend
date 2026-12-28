import { NIGERIAN_STATES } from "@news-spend-media/payload/liveRequest/areas";
import { openapi } from "@orpc/openapi";
import { ORPCError } from "@orpc/server";
import type { Payload } from "payload";
import z from "zod";

import { protectedNoGuestProcedure, publicProcedure } from "../index";
import { createRateLimitMiddleware } from "../lib/ratelimit";
import { createWitnessReport, ReportInput } from "./report";

const id = z.string().uuid();
const isSampleRequest = (title: string) => /^\[SAMPLE\]\s*/i.test(title);

async function openRequest(payload: Payload, requestId: string) {
  const doc = await payload.findByID({
    collection: "live-requests",
    id: requestId,
    depth: 0,
    disableErrors: true,
  });
  if (
    !doc ||
    doc.status !== "open" ||
    Date.parse(doc.closesAt) <= Date.now() ||
    isSampleRequest(doc.title)
  ) {
    throw new ORPCError("NOT_FOUND", {
      message: "This request has closed.",
    });
  }
  return doc;
}

async function areaFor(payload: Payload, userId: string) {
  const result = await payload.find({
    collection: "live-request-areas",
    where: { user: { equals: userId } },
    limit: 1,
    depth: 0,
  });
  return result.docs[0];
}

/** Only these fields are public; drafts and closed requests are never listed. */
const publicRequest = (doc: Awaited<ReturnType<typeof openRequest>>) => ({
  id: doc.id,
  title: doc.title,
  instructions: doc.instructions,
  state: doc.state,
  area: doc.area ?? "",
  closesAt: doc.closesAt,
});

const list = publicProcedure.handler(async ({ context }) => {
  const [requests, area] = await Promise.all([
    context.payload.find({
      collection: "live-requests",
      where: {
        and: [
          { status: { equals: "open" } },
          { closesAt: { greater_than: new Date().toISOString() } },
        ],
      },
      sort: "-createdAt",
      limit: 50,
      depth: 0,
    }),
    context.user && !context.user.isAnonymous
      ? areaFor(context.payload, context.user.id)
      : undefined,
  ]);
  return {
    myState: area?.state ?? null,
    items: requests.docs
      .filter((request) => !isSampleRequest(request.title))
      .map(publicRequest),
  };
});

const detail = publicProcedure
  .input(z.object({ id }))
  .handler(async ({ context, input }) => {
    const { payload } = context;
    const request = await openRequest(payload, input.id);
    const userId = context.user?.isAnonymous ? undefined : context.user?.id;
    const reports = await payload.find({
      collection: "witness-reports",
      where: {
        and: [
          { liveRequest: { equals: request.id } },
          { reviewStatus: { in: ["checking", "verified"] } },
        ],
      },
      sort: "-createdAt",
      limit: 30,
      depth: 0,
    });
    const count = async (report: string, answer: "seen" | "not-seen") => {
      const result = await payload.count({
        collection: "live-request-confirmations",
        where: {
          and: [{ report: { equals: report } }, { answer: { equals: answer } }],
        },
      });
      return result.totalDocs;
    };
    const updates = await Promise.all(
      reports.docs.map(async (report) => {
        const mine = userId
          ? await payload.find({
              collection: "live-request-confirmations",
              where: { key: { equals: `${userId}:${report.id}` } },
              limit: 1,
              depth: 0,
            })
          : undefined;
        const reporter =
          typeof report.reporter === "string"
            ? report.reporter
            : report.reporter?.id;
        // Never add the reporter's name, files or raw description here.
        return {
          id: report.id,
          summary: report.publicSummary ?? "",
          verified: report.reviewStatus === "verified",
          seen: await count(report.id, "seen"),
          notSeen: await count(report.id, "not-seen"),
          myAnswer: mine?.docs[0]?.answer ?? null,
          mine: Boolean(userId) && reporter === userId,
        };
      })
    );
    return { ...publicRequest(request), updates };
  });

const setArea = protectedNoGuestProcedure
  .input(z.object({ state: z.enum(NIGERIAN_STATES).nullable() }))
  .handler(async ({ context, input }) => {
    const { payload } = context;
    const existing = await areaFor(payload, context.user.id);
    if (!input.state) {
      if (existing) {
        await payload.delete({
          collection: "live-request-areas",
          id: existing.id,
        });
      }
    } else if (existing) {
      await payload.update({
        collection: "live-request-areas",
        id: existing.id,
        data: { state: input.state },
      });
    } else {
      await payload.create({
        collection: "live-request-areas",
        data: { user: context.user.id, state: input.state },
      });
    }
    return { state: input.state };
  });

const submit = protectedNoGuestProcedure
  .use(
    createRateLimitMiddleware({
      name: "live-request-submit",
      maxRequests: 5,
      window: 60_000,
    })
  )
  .meta(openapi({ method: "POST", path: "/live-request/submit" }))
  // The name comes from the account, so it cannot be typed in by the sender.
  .input(ReportInput.omit({ name: true }).extend({ requestId: id }))
  .handler(async ({ context, input, errors }) => {
    const { requestId, ...report } = input;
    if (!report.files.length) {
      throw new ORPCError("BAD_REQUEST", {
        message: "Attach a photo or video.",
      });
    }
    await openRequest(context.payload, requestId);
    const created = await createWitnessReport(
      context.payload,
      {
        ...report,
        name: context.user.name,
        liveRequest: requestId,
        reporter: context.user.id,
      },
      (options) => errors.INTERNAL_SERVER_ERROR(options)
    );
    return { id: created.id };
  });

const confirm = protectedNoGuestProcedure
  .use(
    createRateLimitMiddleware({
      name: "live-request-confirm",
      maxRequests: 20,
      window: 60_000,
    })
  )
  .input(z.object({ reportId: id, answer: z.enum(["seen", "not-seen"]) }))
  .handler(async ({ context, input }) => {
    const { payload } = context;
    const report = await payload.findByID({
      collection: "witness-reports",
      id: input.reportId,
      depth: 0,
      disableErrors: true,
    });
    const requestId =
      typeof report?.liveRequest === "string"
        ? report.liveRequest
        : report?.liveRequest?.id;
    if (
      !(
        report &&
        requestId &&
        ["checking", "verified"].includes(report.reviewStatus ?? "")
      )
    ) {
      throw new ORPCError("NOT_FOUND");
    }
    await openRequest(payload, requestId);
    const reporter =
      typeof report.reporter === "string"
        ? report.reporter
        : report.reporter?.id;
    if (reporter === context.user.id) {
      throw new ORPCError("BAD_REQUEST", {
        message: "You can't confirm your own report.",
      });
    }
    const key = `${context.user.id}:${report.id}`;
    const existing = await payload.find({
      collection: "live-request-confirmations",
      where: { key: { equals: key } },
      limit: 1,
    });
    const previous = existing.docs[0];
    if (previous) {
      await payload.update({
        collection: "live-request-confirmations",
        id: previous.id,
        data: { answer: input.answer },
      });
    } else {
      await payload.create({
        collection: "live-request-confirmations",
        data: {
          report: report.id,
          user: context.user.id,
          answer: input.answer,
          key,
        },
      });
    }
    return { answer: input.answer };
  });

export const liveRequestRouter = { list, detail, setArea, submit, confirm };

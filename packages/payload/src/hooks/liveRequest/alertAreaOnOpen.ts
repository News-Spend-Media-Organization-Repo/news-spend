import type { CollectionAfterChangeHook } from "payload";

import { NATIONWIDE } from "../../liveRequest/areas";

/** Alert the readers who chose this state, the first time a request opens. */
export const alertAreaOnOpen: CollectionAfterChangeHook = async ({
  doc,
  previousDoc,
  req,
}) => {
  if (doc.status !== "open" || previousDoc?.alertSentAt) {
    return doc;
  }
  const areas = await req.payload.find({
    collection: "live-request-areas",
    where: doc.state === NATIONWIDE ? {} : { state: { equals: doc.state } },
    depth: 0,
    pagination: false,
    req,
  });
  const users = areas.docs.map((area) =>
    typeof area.user === "string" ? area.user : area.user.id
  );
  if (!users.length) {
    return doc;
  }
  await req.payload.create({
    collection: "notifications",
    data: {
      _status: "published",
      type: "misc",
      targetType: "specific",
      specificUsers: users,
      title: "Live request: what's happening near you?",
      body: doc.title,
      deliveryAction: "send-now",
      data: { url: `https://link.newsspend.com/live-requests/${doc.id}` },
    },
    // Saving the request must not wait for the whole fan-out.
    context: { deferSend: true },
    req,
  });
  return doc;
};

import { sendNotification } from "@news-spend-media/payload/lib/send-notification";
import type { TicketOrder } from "@news-spend-media/payload/types";
import type { BasePayload } from "payload";

import { errorLabel } from "./errorLabel";

/**
 * Tell a buyer that the payment they were waiting on landed. A lost push is
 * acceptable, so a failure is logged and never retried or thrown.
 */
export async function notifyTicketPaid(
  payload: BasePayload,
  order: TicketOrder
): Promise<void> {
  try {
    const userId = typeof order.user === "string" ? order.user : order.user?.id;
    if (!(userId && order.reference)) {
      return;
    }

    const { docs: pushTokens } = await payload.find({
      collection: "push-tokens",
      where: { user: { equals: userId } },
      depth: 0,
    });
    if (!pushTokens.length) {
      return;
    }

    await sendNotification({
      pushTokens,
      title: "Your tickets are confirmed",
      body: order.eventName
        ? `${order.eventName}: open your ticket in NewsSpend.`
        : "Open your ticket in NewsSpend.",
      data: { url: `events/order/${encodeURIComponent(order.reference)}` },
      publish: true,
    });
  } catch (error) {
    console.warn("[events] payment confirmed push failed", {
      reference: order.reference,
      error: errorLabel(error),
    });
  }
}

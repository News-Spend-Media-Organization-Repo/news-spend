import type { PushToken } from "../payload-types";

export async function sendNotification({
  pushTokens,
  title,
  body,
  data,
  publish,
}: {
  pushTokens: PushToken[];
  title: string;
  body: string;
  data: Record<string, unknown>;
  /**
   * Publish for these users only, and send from the push queue instead of
   * before returning. Without it the row is a draft, which is never sent.
   */
  publish?: boolean;
}) {
  if (!pushTokens.length) {
    return;
  }

  const { getPayload } = await import("../lib/getPayload");
  const payload = await getPayload();

  // Extract unique user IDs from the push token docs
  const userIds = [
    ...new Set(
      pushTokens
        .map((t) =>
          typeof t.user === "object" && t.user !== null
            ? (t.user as { id: string }).id
            : (t.user as string | null | undefined)
        )
        .filter((id): id is string => !!id)
    ),
  ];

  // An empty "specific" audience is not one to publish.
  if (publish && !userIds.length) {
    return;
  }

  await payload.create({
    collection: "notifications",
    data: {
      specificUsers: userIds,
      title,
      body,
      priority: "high",
      sound: true,
      data: data ?? {},
      ...(publish
        ? {
            _status: "published" as const,
            deliveryAction: "send-now" as const,
            targetType: "specific" as const,
          }
        : {}),
    },
    ...(publish ? { context: { deferSend: true } } : {}),
  });
}

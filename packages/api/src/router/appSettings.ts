import {
  type AppSettingsDoc,
  type FeatureFlags,
  type HomeFeedSettings,
  resolveFeatureFlags,
  resolveHomeFeed,
  resolveShareMessage,
} from "@news-spend-media/payload/lib/appSettings";
import { openapi } from "@orpc/openapi";
import type { BasePayload } from "payload";
import z from "zod";

import { publicProcedure } from "..";

/**
 * The last successfully read message. A failed read must not blank the share
 * screen or flip it to a stale default, so this outlives the request.
 */
let lastGood: string | null = null;

export function resetShareMessageCache(): void {
  lastGood = null;
}

export async function readShareMessage(payload: BasePayload): Promise<string> {
  try {
    const doc = (await payload.findGlobal({
      slug: "app-settings",
      depth: 0,
    })) as AppSettingsDoc;
    lastGood = resolveShareMessage(doc);
    return lastGood;
  } catch (error) {
    console.error(
      "Could not read app settings, using the last known share message:",
      error
    );
    return lastGood ?? resolveShareMessage(null);
  }
}

const getShareMessage = publicProcedure
  .meta(
    openapi({
      method: "GET",
      path: "/app-settings/share-message",
      tags: ["app-settings"],
      summary: "The invitation text shared from the Share App screen",
    })
  )
  .output(z.object({ message: z.string() }))
  .handler(async ({ context }) => ({
    message: await readShareMessage(context.payload),
  }));

let lastGoodFlags: FeatureFlags | null = null;

export function resetFeatureFlagsCache(): void {
  lastGoodFlags = null;
}

/**
 * Unlike the share message there is no safe default to answer with: "off"
 * would hide a feature that is live. With nothing read yet this throws, and
 * the app keeps the flags it last saved.
 */
export async function readFeatureFlags(
  payload: BasePayload
): Promise<FeatureFlags> {
  try {
    const doc = (await payload.findGlobal({
      slug: "app-settings",
      depth: 0,
    })) as AppSettingsDoc;
    lastGoodFlags = resolveFeatureFlags(doc);
    return lastGoodFlags;
  } catch (error) {
    if (lastGoodFlags) {
      return lastGoodFlags;
    }
    throw error;
  }
}

let lastGoodHomeFeed: HomeFeedSettings | null = null;

export function resetHomeFeedCache(): void {
  lastGoodHomeFeed = null;
}

/** Home must load even when this cannot be read, so it falls back to usual. */
export async function readHomeFeedSettings(
  payload: BasePayload
): Promise<HomeFeedSettings> {
  try {
    const doc = (await payload.findGlobal({
      slug: "app-settings",
      depth: 0,
    })) as AppSettingsDoc;
    lastGoodHomeFeed = resolveHomeFeed(doc);
    return lastGoodHomeFeed;
  } catch {
    return lastGoodHomeFeed ?? resolveHomeFeed(null);
  }
}

const getFeatureFlags = publicProcedure
  .meta(
    openapi({
      method: "GET",
      path: "/app-settings/feature-flags",
      tags: ["app-settings"],
      summary: "Which optional parts of the app are turned on",
    })
  )
  .output(z.object({ events: z.boolean() }))
  .handler(({ context }) => readFeatureFlags(context.payload));

export const appSettingsRouter = { getShareMessage, getFeatureFlags };

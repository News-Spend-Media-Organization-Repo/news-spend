import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * How far out of step Shows' clock may be, in seconds. Five minutes matches the
 * other webhook verifiers here and stops a captured request being replayed
 * indefinitely.
 */
export const SHOWS_SIGNATURE_TOLERANCE_SECONDS = 300;

const SIGNATURE_VERSION = "v1";
const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const TIMESTAMP_PATTERN = /^\d{1,12}$/;
const HEX_PATTERN = /^[0-9a-f]{64}$/;
const SECRET_BYTES = 32;

/**
 * The exact string Shows signs: `v1.{timestamp}.{key_id}.` followed by the raw
 * body bytes (webhooks.md, "Verifying signatures")
 */
export function showsSignaturePayload(
  timestamp: string,
  keyId: string,
  rawBody: string
): string {
  return `${SIGNATURE_VERSION}.${timestamp}.${keyId}.${rawBody}`;
}

/**
 * The verdict on a webhook's signature.
 *
 * `stale` is separate from `bad` because the signature itself is genuine: a
 * retry can succeed once the clock catches up or Shows resends, whereas a bad
 * signature will never become valid.
 */
export type ShowsSignatureResult = "ok" | "bad" | "stale";

/**
 * Shows' signing secret is base64url for 32 raw bytes. Keying the HMAC with the
 * secret's text instead gives a different digest, so a secret that does not
 * decode to exactly 32 bytes is a configuration fault, not a forged request.
 */
export function showsSigningKey(secret: string): Buffer | null {
  const key = Buffer.from(secret, "base64url");
  return key.length === SECRET_BYTES ? key : null;
}

let loggedMisconfiguredSecret = false;

/** A reason is safe to log: it names the check, never the header value. */
function bad(reason: string, header?: string): "bad" {
  console.warn("[events] Shows webhook signature check failed", {
    reason,
    ...(header ? { header } : {}),
  });
  return "bad";
}

/**
 * Whether a webhook request really came from Shows.
 *
 * The signature covers the raw bytes exactly as received, so the caller must
 * verify before parsing anything out of the body. Missing or malformed headers
 * are `bad`; `expectedKeyId` is optional because v1 holds a single signing key,
 * and only proves which key signed when Shows issues more than one.
 *
 * The timestamp window is checked after the HMAC so a forged request with an
 * old timestamp is still `bad`; only a genuine signature can be `stale`.
 */
export function verifyShowsSignature(
  rawBody: string,
  headers: Headers,
  secret: string,
  nowSeconds: number,
  expectedKeyId: string | null = null
): ShowsSignatureResult {
  const key = showsSigningKey(secret);
  if (!key) {
    // A rotated, truncated or copied-with-quotes secret is ours to fix. Warn
    // once so a broken deployment is visible without logging every delivery.
    if (!loggedMisconfiguredSecret) {
      loggedMisconfiguredSecret = true;
      console.warn(
        "[events] Shows webhook secret is not base64url for 32 bytes; every delivery will be rejected"
      );
    }
    return "bad";
  }

  const keyId = headers.get("shows-webhook-key-id")?.trim();
  if (!keyId) {
    return bad("missing header", "Shows-Webhook-Key-Id");
  }
  if (!KEY_ID_PATTERN.test(keyId)) {
    return bad("key id format");
  }
  if (expectedKeyId !== null && keyId !== expectedKeyId) {
    return bad("key id mismatch");
  }

  const timestamp = headers.get("shows-webhook-timestamp")?.trim();
  if (!timestamp) {
    return bad("missing header", "Shows-Webhook-Timestamp");
  }
  if (!TIMESTAMP_PATTERN.test(timestamp)) {
    return bad("timestamp format");
  }

  const sent = Number(timestamp);
  if (!Number.isSafeInteger(sent)) {
    return bad("timestamp format");
  }

  const signature = headers.get("shows-webhook-signature")?.trim();
  if (!signature) {
    return bad("missing header", "Shows-Webhook-Signature");
  }
  if (!signature.startsWith(`${SIGNATURE_VERSION}=`)) {
    return bad("signature format");
  }

  const received = signature.slice(SIGNATURE_VERSION.length + 1);
  if (!HEX_PATTERN.test(received)) {
    return bad("signature format");
  }

  const expected = createHmac("sha256", key)
    .update(showsSignaturePayload(timestamp, keyId, rawBody), "utf-8")
    .digest("hex");

  // Both sides are 64 lowercase hex characters, so a length mismatch is
  // already impossible here; timingSafeEqual still needs them equal to throw.
  if (
    !timingSafeEqual(
      Buffer.from(expected, "utf-8"),
      Buffer.from(received, "utf-8")
    )
  ) {
    return bad("hmac mismatch");
  }

  return Math.abs(nowSeconds - sent) > SHOWS_SIGNATURE_TOLERANCE_SECONDS
    ? "stale"
    : "ok";
}

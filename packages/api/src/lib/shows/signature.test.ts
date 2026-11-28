import { describe, expect, it } from "bun:test";
import { createHmac } from "node:crypto";

import { verifyShowsSignature } from "./signature";

/**
 * Shows signs `v1.<timestamp>.<key_id>.<rawBody>` with HMAC-SHA256, keyed by
 * the signing secret decoded from base64url to its 32 bytes, and sends it as
 * `v1=<lowercase hex>` (docs/vendors/shows/webhooks.md). The clock is a
 * parameter, so the window is tested without sleeping.
 */

const SECRET = Buffer.alloc(32, 7).toString("base64url");
const OTHER_SECRET = Buffer.alloc(32, 9).toString("base64url");
const KEY_ID = "key_test_1";
const NOW = 1_700_000_000;
const BODY = JSON.stringify({ id: "evt_1", type: "order.transitioned" });
const TAMPERED = JSON.stringify({ id: "evt_1", type: "order.refunded" });

function sign({
  rawBody = BODY,
  timestamp = String(NOW),
  keyId = KEY_ID,
  secret = SECRET,
}: {
  rawBody?: string;
  timestamp?: string;
  keyId?: string;
  secret?: string;
} = {}): string {
  const digest = createHmac("sha256", Buffer.from(secret, "base64url"))
    .update(`v1.${timestamp}.${keyId}.${rawBody}`, "utf-8")
    .digest("hex");
  return `v1=${digest}`;
}

function headers({
  timestamp = String(NOW),
  keyId = KEY_ID,
  signature,
}: {
  timestamp?: string | null;
  keyId?: string | null;
  signature?: string | null;
} = {}): Headers {
  const result = new Headers();

  if (timestamp !== null) {
    result.set("Shows-Webhook-Timestamp", timestamp);
  }
  if (keyId !== null) {
    result.set("Shows-Webhook-Key-Id", keyId);
  }

  const value =
    signature === undefined
      ? timestamp === null || keyId === null
        ? null
        : sign({ timestamp, keyId })
      : signature;
  if (value !== null) {
    result.set("Shows-Webhook-Signature", value);
  }

  return result;
}

function verify(
  input: {
    rawBody?: string;
    headers?: Headers;
    secret?: string;
    now?: number;
  } = {},
  expectedKeyId: string | null = null
): "ok" | "bad" | "stale" {
  return verifyShowsSignature(
    input.rawBody ?? BODY,
    input.headers ?? headers(),
    input.secret ?? SECRET,
    input.now ?? NOW,
    expectedKeyId
  );
}

describe("verifyShowsSignature", () => {
  it("accepts the signature Shows would send", () => {
    expect(verify()).toBe("ok");
  });

  it("rejects the old `<timestamp>.<body>` composition keyed by the text", () => {
    // The bug that rejected every live webhook: the pre-fix composition.
    const digest = createHmac("sha256", SECRET)
      .update(`${NOW}.${BODY}`, "utf-8")
      .digest("hex");

    expect(verify({ headers: headers({ signature: `v1=${digest}` }) })).toBe(
      "bad"
    );
  });

  it("rejects a secret that is not 32 bytes of base64url", () => {
    expect(verify({ secret: "whsec_shows_test" })).toBe("bad");
    expect(verify({ secret: Buffer.alloc(31, 7).toString("base64url") })).toBe(
      "bad"
    );
  });

  it("accepts a timestamp exactly on the 300-second edge", () => {
    const timestamp = String(NOW - 300);

    expect(verify({ headers: headers({ timestamp }) })).toBe("ok");
  });

  it("calls a signature 301 seconds old stale", () => {
    const timestamp = String(NOW - 301);

    expect(verify({ headers: headers({ timestamp }) })).toBe("stale");
  });

  it("calls a timestamp 301 seconds in the future stale", () => {
    const timestamp = String(NOW + 301);

    expect(verify({ headers: headers({ timestamp }) })).toBe("stale");
  });

  it("calls an old timestamp with a forged signature bad, not stale", () => {
    // The window is checked after the HMAC, so an attacker cannot ask for a
    // retry by sending an old timestamp with a signature they made up.
    const timestamp = String(NOW - 301);

    expect(
      verify({
        headers: headers({ timestamp, signature: `v1=${"a".repeat(64)}` }),
      })
    ).toBe("bad");
  });

  it("rejects a timestamp that is not a number", () => {
    const timestamp = "now";

    expect(verify({ headers: headers({ timestamp }) })).toBe("bad");
  });

  it("rejects a signature computed for another body", () => {
    expect(
      verify({ rawBody: TAMPERED, headers: headers({ signature: sign() }) })
    ).toBe("bad");
  });

  it("rejects a signature made with another secret", () => {
    expect(
      verify({
        headers: headers({ signature: sign({ secret: OTHER_SECRET }) }),
      })
    ).toBe("bad");
  });

  it("rejects a signature signed for another key id", () => {
    expect(
      verify({ headers: headers({ signature: sign({ keyId: "key_other" }) }) })
    ).toBe("bad");
  });

  it("rejects a signature without the v1 prefix", () => {
    const signature = sign().slice("v1=".length);

    expect(verify({ headers: headers({ signature }) })).toBe("bad");
  });

  it("rejects uppercase hex", () => {
    const signature = `v1=${sign().slice("v1=".length).toUpperCase()}`;

    expect(verify({ headers: headers({ signature }) })).toBe("bad");
  });

  it("rejects a truncated signature", () => {
    expect(verify({ headers: headers({ signature: "v1=abc123" }) })).toBe(
      "bad"
    );
  });

  it("rejects a missing signature", () => {
    expect(verify({ headers: headers({ signature: null }) })).toBe("bad");
  });

  it("rejects a missing timestamp", () => {
    expect(verify({ headers: headers({ timestamp: null }) })).toBe("bad");
  });

  it("rejects a missing key id", () => {
    expect(verify({ headers: headers({ keyId: null }) })).toBe("bad");
  });

  it("rejects a malformed key id", () => {
    expect(verify({ headers: headers({ keyId: "key with spaces" }) })).toBe(
      "bad"
    );
  });

  it("rejects a different key id when one is expected", () => {
    expect(verify({}, "key_rotated")).toBe("bad");
    expect(verify({}, KEY_ID)).toBe("ok");
  });

  it("rejects an empty secret", () => {
    expect(verify({ secret: "" })).toBe("bad");
  });
});

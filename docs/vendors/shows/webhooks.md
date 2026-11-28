Webhooks notify your server about orders, refunds, purchase expiry, event changes, sold-out inventory and commission payouts. Create one with **Add endpoint** on the **Webhooks** page, or on an app's **Webhooks** tab. The **Test mode** switch sets whether it is a live or a test webhook. Each URL webhook has its own signing secret, shown once when it is created or rotated.

## Test in the Sandbox

In the [Sandbox](/sandbox), choose the app and open **Webhooks > Preview**. Choose **Turn on preview** before running the guided purchase. Test deliveries are then signed, checked and shown there without your own server. Preview never shows its signing secret. Open a message for its headers, formatted content and signature result. **Copy raw content** keeps the exact signed bytes. **Send again** signs the same event again with the current key.

Preview messages are visible to members with webhook management access. They are retained for seven days, with at most 200 receipts per app. Resetting test data or disabling the app deletes them.

Use **Send to server** to add a public HTTPS address on port 443. Copy its signing secret once, choose an event type and send a test. The result shows HTTP status, duration and up to 8 KB of response text. Actual deliveries and retry counts appear below. Private addresses, redirects and invalid TLS certificates are rejected.

Synthetic sends have `Shows-Webhook-Test: true`. They use the selected event's shape with sample references and must not trigger business actions. They do not create orders, payouts, source events or delivery-queue entries, and they do not complete the setup track. Synthetic messages in preview are marked **Test event**. The generic test action on a workspace webhook page keeps its `webhook.test` envelope.

## Events

`order.transitioned` (schema version 1) reports order payment and fulfilment, event-booking fulfilment, payment-attempt payment and checkout-attempt changes. Refund changes arrive only as `refund.updated`.

**Compatibility notice, 16 October 2026:** Refund notifications no longer arrive as `order.transitioned` with `data.entity: refund_request`. Handle `refund.updated` instead. The refund data fields and aggregate version are unchanged. Do not wait for both types or process the same refund twice. The order-history API still includes refund transitions. See [versions and changes](03-versions.md#refund-webhook-change-16-october-2026).

\

The payload never contains customer contact details, addresses or ticket codes. Read the order from the API for its current state.

**Send test** on a webhook's page sends one `webhook.test` event with the same signature. It has `id`, `type`, `schema_version`, `environment`, `project` (the app) and `occurred_at`, and is not recorded as a delivery. Acknowledge it with any 2xx response and take no business action.

## Other alerts

All subscriptions receive these schema-version 1 events in their selected environment. They use the same envelope, signature, delivery history and retry controls as `order.transitioned`.

| Type | Aggregate | Data |
| --- | --- | --- |
| `purchase.expired` | `purchase` | `purchase`, `state: expired` |
| `refund.updated` | `order` | `purchase`, `entity: refund_request`, `dimension: refund`, `previous_state`, `state` |
| `event.updated` | `event` | `event`, `state: updated` |
| `event.cancelled` | `event` | `event`, `state: cancelled` |
| `inventory.sold_out` | `event` | `event`, `state: sold_out` |
| `earnings.paid` | `payout` | `payout`, `currency: NGN`, `scale: 2`, `amount_minor` |

Event and inventory alerts cover events used in the app's purchases, including private events. They contain the saved event reference, not private event content. Deleting an event counts as cancellation. Expiry or unpublishing produces `event.updated`.

Event changes are observed by the www maintenance worker. Changes between observations can be combined into one update. `inventory.sold_out` records a transition from available stock to no available stock, including active reservations. Restocking allows another sold-out alert. Read the catalogue for current availability. Sales close at the event's calculated end time.

Purchase expiry concerns an unaccepted selection. Committed orders keep their own payment and fulfilment lifecycle. Refund updates report each recorded refund state, including completion. A payout alert contains only the commission earnings paid for this app, not other apps' earnings, event proceeds or bank information. The payout reference identifies the organisation's grouped commission withdrawal.

Compare versions within an aggregate type and reference, using the same version for `event.updated` and `inventory.sold_out` from one observation. These are independent version sequences from order transitions. Process each event ID once, even when two types share a version.

## Email alerts

In **Settings > Email alerts**, each member can enable paid-order, completed-refund and commission-payout emails for the organisation. All three are off initially. Emails go to that member's current verified Shows email after membership, activity access and app approval are checked again. Changing email alert preferences cancels pending notifications from the previous preference version. No historical email backfill is sent when opting in.

Only live apps with `orders:read` access send agency emails. Test activity still produces test webhooks. Site operations notifications continue to use `SYSTEM_EMAIL`.

Paid-order and completed-refund emails include event names and the exact amount. Email timestamps use Nigeria time.

## Verifying signatures

Each request has three headers:

- `Shows-Webhook-Timestamp`: Unix time in seconds
- `Shows-Webhook-Key-Id`: the signing key's ID
- `Shows-Webhook-Signature`: `v1=` followed by a lowercase hex HMAC-SHA256

Compute the HMAC over `v1.{timestamp}.{key_id}.` followed by the exact request body bytes. The key is the signing secret decoded from base64url to its 32 bytes; using the secret's text as the key gives a different result.

\

Verify before parsing JSON. Reject requests outside a five-minute window.

## Handling deliveries

- Record each event `id` with its business effect in one transaction, and ignore an `id` you have already processed.
- Events can arrive out of order. Compare `aggregate.version` (a decimal string) instead of arrival time.
- Respond with 2xx within 10 seconds. Request bodies are at most 64 KiB.
- Redirects are not followed.

## Retries

Network errors and 408, 429 and 5xx responses are retried. Other responses are final. Shows makes up to eight attempts, starting 30 seconds apart and doubling each time, up to one hour between attempts. After the last attempt the delivery is marked failed. You can retry a failed delivery from its page in the portal.

## Rotating and revoking

Rotating creates a new signing secret; deliveries that already started can still use the previous key for a short time, so keep both while you switch. Revoking stops all pending retries.

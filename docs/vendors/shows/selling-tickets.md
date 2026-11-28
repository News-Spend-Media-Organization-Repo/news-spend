## Sell without code

1. Complete workspace and Ticketing approval, including the agency earnings choice.
2. Create an app with \

The app supplies the colour (**Widget branding**) and the approved earnings terms; the logo is your organisation's logo on Shows.ng. Branding is optional. These links require no API key, website registration or embed code. Each organisation has one storefront; saving later changes keeps its tracking code. Pausing stops new sales through its links. Sold or accepted orders keep their saved beneficiary and financial terms.

Buyers use the normal Shows event, cart and payment pages. Tracking links can promote public events outside the store's list. Private, removed, excluded or ended events cannot grant access or bypass checkout checks. Sales stay open during an event until its calculated end time.

**Orders > Tracking-link sales** lists these sales with event, item, quantity, payment state, earnings, reversals and paid earnings. Filter by app and dates; XLSX, PDF and CSV exports include every matching page. These buyers have no agency customer reference. Their orders are native Shows orders, not API purchases, and are not included in the API purchase endpoints, API monthly statement or purchase webhook/email stream. Organisation-wide balances and withdrawals remain on www.

## Sell through the API

This sequence needs an app with `events:read`, `purchases:write` and `orders:read`, and your organisation's website, set once under **Settings > Organisation**, as `origin`. Any page on that website can be the `return_url`.

## 1. Find events and inventory

```http
GET /v1/products/ticketing/events?on_sale=true&limit=10 HTTP/1.1
Authorization: Bearer {key}
```

Results include a starting ticket price, current availability, organiser name, description, end time, sales cutoff, event type, address and image gallery. List descriptions are capped at 1000 characters; `description_truncated` identifies a summary. Read `events/{event}` for the plain-text description, bounded to 65535 UTF-8 bytes. `sales_end_at` equals `ends_at`. Sales remain open after the event starts, including overnight and multi-day events, and close at its calculated end time. Stock or visibility changes can end availability earlier.

| Parameter                       | Values                                                                             |
| ------------------------------- | ---------------------------------------------------------------------------------- |
| `q`                             | Literal search text, up to 100 characters                                          |
| `place`, `category`             | Existing location and category filters                                             |
| `starts_after`, `starts_before` | ISO date/time with UTC or an explicit offset                                       |
| `free`                          | Events with a free ticket type; combine with `on_sale` when needed                 |
| `on_sale`                       | `true` for buyable ticket inventory; `false` for events without a current offer    |
| `limit`                         | 1 to 100, capped by the current staff maximum                                      |
| `sort`                          | `starts_at` (default), `updated_at` (newest first), `price` (lowest first), `name` |
| `display_currency`              | Enabled www currency such as `NGN` or `USD`; required for `sort=price`             |
| `changed_since`                 | Inclusive ISO date/time for event details, prices and inventory changes            |

Shows picks which events partners get and in what order. Filters only narrow that list, and the selected sort applies within Shows' order. A list is one page of up to the staff maximum; there is no next page. Ties use an internal stable position. `price_from` is an exact native-currency minor-unit string for the cheapest currently buyable ticket. Zero means free. `display_price_from` converts that price to `display_currency` using www's raw display rates and exact half-up rounding. Both the sort and displayed amount use that conversion. The selected currency is also accepted on `events/{event}`. Conversion is indicative: checkout fees, currency charges and agency earnings are only final in the checkout quote. `paid_price_from` is the cheapest available ticket priced above zero; `display_paid_price_from` converts it to the selected display currency. Both are null when no paid tickets are available. When `price_from` is zero and `paid_price_from` exists, cards show "Free & from" followed by the paid starting price.

`availability` is `on_sale`, `sold_out` or `not_on_sale`. Active stock reservations and seat holds affect the result; expired holds stop consuming stock without waiting for cleanup. These are public snapshots, not a promise or reservation. Add-ons alone do not make an event on sale.

For incremental refresh, save the response's `checked_at` and send it as `changed_since` on the next refresh. The boundary is inclusive, so replace cached rows by `reference`. `next_cursor` is always null.

Incremental discovery returns only currently visible, upcoming events. It does not publish deleted or newly private references. Refresh the full eligible catalogue periodically to remove those entries, and recheck an event before offering checkout. A changed-since response never grants access to an event.

Read the event's dates before selecting inventory:

```http
GET /v1/products/ticketing/events/{event}/sessions HTTP/1.1
Authorization: Bearer {key}
```

Choose a returned session `reference` and `revision`. Follow `next_page` with the same `schedule_revision` to read later pages. Display the returned timezone with the date. Sessions are dates of one event, not separate event references.

Then read that session's inventory:

```http
GET /v1/products/ticketing/events/{event}/inventory?session={session}&session_revision={revision} HTTP/1.1
Authorization: Bearer {key}
```

Inventory references look like `ticket:...` or `addon:...`. Copy them from responses rather than building them yourself. Follow `next_cursor` with the same filters to read further pages.

On `session_changed`, refresh the dates and inventory, show the changed date to the customer and require a new selection. Do not silently choose a replacement. Older clients may omit a session only when www can resolve one unambiguous supported date; a recurring event returns `session_required` instead of selecting its first date. Retrying a committed purchase retains its accepted date.

## 2. Open hosted checkout

Your server sends a stable reference for the customer from your own system, plus their name, email and phone. Customers do not need a Shows account. A matching email never links your customer to a Shows account.

\

Store `data.purchase` with your cart and redirect that customer to `data.checkout_url`. The buyer selects currency and payment method and sees the subtotal, payment charge and estimated total, then reviews the final quote on Shows. Buyers see your markup as **Service fee**. Creating checkout does not reserve stock or charge the buyer.

Creation checks current stock and active reservations. If the requested quantity is unavailable, HTTP 422 `insufficient_stock` reports the remaining quantity. Availability can change before payment, so Shows checks again when quoting and accepting the booking.

Keep the URL private. It includes payment access that expires within ten minutes. Shows removes access from browser history before opening payment. Return it only to the customer who owns the cart, use `Cache-Control: no-store`, and exclude it from logs and analytics.

If your request times out, retry with the same idempotency key and body. A retry returns access to the same purchase and resumes an existing order. To change items, use the purchase update API. An expired selection requires a new checkout identity.

## 3. Control checkout steps when needed

Creation saves a draft selection. It does not validate coupon eligibility, purchase limits or required seats. Request a quote to validate these selections and reserve inventory before payment.

Read `GET /v1/products/ticketing/purchases/{purchase}/payment-estimates?currency=NGN` to show each method's fee and total before quoting. NGN methods are `manual` and `paystack`; supported foreign currencies use `stripe`. Unavailable methods have null amounts and a reason. Estimates use current prices, coupon discounts, agency markup and www payment settings. They do not reserve stock or guarantee the price. Quote before accepting payment.

A rejected quote returns HTTP 422 with a specific error code:

All field values are strings. A new quote rechecks stock and payment availability.

Payment always happens in the official Shows interface. Your server checks that the customer owns the purchase, then requests short-lived payment access:

\

Return the `data` object to that customer's browser with `Cache-Control: no-store` and pass it to the payment widget. See [Payment and confirmation](payment-and-confirmation).

## 4. Confirm the order

After payment, read the purchase. `data.order_reference` is set once an order is committed:

```http
GET /v1/products/ticketing/purchases/{purchase} HTTP/1.1
Authorization: Bearer {key}
```

Then read the confirmation for its payment, fulfilment and delivery state:

```http
GET /v1/products/ticketing/purchases/{purchase}/confirmation/{order} HTTP/1.1
Authorization: Bearer {key}
```

A missing response is not a failed booking. Read the purchase again before deciding anything.

## 5. Delivery details

When an order includes physical delivery, `delivery_state` is `details_required` after confirmation. The official confirmation screen collects the address. If you render your own confirmation, submit the address with `POST /v1/products/ticketing/purchases/{purchase}/delivery`, using a country from the purchase's delivery options.

## Orders and earnings

`orders`, `orders/{order}`, `orders/{order}/history`, `orders/{order}/issued-items` and `earnings` are available under `/v1/products/ticketing` with `orders:read`. They only return the app and environment of the key. Earnings shown here are captured, reversed and net amounts per order; they are not a withdrawable balance.

See [Sales records and statements](04-sales-records.md) for search, customer history, per-event totals, CSV exports and Nigeria monthly financial statements.

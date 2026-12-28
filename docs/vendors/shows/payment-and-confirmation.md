You own the storefront. Shows owns payment collection, verification and the confirmation screen. Customers do not need a Shows account.

For hosted checkout with one server call, send the customer and items to `POST /v1/products/ticketing/checkouts` and redirect that customer to `data.checkout_url`. Shows collects the currency and method choice, displays the charges and requests the final quote. See [Selling tickets](selling-tickets) for the request and retry rules.

## Embedded or full page

Pass the payment access from your server to one of these:

\

Both use the same purchase and the same payment rules. The hosted helper submits a form, so the access token never appears in a URL. Do not log the token or store it in the browser.

`mountPayment` accepts an optional `title` for the frame's accessible name, up to 150 characters.

## What Shows decides

Shows chooses the available payment methods, calculates charges and your commission or markup (shown to buyers as **Service fee**), collects and verifies payment, and issues tickets. Messages from the frame and visits to your return page are signals for your interface. They are not proof of payment: read the purchase from your server.

## Resuming payment

If a customer leaves after an order is created, request payment access again with the order:

Resuming never creates another order.

## Confirmation screen

The payment screen shows the confirmation itself. To show confirmation separately, request access from your server:

\

Then call `mountConfirmation` or `openHostedConfirmation`. Confirmation access can collect delivery details but cannot start a payment.

The confirmation response includes a bounded `summary` of accepted order items, including tickets before issuance. Each item can carry its booked session reference, revision, timezone and UTC `starts_at`/`ends_at`. Add-ons carry the same timing in `addons[].session`. The hosted screens display each interval in its booked timezone.

`current_session` carries the published timing and lifecycle for that same session, separately from the accepted snapshot. Pending proposals are excluded. The screens distinguish updated and booked dates, show cancelled/ended/unavailable states and leave other sessions unchanged. A null current projection means its mapping still needs review; it does not authorize using parent-event dates.

Cancellation does not prove a refund. Missing historical session evidence remains unavailable; it is never replaced with current event dates. Read `payment_state` and `fulfilment_state` separately. An item in the summary is not proof that its ticket has been issued.

## Native apps

Your backend creates the purchase and requests payment access. Open an HTTPS handoff page on your
organisation's website in the device browser. That page POSTs the access token to the
Shows-hosted payment screen. Keep the app's key on your backend and keep
the access token out of URLs, logs and browser storage.

Use a page on your organisation's website as the return page. Custom app schemes are not accepted
as Shows return URLs. An app link can reopen your app from that page, but the return
is only a navigation signal. Retrieve purchase and payment state through your
backend before showing a confirmed booking. Resume a committed order through new
payment access; do not create a replacement order because the browser closed.

The same REST contract supports any backend language. A React component or Shows
storefront widget is optional. Payment collection stays in the official Shows
interface. Native WebView and app-link behaviour must be tested in the target app;
local acceptance covers the HTTP handoff contract, not an iOS or Android app.

## Test environment

With a test key, payments are simulated. No money moves and no real tickets are issued. Reset an app's test data from the app's **Settings** tab with **Test mode** on.

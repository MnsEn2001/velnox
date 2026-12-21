# Checkout quotes (staging only)

This adds persisted snapshots and buyer-owned carrier selections per shop to the live PostgreSQL cart. It does not create orders, reserve inventory, calculate commercial taxes/fees, book a shipment, or make payments. A selected quote must not be shown as a confirmed purchase. Do not use this rate mechanism in production.

## Setup

Apply migration `database/migrations/0008_checkout_quotes.sql` through the existing migration command. Set `APP_ENV=staging` and configure the API origin's `CHECKOUT_STAGING_SHIPPING_OFFERS` environment variable. This intentionally fails closed on absent or invalid configuration and in production. Use approved staging labels and amounts; for local testing the following is an explicitly test-only rate, not a carrier integration:

```json
[{"offerId":"test-ground","carrierName":"QA test carrier","serviceName":"Ground staging","priceSatang":1575,"postalPrefix":"10"}]
```

Up to 50 configured unique offers; a 1–5 digit prefix must match the five-digit destination postcode. These are literal staging rates per store shipment, independent of package size/weight. Missing eligibility returns 409 rather than silently quoting free or invented shipping.

1. Authenticated buyer adds published, in-stock variants to `PUT /v1/cart/items/:variantId`.
2. Buyer requests `POST /v1/checkout/quotes` with only `{"postalCode":"10110"}`. The server groups by store, calculates item prices, and persists a 15-minute snapshot; creation capped at 20 quotes/buyer per 15 minutes.
3. Buyer sends `PUT /v1/checkout/quotes/:quoteId/selection` with one `{storeId,offerId}` per shipment in a `selections` array. Sends no price or owner overrides. The API validates current cart, product and store status, stock and rate configuration, then persists selected offers and integer-satang totals. Rounding applies once to the aggregate and is shown as platform-funded rounding discount.
4. `GET /v1/checkout/quotes/:quoteId` returns the owner's persisted snapshot while valid. Expired or modified offers/cart require a new quote; foreign quote IDs return 404.
5. Report checkout as **selected** only, not purchased/paid/shipped. The next order phase must revalidate quote and cart, add stock reservation with expiry/release and idempotency, and lock commercial address and provider integration before live use.

No delivery address or payment details are stored by this slice. Before enabling above a small staging QA cohort, define a short retention window and a scheduled DBA cleanup for expired rows, track service error rates and protect end-to-end gateway rate limits.

## Verification

Run `pnpm run typecheck`, `pnpm --filter @velnox/api run build`, and `pnpm run openapi:check`. Use a disposable PostgreSQL database for migration and integration tests. Run the migrations twice, then set `TEST_DATABASE_URL`, synthetic JWT/gateway test credentials, and run `pnpm --filter @velnox/api run test:integration`. For real HTTP through the local gateway use `VELNOX_QA_DISPOSABLE_DB=1 VELNOX_QA_CHECKOUT=1 node --import tsx scripts/catalog-role-http-smoke.mjs`; the smoke runner injects its own temporary staging rates and fake account data, and refuses a non-loopback database host. This verifies application-to-database behavior, not carrier booking, production Cloudflare, or a physical handset.

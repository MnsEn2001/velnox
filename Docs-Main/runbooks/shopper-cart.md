# Persistent buyer cart API

Migration `0007_shopper_cart.sql` is additive. Only a product variant and its quantity
are persisted, per authenticated buyer. The caller never sends an owner ID, store
ID, price, discount or shipping quote. The cart returns a current catalog view,
in THB satang, reflecting publication, approved store state and current stock.
Unavailable lines can be removed and are not counted in the subtotal. A line
for a hidden product does not disclose that product's metadata.

- `GET /v1/cart`
- `PUT /v1/cart/items/{variantId}` with `{"quantity": 1}` (absolute, 1–99)
- `DELETE /v1/cart/items/{variantId}` (idempotent)
- Use a current Bearer access token for the buyer, via the protected Velnox API.
  All successful responses are private and non-cacheable.

Mutations serialize by buyer to enforce at most 100 distinct lines even with
concurrent requests. No endpoint makes money move, reserves stock, confirms
an order, or selects a carrier. Checkout must obtain a fresh accepted price
and use a separate, transactional stock reservation against an approved order.
The existing public read-only catalog Worker must not host these routes.

Apply migrations in a disposable local PostgreSQL database before running
`pnpm --filter @velnox/api test:integration` with the corresponding
`TEST_DATABASE_URL`. For compiled gateway/Nest HTTP acceptance, call
`runCatalogCartHttpQa` from `scripts/catalog-cart-http-qa.mjs` in the existing
role smoke after publishing its synthetic test listing; both auth inputs
must be real access tokens for different synthetic active buyers.

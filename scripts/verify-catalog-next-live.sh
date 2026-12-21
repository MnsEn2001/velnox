#!/usr/bin/env bash
# Read-only HTTPS smoke for the isolated migration candidate. No production or token use.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
base="${VELNOX_NEXT_CATALOG_URL:?Set the verified next-staging Worker URL}"
shop="${VELNOX_NEXT_SHOP_ORIGIN:-https://velnox-shop-next-staging.pages.dev}"
[[ "$base" =~ ^https://velnox-catalog-next-staging\.[a-z0-9-]+\.workers\.dev$ ]]
[[ "$shop" =~ ^https://velnox-shop-next-staging(-[a-z0-9]+)?\.pages\.dev$ ]]
w="$(mktemp -d)"
trap 'rm -rf -- "$w"' EXIT
curl -fsS --max-time 15 "$base/health" >"$w/health"
curl -fsS --max-time 15 -D "$w/headers" -H "Origin: $shop" "$base/v1/catalog/products?limit=6" >"$w/catalog"
grep -Fqi "access-control-allow-origin: $shop" "$w/headers"
grep -qi '^x-robots-tag:.*noindex' "$w/headers"
node --input-type=module - "$base" "$w/catalog" >"$w/urls" <<'NODE'
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const [base,path]=process.argv.slice(2);
const {items,nextCursor}=JSON.parse(readFileSync(path,"utf8"));
assert.equal(items.length,6);
assert.equal(nextCursor,null);
for(const row of items) {
  assert.match(row.id,/^00000000-0000-4000-8000-00000000510[1-6]$/);
  assert.equal(new URL(row.imageUrl).origin,base);
  assert.match(new URL(row.imageUrl).pathname,/^\/demo\/(bag|audio|mug|lamp|shoes|care)\.png$/);
  assert.ok(Number.isSafeInteger(row.priceSatang)&&row.priceSatang>=0);
  console.log(row.id+" "+row.imageUrl);
}
NODE
while read -r id image; do
  curl -fsS --max-time 15 "$base/v1/catalog/products/$id" >"$w/detail"
  node -e 'const d=JSON.parse(require("fs").readFileSync(process.argv[1]));if(d.id!==process.argv[2]||!d.variants?.length)process.exit(1)' "$w/detail" "$id"
  curl -fsS --max-time 15 -D "$w/img-headers" "$image" >"$w/img"
  grep -qi '^content-type: image/png' "$w/img-headers"
  name="${image##*/}"
  cmp -s "$w/img" "apps/storefront-web/public/demo/$name"
done <"$w/urls"
status() { curl -sS --max-time 15 -o /dev/null -w '%{http_code}' "$@"; }
test "$(status -H 'Origin: https://untrusted.invalid' "$base/v1/catalog/products")" = 403
test "$(status "$base/v1/buyer/account")" = 404
test "$(status "$base/demo/private.png")" = 404
test "$(status -X POST "$base/v1/catalog/products")" = 405
echo "PASS live Cloudflare catalog: 6 Neon products, detail + variants, exact CORS, 6 R2 PNG byte matches, no buyer/write access"

# Role-based catalog acceptance against real HTTP

Run the actual Cloudflare gateway handler over a loopback HTTP listener, the
compiled NestJS origin, and a disposable migrated PostgreSQL. Start from the
Velnox workspace root:

```sh
pnpm --filter @velnox/api build
DATABASE_URL="$TEST_DATABASE_URL" pnpm run migrate
VELNOX_QA_DISPOSABLE_DB=1 node --import tsx scripts/catalog-role-http-smoke.mjs
```

Set `TEST_DATABASE_URL` to disposable PostgreSQL on numeric loopback (127.0.0.1)
only. The script refuses other hosts and requires the opt-in flag. The test
creates data; discard the database after execution. Do not point at existing
development, staging, or production data even if tunneled over loopback.

The harness registers real synthetic accounts via HTTP, grants the moderator
role and pre-approves test stores directly in disposable SQL, then uses normal
login, MFA enroll/activate/verify, authenticated seller submit, company approve,
and buyer/public reads through the real gateway and origin. It checks wrong
roles and tenants, duplicate reviews, publication visibility, one audit/outbox
record and session revocation. MFA uses a real recovery credential after a real
TOTP activation, not a pre-minted JWT. Credentials are generated per run and
never printed.

This verifies the built API flow in local integration, not Cloudflare live
routing or Neon hosted QA. Payment, shipping, media, and native-device flows
are not part of this check.

## Real Seller and Company browser QA (optional)

Requires local Playwright and Chromium, OpenSSL, and the migrated disposable
database above. Build the two static portals using a loopback-only management
origin; this is intentionally separate from the synthetic public catalog origin:

```sh
export VELNOX_QA_HTTPS_PORT=18449
NEXT_PUBLIC_VELNOX_MANAGEMENT_API_ORIGIN="https://127.0.0.1:$VELNOX_QA_HTTPS_PORT" \
NEXT_PUBLIC_VELNOX_API_ORIGIN=https://public-role-qa.invalid \
pnpm --filter @velnox/seller-web --filter @velnox/admin-web build

(
  umask 077
  certdir="$(mktemp -d)"
  trap 'rm -f "$certdir/server.key" "$certdir/server.crt"; rmdir "$certdir"' EXIT
  export VELNOX_QA_HTTPS_KEY="$certdir/server.key" VELNOX_QA_HTTPS_CERT="$certdir/server.crt"
  openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=127.0.0.1' \
    -addext 'subjectAltName=IP:127.0.0.1' -keyout "$VELNOX_QA_HTTPS_KEY" -out "$VELNOX_QA_HTTPS_CERT"
  VELNOX_QA_DISPOSABLE_DB=1 VELNOX_QA_BROWSER=1 node --import tsx scripts/catalog-role-http-smoke.mjs
)
```

Set `PLAYWRIGHT_MODULE` to the installed Playwright module path if it is not on
this repo’s Node resolution path. Optionally set `VELNOX_QA_CHROMIUM_MODULE` for a
supplied packaged headless Chromium. Set `VELNOX_QA_SELLER_OUT` and
`VELNOX_QA_ADMIN_OUT` only if different from the default static export folders.

This mode launches the two real static UI exports (no request interception), a
loopback HTTPS listener running the actual gateway handler, and the compiled
NestJS origin. It tries seller login/create/submit, company login with a real
MFA recovery challenge/review/approve, and confirms the exact product and price
on the public API. Both management portals check overflow and visible contents
at 390, 768 and 1440 CSS px; reload removes local sign-in state. The temporary
self-signed certificate is trusted only by the local test browser context; this
does not test public TLS, Cloudflare deployment, Capacitor/native installation,
or real customer accounts.

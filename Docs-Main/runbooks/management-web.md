# VelSeller / VelCenter: catalog management

These two exports use the authenticated NestJS management API, never the public
catalog Worker directly. Set `NEXT_PUBLIC_VELNOX_MANAGEMENT_API_ORIGIN` **at build
time** to an approved, dedicated HTTPS origin and set
`NEXT_PUBLIC_VELNOX_API_ORIGIN` to the distinct public catalog origin. If the
management origin is omitted, non-HTTPS, has a path/credentials/query, or is
the same as the configured public catalog origin, the portal will not accept
credentials. These are public origin settings, not secrets.

Deploy the authenticated NestJS API behind the existing Velnox Cloudflare
gateway with only the intended seller/admin CORS origins. A protected tunnel
or other approved private ingress must carry the gateway service token; never
ship the gateway token or a database connection in frontend variables. Add
the portals' origins explicitly to gateway allowlists. For a staging deployment,
use isolated database state with test users and test MFA enrollment.

VelSeller: sign in, choose an approved store from the server membership list,
create a draft (single initial SKU in UI), inspect the variant or send for
review. Review and published items are not editable in this UI.

VelCenter: sign in with an enrolled moderator (MFA challenge via existing
login/verify APIs), open review queue/detail, and approve or return to draft with
a reason. Backend authorization remains mandatory; the server prevents
own-store reviews and concurrent duplicate state transitions.

The access/refresh data and MFA challenge are held in browser memory only;
refreshing resets the UI to sign-in. Logout calls server session revocation.
There is no live authentication or production deployment in this patch.
Names/passwords and tokens in browser contract tests are synthetic.

## Browser acceptance check

1. Build one seller export with management origin omitted; save that out folder.
2. Build seller and admin with
   `NEXT_PUBLIC_VELNOX_MANAGEMENT_API_ORIGIN=https://management.velnox.invalid`
   and a distinct synthetic public catalog origin.
3. Install Playwright in the test runner, then run
   `sellerOut=... adminOut=... unconfiguredOut=... node scripts/management-web-smoke.cjs`.
   Point each variable to a local out directory. To use an existing Playwright
   installation set `PLAYWRIGHT_MODULE`; an optional packaged headless Chromium
   module can be passed via `chromiumModule`.

The browser uses a wholly mocked, intercepted API origin to test UI behavior.
Backend integration coverage is separate and exercises real disposable PostgreSQL.

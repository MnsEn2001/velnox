# apps/mobile
Scaffold directory only. Agent must initialize real project following AGENTS.md and architecture; do not claim implemented until verified.

### Connected catalog preview
Run with `--dart-define=VELNOX_CATALOG_ONLY=true` and optionally
`--dart-define=VELNOX_API_BASE_URL=https://velnox-api.ma0979354966-js91934.workers.dev`.
This profile defaults to the staging public catalog, ignores demo mode even if
its flag is set, and only browses, searches and shows product variants. It does
not enable any sign-in, cart, ordering or payment. Leave the catalog-only flag
unset to preserve the existing demo/API behavior.

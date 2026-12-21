# Synthetic storefront seed

After running migrations, execute `node packages/database/src/seed-storefront-staging.mjs --verified-staging` with a direct TLS DATABASE_URL provided through the execution environment. The wrapper pins the verified Velnox staging host and the `velnox` database; never point seed tooling at production. For an isolated PostgreSQL bound to loopback, explicitly pass `--local-test`.

The seed leaves demo media URLs unset until an approved HTTPS asset origin exists. The only seeded owner is non-authenticating (suspended, no password and a .invalid address); the current storefront API is read-only. Reruns do not overwrite existing rows.

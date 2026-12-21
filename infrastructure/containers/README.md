# Private Nest issuer image (staging)

From the repository root:

```sh
docker build -f infrastructure/containers/api.Dockerfile -t velnox-issuer:staging .
```

Node 22 and glibc are shared between build, dependency install, and runtime to preserve
native Argon2 compatibility. The image installs lockfile-pinned npm dependencies;
the final image has compiled Nest code, dependency links, and a non-root Node user.

Run on a private container network without publishing port 8080. The application
listens on `0.0.0.0:8080` inside the container. Check `GET /v1/health/ready` from that
private network; readiness queries the database. Migrations run separately against
the isolated staging database before starting the issuer.

Set the following at runtime using the platform's secret injection, not Docker
build arguments or sources: `DATABASE_URL_POOLED`, `GATEWAY_SERVICE_TOKEN`,
`JWT_SECRET`, and `MFA_ENCRYPTION_KEY`. Replicas use the same staging secrets and
database. The default `AUTH_ISSUER_RATE_LIMIT=1` uses the existing shared database
budget. Keep the issuer behind the existing buyer binding / private bridge;
the bridge injects the matching gateway token. Do not route public traffic
directly to this image. `AUTH_ISSUER_ONLY=1` additionally rejects non-auth routes
even with a valid gateway token. The only forwarded operations are registration,
login, MFA verification, refresh and logout; health probes are internal.
The image alone does not configure a binding, launch an email provider,
migrate data, or publish a service.

Run `VELNOX_QA_PRIVATE_ISSUER=1 bash scripts/verify-private-issuer-container.sh`
for the same check as staging CI. It creates an internal Docker network and
migrates disposable PostgreSQL, tests the non-root runtime and native
Argon2id configuration, then removes its own containers and network.
No port is published and no real secrets are read.

# Runtime decision record
| Component | Target | Fallback / gate |
|---|---|---|
| Dynamic Next.js | Workers + OpenNext | compatibility preview, no unsupported Node APIs |
| Static business/docs | Pages | Workers if SSR needed |
| NestJS | Node container behind Worker | Cloudflare Containers after POC, external managed Node otherwise |
| Edge API | Workers fetch handler | shared domain contracts, no duplicated financial logic |
| Realtime | Durable Objects | reconnect + authorization tests |
| Async events | Queues | DLQ and idempotency |
| BullMQ | persistent Node container + Redis | not a Worker request handler |
| Search | Meilisearch managed/container | PostgreSQL search during initial development only |
| Database | Neon | Hyperdrive for compatible Worker drivers |
| Media | R2 + Stream | signed upload/playback |
| Push | FCM HTTP v1 | APNs credentials for iOS |
Docker for local dependencies and Node services; GitHub Actions runner is not production hosting. Never assume Node compatibility flag makes arbitrary Node servers compatible. Verify current provider limits and supported versions before provisioning; no provider accounts were created by this blueprint.

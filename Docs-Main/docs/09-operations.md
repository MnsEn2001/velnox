# Operations and deployment
Local: PostgreSQL + Redis via Docker; API and worker separate processes; web apps and Flutter emulator; seed synthetic data only
CI: install locked dependencies, lint, typecheck, unit/integration, migration test, OpenAPI diff, web build, Flutter analyze/test/build; secret scan; upload evidence
CD: staging auto after tests; production manual approval, migration compatibility, backup, canary, rollback; destructive migration expand/contract
Observability: structured logs, trace IDs, error tracking, uptime, queue lag, webhook failures, payment reconciliation mismatch, inventory anomalies, video processing failures
Initial SLO targets: API availability 99.9%, p95 read <500ms under agreed pilot load, RPO 24h/RTO 4h initially; validate with load/restore tests; finance records may require stricter RPO before launch
Runbooks: PSP outage disable new checkout if unsafe; reconcile pending intents; video outage preserve drafts; worker DLQ inspect then replay idempotently; compromised key revoke/rotate; database restore to isolated environment then verify

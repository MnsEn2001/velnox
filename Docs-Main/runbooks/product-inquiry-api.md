# Product inquiries, private staging MVP

Requires a migrated **disposable or private staging** database, full Nest, `APP_ENV=staging`
and `INQUIRIES_STAGING=1`. Requests require both the existing gateway service authentication
and the application session bearer token. Do not place the service credential in clients.
The issuer-only runtime cannot serve these routes. No public buyer Edge routing is installed.

- `GET /v1/buyer/inquiries`: latest 50 threads.
- `POST /v1/buyer/inquiries` with `{productId,text}`: starts or reuses the buyer's
  single thread for that published product and appends a message.
- `GET /v1/buyer/inquiries/:threadId`: latest 100 messages, displayed oldest-first.
- `POST /v1/buyer/inquiries/:threadId/messages` with `{text}`: reply.
- Store owner/catalog staff can list, open and reply under
  `/v1/seller/stores/:storeId/inquiries`; there is no seller-start operation.

List is `{items}`, detail is `{thread,messages}`, and a send is HTTP 201 `{thread,message}`.
Neither DTO includes user email or another account's identifier. Suspended stores
keep existing readable history for participants but cannot send or receive new messages.
Messages are plain text and limited to 1000 characters. Render text as text, not HTML.
The current list window has no pagination; client retry can re-send a message, so do not
auto-retry ambiguous POST outcomes. No typing/live status, attachments, notifications,
reporting or moderation UI. Define retention, reporting and anti-spam policy and implement
pagination/idempotency before a broader rollout.

Run `VELNOX_QA_PG_BIN=/path/to/postgres/bin bash scripts/verify-inquiry-local.sh` for
actual compiled HTTP coverage with a new PostgreSQL cluster and synthetic accounts.

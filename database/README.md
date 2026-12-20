# Data model expansion
001_core.sql is a starter, not full production schema. Add sessions/consents, parent checkout, reservations with expiry, payment intents/refunds, shipment events, ledger journals/accounts/lines, payouts, content/media, affiliate, moderation, audit and support tables. See module docs for ownership.
Require immutable finance journal with transaction-level balanced debit/credit enforcement, idempotency keys scoped to actor/operation, FK and indexes, migration rollback strategy, no destructive production resets. Use synthetic fixtures only.

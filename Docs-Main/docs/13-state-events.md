# Domain events
order.created, inventory.reserved, inventory.released, payment.succeeded, payment.failed, shipment.updated, order.delivered, return.opened, refund.succeeded, commission.approved, payout.paid, video.ready, moderation.decided
Envelope: event_id UUID, type, schema_version, aggregate_id, occurred_at UTC, correlation_id, payload; no secrets or unnecessary PII
Outbox in same transaction as aggregate update; worker at-least-once; consumer inbox unique(event_id,consumer); DLQ and manual replay; ordering per aggregate version; no assumption of global order

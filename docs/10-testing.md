# Verification plan
Unit: pricing, discount allocation, tax rounding, commission, permissions, transitions
Integration: concurrent stock reserve, transaction rollback, webhook replay/out-of-order, payout ledger, return partial quantity, signed URL expiry, tenant isolation
E2E: buyer register → seller approved → product published → buyer video → cart → sandbox pay → shipment → delivered → settlement; return path and dispute; creator attribution and reversal; admin role denial
Security: IDOR, XSS, CSRF, SSRF, upload malware, rate limit, session revoke, secret scan; independent penetration test before real money
Accessibility: screen reader, keyboard, contrast, Thai localization, small screen, slow network; Android/iOS real devices
Performance: pilot workload documented; load test checkout and feed separately; verify no oversell, no duplicate payout; measure p95/error rates
Release evidence: command, timestamp, environment, commit SHA, exit code, artifact checksum; no claims of passed tests without execution

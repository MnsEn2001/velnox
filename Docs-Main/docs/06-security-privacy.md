# Security and privacy
Threat model: account takeover, IDOR, oversell, webhook replay, payout fraud, malicious uploads, XSS, CSRF, SSRF, credential leakage, abuse/spam
Controls: TLS, secure cookies, CSRF for cookie mutations, Argon2id if passwords, MFA admin, rate limits, input validation, parameterized queries, CSP, signed uploads, MIME/magic byte validation, malware scan, file size limits, no public KYC buckets
Secrets in secret manager; separate environment keys; rotate; redact logs; dependency/SAST/secret scans; least privilege DB accounts; encrypted backups; restore drill
PDPA: inventory data, purpose/legal basis, notices, consent where needed, retention schedule, access/correction/deletion requests, processor agreements, breach response, cross-border review; deletion exceptions for legally retained finance records; legal review before launch
Incident: isolate, revoke credentials, preserve evidence, assess impact, notify responsible team and authorities/users where legally required, postmortem

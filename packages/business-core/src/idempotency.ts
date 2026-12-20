import { VelnoxError } from "./errors.js";

/** canonical JSON: เรียง key ทุกระดับเพื่อให้ fingerprint คงที่ */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** fingerprint ของ request ใช้เทียบกรณี Idempotency-Key เดิมแต่ body ต่างกัน -> 409 */
export async function requestFingerprint(body: unknown): Promise<string> {
  return sha256Hex(canonicalJson(body));
}

export interface IdempotencyRecord {
  key: string;
  fingerprint: string;
  responseStatus?: number;
  responseBody?: unknown;
}

export function assertSameIdempotentRequest(existing: IdempotencyRecord, fingerprint: string): void {
  if (existing.fingerprint !== fingerprint) {
    throw new VelnoxError("IDEMPOTENCY_MISMATCH", "Idempotency-Key was already used with a different request body");
  }
}

export function requireIdempotencyKey(headerValue: string | undefined): string {
  if (!headerValue || headerValue.trim().length < 8 || headerValue.length > 128) {
    throw new VelnoxError("VALIDATION_FAILED", "Idempotency-Key header is required (8-128 chars)");
  }
  return headerValue.trim();
}

/** ฟังก์ชันบริสุทธิ์สำหรับความปลอดภัยของ gateway — ทดสอบได้โดยไม่ต้องมี runtime ของ Cloudflare */

export const INTERNAL_HEADER_PREFIXES = ["x-velnox-internal-", "x-forwarded-", "x-real-ip", "x-velnox-origin-"];
export const INTERNAL_HEADERS = new Set([
  "x-velnox-gateway-token",
  "cf-connecting-ip",
  "cf-ipcountry",
  "cf-ray",
  "cf-visitor",
  "forwarded",
  "connection",
  "keep-alive",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

export const CLIENT_REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

export function resolveRequestId(headerValue: string | null | undefined): string {
  if (headerValue && CLIENT_REQUEST_ID_PATTERN.test(headerValue)) return headerValue;
  return crypto.randomUUID();
}

/** ลบ header ที่ client ปลอมมาได้ทั้งหมด และคงเฉพาะ header ที่อนุญาต */
export function sanitizeClientHeaders(incoming: Headers, incomingUrl: URL, allowedHeaders: ReadonlySet<string>): Headers {
  const out = new Headers();
  for (const [name, value] of incoming) {
    const lower = name.toLowerCase();
    if (INTERNAL_HEADERS.has(lower)) continue;
    if (INTERNAL_HEADER_PREFIXES.some((p) => lower.startsWith(p))) continue;
    if (!allowedHeaders.has(lower)) continue;
    out.append(name, value);
  }
  const realIp = incoming.get("cf-connecting-ip");
  if (realIp) out.set("x-forwarded-for", realIp);
  out.set("x-forwarded-proto", incomingUrl.protocol.replace(":", ""));
  out.set("x-forwarded-host", incomingUrl.host);
  return out;
}

export function parseAllowedOrigins(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== "*")
    .map((s) => {
      try {
        return new URL(s).origin;
      } catch {
        return "";
      }
    })
    .filter((s) => s.length > 0);
}

export function isAllowedOrigin(origin: string | null | undefined, allowed: ReadonlyArray<string>): boolean {
  if (!origin) return false;
  return allowed.includes(origin);
}

export function corsHeadersFor(
  origin: string | null | undefined,
  allowed: ReadonlyArray<string>,
): Record<string, string> {
  if (!isAllowedOrigin(origin, allowed)) return { vary: "Origin" };
  return {
    "access-control-allow-origin": origin as string,
    "access-control-allow-credentials": "true",
    "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "access-control-allow-headers": "authorization,content-type,idempotency-key,x-request-id,x-client-version",
    "access-control-max-age": "600",
    vary: "Origin",
  };
}

export function buildUpstreamUrl(originBase: string, incomingUrl: URL): URL {
  const base = new URL(originBase);
  const target = new URL(incomingUrl.pathname + incomingUrl.search, base);
  if (target.origin !== base.origin) {
    throw new Error("upstream url escaped origin");
  }
  return target;
}

export const MAX_BODY_BYTES = 2 * 1024 * 1024;

/** ตรวจขนาด body: ไม่มี content-length (streaming) ให้ปล่อยผ่านแล้วให้ origin ตรวจซ้ำ */
export function exceedsSizeLimit(headers: Headers, pathname: string): boolean {
  if (pathname.startsWith("/v1/media/")) return false;
  const raw = headers.get("content-length");
  if (!raw) return false;
  const size = Number(raw);
  return Number.isFinite(size) && size > MAX_BODY_BYTES;
}

export function errorBody(code: string, message: string, requestId: string): Record<string, unknown> {
  return { code, message, requestId, fieldErrors: [] };
}

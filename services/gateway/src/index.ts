import {
  buildUpstreamUrl,
  corsHeadersFor,
  errorBody,
  exceedsSizeLimit,
  parseAllowedOrigins,
  resolveRequestId,
  sanitizeClientHeaders,
} from "./security.js";

export interface Env {
  APP_ENV: string;
  ORIGIN_URL: string;
  GATEWAY_SERVICE_TOKEN: string;
  ALLOWED_ORIGINS: string;
  RATE_LIMITER?: { limit(input: { key: string }): Promise<{ success: boolean }> };
}

const ALLOWED_REQUEST_HEADERS = new Set([
  "accept",
  "accept-language",
  "authorization",
  "content-type",
  "cookie",
  "idempotency-key",
  "if-none-match",
  "user-agent",
  "x-client-version",
  "x-request-id",
]);

const RESPONSE_HIDDEN_HEADERS = new Set(["server", "x-powered-by", "via"]);

export function createHandler(env: Env, fetcher: typeof fetch = fetch) {
  const allowedOrigins = parseAllowedOrigins(env.ALLOWED_ORIGINS);

  return async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const requestId = resolveRequestId(request.headers.get("x-request-id"));
    const origin = request.headers.get("origin");
    const cors = corsHeadersFor(origin, allowedOrigins);

    if (request.method === "OPTIONS") {
      if (!origin) return new Response(null, { status: 204, headers: { ...cors, "x-request-id": requestId } });
      if (!origin || !("access-control-allow-origin" in cors)) {
        return new Response(null, { status: 403, headers: { ...cors, "x-request-id": requestId } });
      }
      return new Response(null, { status: 204, headers: { ...cors, "x-request-id": requestId } });
    }

    if (!env.ORIGIN_URL || !env.GATEWAY_SERVICE_TOKEN) {
      return json(503, errorBody("DEPENDENCY_UNAVAILABLE", "gateway origin is not configured", requestId), {
        ...cors,
        "x-request-id": requestId,
      });
    }

    if (env.RATE_LIMITER) {
      const key = request.headers.get("cf-connecting-ip") ?? "anonymous";
      const { success } = await env.RATE_LIMITER.limit({ key: `${url.pathname}:${key}` });
      if (!success) {
        return json(429, errorBody("RATE_LIMITED", "too many requests", requestId), {
          ...cors,
          "x-request-id": requestId,
          "retry-after": "60",
        });
      }
    }

    if (exceedsSizeLimit(request.headers, url.pathname)) {
      return json(413, errorBody("VALIDATION_FAILED", "request body too large", requestId), {
        ...cors,
        "x-request-id": requestId,
      });
    }

    let upstream: URL;
    try {
      upstream = buildUpstreamUrl(env.ORIGIN_URL, url);
    } catch {
      return json(400, errorBody("VALIDATION_FAILED", "invalid request target", requestId), {
        ...cors,
        "x-request-id": requestId,
      });
    }

    const headers = sanitizeClientHeaders(request.headers, url, ALLOWED_REQUEST_HEADERS);
    // gateway เป็นผู้แนบ service credential เองเท่านั้น client ไม่สามารถส่ง header นี้เข้ามาได้
    headers.set("x-velnox-gateway-token", env.GATEWAY_SERVICE_TOKEN);
    headers.set("x-request-id", requestId);
    headers.set("x-velnox-app-env", env.APP_ENV);

    const init: RequestInit = {
      method: request.method,
      headers,
      redirect: "manual",
    };
    if (request.method !== "GET" && request.method !== "HEAD") {
      init.body = request.body;
      (init as { duplex?: "half" }).duplex = "half";
    }

    try {
      const originResponse = await fetcher(upstream.toString(), init);
      const responseHeaders = new Headers();
      for (const [name, value] of originResponse.headers) {
        const lower = name.toLowerCase();
        if (RESPONSE_HIDDEN_HEADERS.has(lower)) continue;
        responseHeaders.append(name, value);
      }
      for (const [name, value] of Object.entries(cors)) responseHeaders.set(name, value);
      responseHeaders.set("x-request-id", requestId);
      responseHeaders.set("x-content-type-options", "nosniff");
      responseHeaders.set("referrer-policy", "strict-origin-when-cross-origin");
      return new Response(originResponse.body, {
        status: originResponse.status,
        statusText: originResponse.statusText,
        headers: responseHeaders,
      });
    } catch {
      return json(503, errorBody("DEPENDENCY_UNAVAILABLE", "origin unavailable", requestId), {
        ...cors,
        "x-request-id": requestId,
      });
    }
  };
}

function json(status: number, body: unknown, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return createHandler(env)(request);
  },
};

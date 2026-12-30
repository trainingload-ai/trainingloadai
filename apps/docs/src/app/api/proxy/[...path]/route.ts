import { type NextRequest, NextResponse } from "next/server";
import { getDocsServerApiBaseUrl } from "@/lib/docs-server-api-base-url";
import { isSelfHostModeValue } from "@/lib/telemetry-config.mjs";

type RouteContext = {
  params: Promise<{ path?: string[] }>;
};

const MAX_REQUEST_BYTES = 32 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 30_000;
const BFF_INGRESS_CLIENT_IP_HEADER = "x-trainingload-ingress-client-ip";
const BACKEND_CLIENT_IP_HEADER = "x-trainingload-client-ip";
const PUBLIC_REVIEW_COOKIE_NAME = "__Host-tl_anon_v1";
const PUBLIC_REVIEW_COOKIE_PATHS = new Set([
  "ai-workout-review-admissions",
  "ai-workout-reviews",
]);
const REQUEST_HEADERS = new Set([
  "accept",
  "content-type",
  "x-client-trace-id",
  "x-lang",
  "x-public-review-admission",
]);
const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

class BodyTooLargeError extends Error {}

function proxyError(status: number, code: string) {
  return NextResponse.json({ error: code }, { status });
}

function isPublicReviewAdmissionCookiePath(path: string[]) {
  return (
    path.length === 2 &&
    path[0] === "public" &&
    PUBLIC_REVIEW_COOKIE_PATHS.has(path[1])
  );
}

function extractPublicReviewCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const separator = trimmed.indexOf("=");
    if (separator <= 0) continue;
    const name = trimmed.slice(0, separator).trim();
    if (name !== PUBLIC_REVIEW_COOKIE_NAME) continue;
    const value = trimmed.slice(separator + 1).trim();
    if (!value) continue;
    return `${PUBLIC_REVIEW_COOKIE_NAME}=${value}`;
  }
  return null;
}

function trustedIngressClientIp(source: Headers): string | null {
  // Self-host has no trusted ingress that can overwrite browser headers.
  if (isSelfHostModeValue(process.env.NEXT_PUBLIC_SELF_HOST_MODE)) return null;
  const value = source.get(BFF_INGRESS_CLIENT_IP_HEADER)?.trim();
  return value || null;
}

function upstreamHeaders(request: NextRequest, path: string[]) {
  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (REQUEST_HEADERS.has(key.toLowerCase())) headers.set(key, value);
  });
  if (isPublicReviewAdmissionCookiePath(path)) {
    const reviewCookie = extractPublicReviewCookie(
      request.headers.get("cookie"),
    );
    if (reviewCookie) headers.set("cookie", reviewCookie);
  }
  const clientIp = trustedIngressClientIp(request.headers);
  if (clientIp) headers.set(BACKEND_CLIENT_IP_HEADER, clientIp);
  headers.set("accept-encoding", "identity");
  return headers;
}

async function proxy(request: NextRequest, context: RouteContext) {
  const { path = [] } = await context.params;
  if (
    path[0] !== "public" ||
    path.some((segment) => !segment || segment === "." || segment === "..")
  ) {
    return proxyError(404, "DOCS_PROXY_PATH_NOT_ALLOWED");
  }

  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null && !/^\d+$/.test(declaredLength)) {
    return proxyError(400, "DOCS_PROXY_INVALID_BODY");
  }
  if (Number(declaredLength) > MAX_REQUEST_BYTES) {
    return proxyError(413, "DOCS_PROXY_BODY_TOO_LARGE");
  }

  const method = request.method.toUpperCase();
  let body: ArrayBuffer | undefined;
  try {
    request.signal.throwIfAborted();
    if (method !== "GET" && method !== "HEAD") {
      // Chunked uploads have no transport-enforced length. Stop buffering at the limit.
      if (request.body && declaredLength === null) {
        let bytes = 0;
        const limited = request.body.pipeThrough(
          new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
              bytes += chunk.byteLength;
              if (bytes > MAX_REQUEST_BYTES) throw new BodyTooLargeError();
              controller.enqueue(chunk);
            },
          }),
          { signal: request.signal },
        );
        body = await new Response(limited).arrayBuffer();
      } else {
        body = await request.arrayBuffer();
      }
      if (body.byteLength > MAX_REQUEST_BYTES) throw new BodyTooLargeError();
    }
  } catch (error) {
    if (request.signal.aborted)
      return proxyError(499, "DOCS_PROXY_CLIENT_CLOSED");
    if (error instanceof BodyTooLargeError)
      return proxyError(413, "DOCS_PROXY_BODY_TOO_LARGE");
    return proxyError(400, "DOCS_PROXY_INVALID_BODY");
  }

  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const upstreamUrl = new URL(
      `/${path.map(encodeURIComponent).join("/")}`,
      getDocsServerApiBaseUrl(),
    );
    upstreamUrl.search = new URL(request.url).search;
    const upstream = await fetch(upstreamUrl, {
      signal: AbortSignal.any([request.signal, timeout.signal]),
      method,
      headers: upstreamHeaders(request, path),
      body: body && body.byteLength > 0 ? body : undefined,
      cache: "no-store",
    });
    if (upstream.status >= 500) {
      void upstream.body?.cancel().catch(() => undefined);
      const status = [502, 503, 504].includes(upstream.status)
        ? upstream.status
        : 502;
      return proxyError(status, "DOCS_PROXY_UPSTREAM_UNAVAILABLE");
    }
    const responseHeaders = new Headers();
    upstream.headers.forEach((value, key) => {
      const normalized = key.toLowerCase();
      if (
        HOP_BY_HOP_HEADERS.has(normalized) ||
        normalized === "content-encoding" ||
        normalized === "content-length" ||
        normalized === "set-cookie"
      ) {
        return;
      }
      responseHeaders.set(key, value);
    });
    if (isPublicReviewAdmissionCookiePath(path)) {
      // Read individual Set-Cookie headers via getSetCookie() so commas in
      // Expires attributes are never split or folded.
      const cookieAwareHeaders = upstream.headers as Headers & {
        getSetCookie?: () => string[];
      };
      for (const cookie of cookieAwareHeaders.getSetCookie?.() ?? []) {
        const trimmed = cookie.trim();
        if (trimmed.startsWith(`${PUBLIC_REVIEW_COOKIE_NAME}=`)) {
          responseHeaders.append("set-cookie", trimmed);
        }
      }
    }
    const upstreamCacheControl = upstream.headers.get("cache-control");
    const preserveNoTransform =
      typeof upstreamCacheControl === "string" &&
      /(?:^|,)\s*no-transform(?:\s*$|,)/i.test(upstreamCacheControl);
    responseHeaders.set(
      "cache-control",
      preserveNoTransform ? "no-store, no-transform" : "no-store",
    );

    return new NextResponse(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch (error) {
    if (request.signal.aborted)
      return proxyError(499, "DOCS_PROXY_CLIENT_CLOSED");
    if (
      timeout.signal.aborted ||
      (error instanceof Error && error.name === "TimeoutError")
    ) {
      return proxyError(504, "DOCS_PROXY_UPSTREAM_TIMEOUT");
    }
    return proxyError(502, "DOCS_PROXY_UPSTREAM_UNAVAILABLE");
  } finally {
    // The deadline only covers headers. The client can still cancel the stream.
    clearTimeout(timer);
  }
}

export const GET = proxy;
export const POST = proxy;

import { promisify } from "node:util";
import {
  brotliCompress,
  constants as zlibConstants,
  gzip,
} from "node:zlib";
import { NextRequest, NextResponse } from "next/server";
import {
  Agent,
  fetch as undiciFetch,
  type RequestInit as UndiciRequestInit,
} from "undici";
import { isPublicDemoRequestHeaders } from "@/public-demo/public-demo-runtime";
import {
  buildPublicDemoSetCookieHeader,
  invalidateCoalescedPublicDemoSession,
  mintPublicDemoSessionServer,
  replacePublicDemoCookieHeader,
} from "@/server/public-demo-session-server";
import { getServerApiBaseUrl } from "./server-api-base-url";
import { isSelfHostModeEnabled } from "./self-host-env";
import {
  buildBffProxyHeaders,
  buildBffProxyResponseHeaders,
} from "./bff-upstream-headers";
import { REQUEST_ID_HEADER } from "./request-id";

const brotliCompressAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);

const MAX_BUFFERED_REQUEST_BYTES = 2 * 1024 * 1024;
const MIN_COMPRESS_RESPONSE_BYTES = 1024;
const MAX_COMPRESS_RESPONSE_BYTES = 10 * 1024 * 1024;

const LOOPBACK_UPSTREAM_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

let loopbackProxyAgent: Agent | null = null;

export const proxyUpstreamTransport = {
  loopbackFetch: undiciFetch,
};

export function isLoopbackUpstreamUrl(url: URL): boolean {
  const normalized = url.hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  return LOOPBACK_UPSTREAM_HOSTS.has(normalized);
}

/**
 * Direct loopback undici dispatcher with disabled headers/body timeouts so
 * non-SSE local AI requests longer than Node's 300s default do not fail with
 * UND_ERR_HEADERS_TIMEOUT (502). Request cancellation remains owned by
 * AbortSignal and backend deadlines.
 */
export function getLoopbackProxyAgent(): Agent {
  if (!loopbackProxyAgent) {
    loopbackProxyAgent = new Agent({
      headersTimeout: 0,
      bodyTimeout: 0,
    });
  }
  return loopbackProxyAgent;
}

function fetchProxyUpstream(
  url: URL,
  options: RequestInit & { duplex?: "half" },
): Promise<Response> {
  if (!isLoopbackUpstreamUrl(url)) {
    return fetch(url, options);
  }

  const loopbackInit: UndiciRequestInit = {
    ...(options as unknown as UndiciRequestInit),
    dispatcher: getLoopbackProxyAgent(),
  };
  return proxyUpstreamTransport.loopbackFetch(
    url,
    loopbackInit,
  ) as unknown as Promise<Response>;
}

type SupportedCompressionEncoding = "br" | "gzip";

function parseAcceptEncodingWeight(rawParams: string[]): number {
  for (const param of rawParams) {
    const [key, value] = param.split("=").map((part) => part.trim());
    if (key?.toLowerCase() === "q") {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : 0;
    }
  }
  return 1;
}

export function negotiateProxyResponseEncoding(
  acceptEncoding: string | null,
): SupportedCompressionEncoding | null {
  if (!acceptEncoding) return null;
  let brWeight = 0;
  let gzipWeight = 0;
  let wildcardWeight = 0;
  let brExplicit = false;
  let gzipExplicit = false;

  for (const entry of acceptEncoding.split(",")) {
    const [rawName, ...params] = entry.split(";").map((part) => part.trim());
    const name = rawName?.toLowerCase();
    if (!name) continue;
    const weight = parseAcceptEncodingWeight(params);
    if (name === "br") {
      brExplicit = true;
      brWeight = weight;
    } else if (name === "gzip") {
      gzipExplicit = true;
      gzipWeight = weight;
    } else if (name === "*") {
      wildcardWeight = weight;
    }
  }

  const effectiveBr = brExplicit ? brWeight : wildcardWeight;
  const effectiveGzip = gzipExplicit ? gzipWeight : wildcardWeight;

  if (effectiveBr <= 0 && effectiveGzip <= 0) return null;
  if (effectiveBr >= effectiveGzip && effectiveBr > 0) return "br";
  return effectiveGzip > 0 ? "gzip" : null;
}

function isCompressibleContentType(contentType: string | null): boolean {
  const mediaType = contentType?.split(";", 1)[0]?.trim().toLowerCase();
  if (!mediaType) return false;
  // Never buffer SSE streams.
  if (mediaType === "text/event-stream") return false;
  return (
    mediaType === "application/json" ||
    (mediaType.startsWith("application/") && mediaType.endsWith("+json")) ||
    mediaType.startsWith("text/")
  );
}

function appendVaryHeader(headers: Headers, token: string): void {
  const existing = headers.get("vary")?.trim();
  if (!existing) {
    headers.set("vary", token);
    return;
  }
  if (existing === "*") return;
  const parts = existing
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.some((part) => part.toLowerCase() === token.toLowerCase())) {
    return;
  }
  headers.set("vary", [...parts, token].join(", "));
}

function resolveResponseCompressionEncoding(
  request: NextRequest,
  upstream: Response,
): SupportedCompressionEncoding | null {
  if (request.method.toUpperCase() === "HEAD") return null;
  if (!upstream.body) return null;
  if (
    upstream.status < 200 ||
    upstream.status === 204 ||
    upstream.status === 205 ||
    upstream.status === 304
  ) {
    return null;
  }
  const existingEncoding = upstream.headers
    .get("content-encoding")
    ?.trim()
    .toLowerCase();
  if (existingEncoding && existingEncoding !== "identity") return null;

  const contentDisposition = upstream.headers.get("content-disposition");
  if (contentDisposition && /\battachment\b/i.test(contentDisposition)) {
    return null;
  }
  if (!isCompressibleContentType(upstream.headers.get("content-type"))) {
    return null;
  }
  const declaredLength = upstream.headers.get("content-length");
  if (declaredLength !== null && declaredLength.trim() !== "") {
    const parsedLength = Number(declaredLength);
    if (
      Number.isFinite(parsedLength) &&
      (parsedLength < MIN_COMPRESS_RESPONSE_BYTES ||
        parsedLength > MAX_COMPRESS_RESPONSE_BYTES)
    ) {
      return null;
    }
  }

  return negotiateProxyResponseEncoding(request.headers.get("accept-encoding"));
}

async function compressBuffer(
  raw: Buffer,
  encoding: SupportedCompressionEncoding,
): Promise<Buffer> {
  if (encoding === "br") {
    return brotliCompressAsync(raw, {
      params: {
        [zlibConstants.BROTLI_PARAM_QUALITY]: 4,
        [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
      },
    });
  }
  return gzipAsync(raw, { level: 6 });
}

function toBodyBytes(buffer: Buffer): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(buffer.byteLength);
  copy.set(buffer);
  return copy;
}

function shouldBufferRequestBody(contentType: string | null): boolean {
  const mediaType = contentType?.split(";", 1)[0]?.trim().toLowerCase();
  return (
    mediaType === "application/json" ||
    mediaType === "application/x-www-form-urlencoded"
  );
}

async function readBufferedRequestBody(
  request: NextRequest,
): Promise<ArrayBuffer> {
  const declaredLength = Number(request.headers.get("content-length"));
  if (
    Number.isFinite(declaredLength) &&
    declaredLength > MAX_BUFFERED_REQUEST_BYTES
  ) {
    throw new RangeError("BUFFERED_REQUEST_BODY_TOO_LARGE");
  }

  const body = await request.arrayBuffer();
  if (body.byteLength > MAX_BUFFERED_REQUEST_BYTES) {
    throw new RangeError("BUFFERED_REQUEST_BODY_TOO_LARGE");
  }
  return body;
}

function isAbortLikeError(
  error: unknown,
  options: { allowConnAborted: boolean },
): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    name?: unknown;
    code?: unknown;
    message?: unknown;
    cause?: unknown;
  };
  const name = typeof candidate.name === "string" ? candidate.name : "";
  const code = typeof candidate.code === "string" ? candidate.code : "";
  const message =
    typeof candidate.message === "string" ? candidate.message : "";
  if (
    name === "ResponseAborted" ||
    code === "UND_ERR_ABORTED" ||
    /\bResponseAborted\b/i.test(message)
  ) {
    return true;
  }
  if (
    options.allowConnAborted &&
    (name === "AbortError" || code === "ECONNABORTED")
  ) {
    return true;
  }
  if (candidate.cause && candidate.cause !== error) {
    return isAbortLikeError(candidate.cause, options);
  }
  return false;
}

function isClientAbortError(
  request: NextRequest,
  error: unknown,
  readingClientBody: boolean,
): boolean {
  return (
    request.signal.aborted ||
    isAbortLikeError(error, { allowConnAborted: readingClientBody })
  );
}

function readErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && code.trim() ? code.trim() : undefined;
}

function readErrorCauseCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  return readErrorCode((error as { cause?: unknown }).cause);
}

function isRetryableStaleSocketError(error: unknown): boolean {
  const code = readErrorCode(error);
  const causeCode = readErrorCauseCode(error);
  return (
    code === "UND_ERR_SOCKET" ||
    code === "ECONNRESET" ||
    causeCode === "UND_ERR_SOCKET" ||
    causeCode === "ECONNRESET"
  );
}

/** Stream uploads/SSE and propagate disconnects without buffering request data. */
export async function proxyUpstream(request: NextRequest, segments: string[]) {
  const startedAt = Date.now();
  const url = new URL(
    `/${segments.map(encodeURIComponent).join("/")}`,
    getServerApiBaseUrl(),
  );
  url.search = request.nextUrl.search;
  const method = request.method.toUpperCase();
  const proxyHeaders = buildBffProxyHeaders(request.headers);
  const requestId = proxyHeaders.get(REQUEST_ID_HEADER) ?? undefined;
  const options: RequestInit & { duplex?: "half" } = {
    method,
    headers: proxyHeaders,
    cache: "no-store",
    redirect: "manual",
    signal: request.signal,
  };
  let upstream: Response | null = null;
  let readingClientBody = false;
  let retriedStaleSocket = false;

  const fetchWithSafeStaleSocketRetry = async (
    targetUrl: URL,
    fetchOptions: RequestInit & { duplex?: "half" },
  ): Promise<Response> => {
    try {
      return await fetchProxyUpstream(targetUrl, fetchOptions);
    } catch (error) {
      const isIdempotentMethod = method === "GET" || method === "HEAD";
      if (
        !retriedStaleSocket &&
        isIdempotentMethod &&
        !request.signal.aborted &&
        isRetryableStaleSocketError(error)
      ) {
        retriedStaleSocket = true;
        return await fetchProxyUpstream(targetUrl, fetchOptions);
      }
      throw error;
    }
  };

  try {
    if (method !== "GET" && method !== "HEAD" && request.body) {
      if (shouldBufferRequestBody(request.headers.get("content-type"))) {
        readingClientBody = true;
        options.body = await readBufferedRequestBody(request);
        readingClientBody = false;
      } else {
        options.body = request.body;
        options.duplex = "half";
      }
    }
    const canRetryAfterDemoRenewal =
      !isSelfHostModeEnabled(process.env.NEXT_PUBLIC_SELF_HOST_MODE) &&
      segments[0] !== "demo" &&
      segments[0] !== "auth" &&
      (method === "GET" || method === "HEAD") &&
      isPublicDemoRequestHeaders(request.headers);

    upstream = await fetchWithSafeStaleSocketRetry(url, options);
    let renewedDemoSetCookie: string | null = null;

    if (upstream.status === 401 && canRetryAfterDemoRenewal) {
      const renewal = await mintPublicDemoSessionServer(request.headers, {
        allowCooldownSkip: true,
      });
      if (renewal.ok) {
        await upstream.body?.cancel().catch(() => undefined);
        const retryHeaders = new Headers(options.headers);
        retryHeaders.set(
          "cookie",
          replacePublicDemoCookieHeader(
            retryHeaders.get("cookie"),
            renewal.session.token,
          ),
        );
        upstream = await fetchProxyUpstream(url, {
          ...options,
          headers: retryHeaders,
        });
        if (upstream.status === 401) {
          invalidateCoalescedPublicDemoSession(request.headers);
        } else {
          renewedDemoSetCookie = buildPublicDemoSetCookieHeader(
            renewal.session.token,
            renewal.session.expiresAt,
          );
        }
      }
    }

    const responseHeaders = buildBffProxyResponseHeaders(
      upstream.headers,
      requestId,
    );
    if (renewedDemoSetCookie) {
      responseHeaders.append("set-cookie", renewedDemoSetCookie);
    }
    const compressionEncoding = resolveResponseCompressionEncoding(
      request,
      upstream,
    );
    if (!compressionEncoding) {
      return new NextResponse(upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      });
    }

    const rawBytes = Buffer.from(await upstream.arrayBuffer());
    if (
      rawBytes.byteLength < MIN_COMPRESS_RESPONSE_BYTES ||
      rawBytes.byteLength > MAX_COMPRESS_RESPONSE_BYTES
    ) {
      return new NextResponse(toBodyBytes(rawBytes), {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      });
    }

    const compressed = await compressBuffer(rawBytes, compressionEncoding);
    appendVaryHeader(responseHeaders, "Accept-Encoding");
    if (compressed.byteLength < rawBytes.byteLength) {
      responseHeaders.set("content-encoding", compressionEncoding);
      responseHeaders.delete("content-length");
      return new NextResponse(toBodyBytes(compressed), {
        status: upstream.status,
        statusText: upstream.statusText,
        headers: responseHeaders,
      });
    }

    return new NextResponse(toBodyBytes(rawBytes), {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch (error) {
    const errorHeaders = requestId
      ? { [REQUEST_ID_HEADER]: requestId }
      : undefined;
    if (
      error instanceof RangeError &&
      error.message === "BUFFERED_REQUEST_BODY_TOO_LARGE"
    ) {
      return NextResponse.json(
        {
          error_code: "REQUEST_BODY_TOO_LARGE",
          message: "Request body is too large",
        },
        { status: 413, headers: errorHeaders },
      );
    }
    if (isClientAbortError(request, error, readingClientBody)) {
      await upstream?.body?.cancel().catch(() => undefined);
      return new Response(null, { status: 499, headers: errorHeaders });
    }
    console.error(
      JSON.stringify({
        event: "proxy_upstream_unavailable",
        requestId: requestId ?? null,
        method,
        pathname: url.pathname,
        errorName: error instanceof Error ? error.name : typeof error,
        errorCode: readErrorCode(error) ?? null,
        causeCode: readErrorCauseCode(error) ?? null,
        durationMs: Date.now() - startedAt,
        retried: retriedStaleSocket,
      }),
    );
    return NextResponse.json(
      {
        error_code: "UPSTREAM_UNAVAILABLE",
        message: "API server is unavailable",
      },
      { status: 502, headers: errorHeaders },
    );
  }
}

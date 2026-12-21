import { NextRequest, NextResponse } from "next/server";
import { DESKTOP_INTERNAL_CREDENTIAL_HEADER } from "./bff-upstream-headers";
import {
  normalizeRequestId,
  REQUEST_ID_HEADER,
  resolveOrGenerateRequestId,
} from "./request-id";
import { getServerApiBaseUrl } from "./server-api-base-url";

export const MAX_MCP_REQUEST_BYTES = 1024 * 1024;

const ALLOWED_FORWARD_REQUEST_HEADERS = new Set([
  "authorization",
  "accept",
  "content-type",
  "mcp-protocol-version",
  "mcp-session-id",
  "last-event-id",
  "x-request-id",
  "user-agent",
  "origin",
]);

const RESPONSE_STRIPPED_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-encoding",
  "content-length",
  "set-cookie",
  "access-control-allow-origin",
  "access-control-allow-credentials",
  "access-control-allow-methods",
  "access-control-allow-headers",
  "access-control-expose-headers",
  "access-control-max-age",
]);

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function extractHostName(hostHeader: string | null | undefined): string | null {
  if (!hostHeader) return null;
  const raw = hostHeader.trim().toLowerCase();
  if (!raw || raw !== hostHeader.toLowerCase() || /\s|[/@?#\\]/.test(raw)) {
    return null;
  }
  try {
    const parsed = new URL(`http://${raw}`);
    const expectedHost =
      parsed.port === "" && raw.endsWith(":80")
        ? `${parsed.hostname}:80`
        : parsed.host;
    if (expectedHost.toLowerCase() !== raw) {
      return null;
    }
    return parsed.hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

function parseConfiguredUrls(env: NodeJS.ProcessEnv): URL[] {
  const rawList: string[] = [
    env.CLIENT_PUBLIC_URL ?? "",
    env.SELF_HOST_SITE_ADDRESS ?? "",
    env.NEXT_PUBLIC_APP_URL ?? "",
    env.NEXT_PUBLIC_API_URL ?? "",
    env.NEXT_PUBLIC_BASE_URL ?? "",
    ...(env.TRUSTED_ORIGINS ?? "").split(","),
  ];
  const parsed: URL[] = [];
  for (const entry of rawList) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    try {
      const url = new URL(trimmed);
      if (url.protocol === "http:" || url.protocol === "https:") {
        parsed.push(url);
      }
    } catch {
      // Ignore malformed env entries.
    }
  }
  return parsed;
}

export function isMcpBffHostAllowed(
  hostHeader: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const hostname = extractHostName(hostHeader);
  if (!hostname) return false;
  if (LOOPBACK_HOSTS.has(hostname)) return true;

  for (const url of parseConfiguredUrls(env)) {
    const configuredHost = url.hostname.toLowerCase();
    if (hostname === configuredHost || hostname === `[${configuredHost}]`) {
      return true;
    }
  }
  return false;
}

function parseStrictOrigin(originHeader: string | null | undefined): URL | null {
  if (!originHeader || originHeader !== originHeader.trim()) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(originHeader);
  } catch {
    return null;
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.origin !== originHeader
  ) {
    return null;
  }
  return parsed;
}

export function isMcpBffOriginAllowed(
  originHeader: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (originHeader === null || originHeader === undefined) return true;
  const parsed = parseStrictOrigin(originHeader);
  if (!parsed) return false;

  if (
    parsed.protocol === "http:" &&
    LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())
  ) {
    return true;
  }
  for (const url of parseConfiguredUrls(env)) {
    if (url.origin === parsed.origin) {
      return true;
    }
  }
  return false;
}

function resolveEffectiveHost(request: NextRequest): string | null {
  const explicit = request.headers.get("host");
  if (explicit !== null) return explicit;
  try {
    return new URL(request.url).host || null;
  } catch {
    return null;
  }
}

function validateTransportSecurity(
  request: NextRequest,
  env: NodeJS.ProcessEnv = process.env,
): { error: NextResponse } | { error: null; normalizedOrigin: string | null } {
  const host = resolveEffectiveHost(request);
  if (!isMcpBffHostAllowed(host, env)) {
    return {
      error: NextResponse.json(
        {
          error: "forbidden_host",
          message: "Host header is not allowed for local TrainingLoad.ai MCP.",
        },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      ),
    };
  }

  const origin = request.headers.get("origin");
  if (origin !== null) {
    if (!isMcpBffOriginAllowed(origin, env)) {
      return {
        error: NextResponse.json(
          {
            error: "forbidden_origin",
            message: "Origin is not allowed for local TrainingLoad.ai MCP.",
          },
          { status: 403, headers: { "Cache-Control": "no-store" } },
        ),
      };
    }
    const parsed = parseStrictOrigin(origin);
    return { error: null, normalizedOrigin: parsed ? parsed.origin : null };
  }

  return { error: null, normalizedOrigin: null };
}

function applySafeCorsHeaders(
  responseHeaders: Headers,
  normalizedOrigin: string | null,
) {
  if (!normalizedOrigin) return;
  responseHeaders.set("access-control-allow-origin", normalizedOrigin);
  responseHeaders.delete("access-control-allow-credentials");
  const existingExpose = responseHeaders.get("access-control-expose-headers");
  const requiredExpose = [
    "WWW-Authenticate",
    "Mcp-Session-Id",
    "Retry-After",
    "X-Request-Id",
  ];
  const mergedExpose = new Set(
    (existingExpose ?? "")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean),
  );
  for (const header of requiredExpose) mergedExpose.add(header);
  responseHeaders.set(
    "access-control-expose-headers",
    Array.from(mergedExpose).join(", "),
  );
  const existingVary = responseHeaders.get("vary");
  if (!existingVary) {
    responseHeaders.set("vary", "Origin");
  } else if (
    !existingVary
      .split(",")
      .some((part) => part.trim().toLowerCase() === "origin")
  ) {
    responseHeaders.set("vary", `${existingVary}, Origin`);
  }
}

export function handleMcpOptions(
  request: NextRequest,
  env: NodeJS.ProcessEnv = process.env,
): NextResponse {
  const validation = validateTransportSecurity(request, env);
  if (validation.error) return validation.error;

  const headers = new Headers({
    "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
    "access-control-allow-headers":
      "Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id, Last-Event-ID, X-Request-Id",
    "access-control-expose-headers":
      "WWW-Authenticate, Mcp-Session-Id, Retry-After, X-Request-Id",
    "access-control-max-age": "600",
    "cache-control": "no-store",
  });
  applySafeCorsHeaders(headers, validation.normalizedOrigin);
  return new NextResponse(null, { status: 204, headers });
}

export function buildMcpUpstreamHeaders(
  source: Headers,
  env: NodeJS.ProcessEnv = process.env,
): Headers {
  const headers = new Headers();
  source.forEach((value, key) => {
    const lowerKey = key.toLowerCase();
    if (!ALLOWED_FORWARD_REQUEST_HEADERS.has(lowerKey)) return;
    headers.set(key, value);
  });
  // Never leak browser session cookies into Bearer-authenticated MCP requests.
  headers.delete("cookie");
  headers.delete(DESKTOP_INTERNAL_CREDENTIAL_HEADER);
  headers.set(
    REQUEST_ID_HEADER,
    resolveOrGenerateRequestId(source.get(REQUEST_ID_HEADER)),
  );
  headers.set("accept-encoding", "identity");

  const desktopCredential = env.DESKTOP_INTERNAL_CREDENTIAL?.trim();
  if (desktopCredential) {
    headers.set(DESKTOP_INTERNAL_CREDENTIAL_HEADER, desktopCredential);
  }
  return headers;
}

async function readBoundedStream(
  body: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<{ ok: true; bytes: Uint8Array<ArrayBuffer> } | { ok: false }> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(new ArrayBuffer(totalBytes));
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: merged };
}

function payloadTooLargeResponse(
  requestId?: string,
  normalizedOrigin: string | null = null,
): NextResponse {
  const headers = new Headers({
    "Cache-Control": "no-store",
    ...(requestId ? { [REQUEST_ID_HEADER]: requestId } : {}),
  });
  applySafeCorsHeaders(headers, normalizedOrigin);
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      error: { code: -32600, message: "MCP request body exceeds 1 MiB" },
      id: null,
    },
    { status: 413, headers },
  );
}

export async function proxyMcpRequest(
  request: NextRequest,
  targetPath: "/mcp" | "/mcp/setup.md",
  env: NodeJS.ProcessEnv = process.env,
): Promise<NextResponse> {
  const validation = validateTransportSecurity(request, env);
  if (validation.error) return validation.error;

  const upstreamUrl = new URL(targetPath, getServerApiBaseUrl());
  upstreamUrl.search = request.nextUrl.search;

  const method = request.method.toUpperCase();
  const upstreamHeaders = buildMcpUpstreamHeaders(request.headers, env);
  const requestId = upstreamHeaders.get(REQUEST_ID_HEADER) ?? undefined;
  const options: RequestInit = {
    method,
    headers: upstreamHeaders,
    cache: "no-store",
    redirect: "manual",
    signal: request.signal,
  };

  if (method !== "GET" && method !== "HEAD" && request.body) {
    const contentType = request.headers
      .get("content-type")
      ?.split(";", 1)[0]
      ?.trim()
      .toLowerCase();
    if (
      targetPath === "/mcp" &&
      method === "POST" &&
      contentType !== "application/json"
    ) {
      await request.body.cancel().catch(() => undefined);
      const headers = new Headers({
        "Cache-Control": "no-store",
        ...(requestId ? { [REQUEST_ID_HEADER]: requestId } : {}),
      });
      applySafeCorsHeaders(headers, validation.normalizedOrigin);
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          error: {
            code: -32600,
            message: "Content-Type must be application/json",
          },
          id: null,
        },
        { status: 415, headers },
      );
    }

    const declaredLength = Number(request.headers.get("content-length"));
    if (
      Number.isFinite(declaredLength) &&
      declaredLength > MAX_MCP_REQUEST_BYTES
    ) {
      await request.body.cancel().catch(() => undefined);
      return payloadTooLargeResponse(requestId, validation.normalizedOrigin);
    }

    const bounded = await readBoundedStream(
      request.body,
      MAX_MCP_REQUEST_BYTES,
    );
    if (!bounded.ok) {
      return payloadTooLargeResponse(requestId, validation.normalizedOrigin);
    }
    options.body = bounded.bytes;
  }

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, options);
  } catch {
    if (request.signal.aborted) {
      return new NextResponse(null, {
        status: 499,
        headers: requestId ? { [REQUEST_ID_HEADER]: requestId } : undefined,
      });
    }
    const headers = new Headers({
      "Cache-Control": "no-store",
      ...(requestId ? { [REQUEST_ID_HEADER]: requestId } : {}),
    });
    applySafeCorsHeaders(headers, validation.normalizedOrigin);
    return NextResponse.json(
      {
        error: "upstream_unavailable",
        message: "TrainingLoad.ai MCP server is unavailable.",
      },
      {
        status: 502,
        headers,
      },
    );
  }

  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    const lowerKey = key.toLowerCase();
    if (RESPONSE_STRIPPED_HEADERS.has(lowerKey)) return;
    responseHeaders.set(key, value);
  });
  const responseRequestId =
    normalizeRequestId(upstream.headers.get(REQUEST_ID_HEADER)) ??
    normalizeRequestId(requestId);
  if (responseRequestId) {
    responseHeaders.set(REQUEST_ID_HEADER, responseRequestId);
  }

  if (targetPath === "/mcp") {
    responseHeaders.set("cache-control", "no-store");
  } else if (!responseHeaders.has("cache-control")) {
    responseHeaders.set("cache-control", "no-store");
  }

  applySafeCorsHeaders(responseHeaders, validation.normalizedOrigin);

  return new NextResponse(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

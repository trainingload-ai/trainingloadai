import { NextRequest, NextResponse } from "next/server";
import { DESKTOP_INTERNAL_CREDENTIAL_HEADER } from "./bff-upstream-headers";
import { getServerApiBaseUrl } from "./server-api-base-url";

const MAX_MCP_REQUEST_BYTES = 1024 * 1024;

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
]);

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function extractHostName(hostHeader: string | null | undefined): string | null {
  const raw = hostHeader?.trim().toLowerCase();
  if (!raw) return null;
  if (raw.startsWith("[")) {
    const end = raw.indexOf("]");
    return end > 0 ? raw.slice(0, end + 1) : null;
  }
  return raw.split(":", 1)[0] || null;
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

export function isMcpBffOriginAllowed(
  originHeader: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const trimmed = originHeader?.trim();
  if (!trimmed) return true;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return false;
  }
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
  const explicit = request.headers.get("host")?.trim();
  if (explicit) return explicit;
  try {
    return new URL(request.url).host || null;
  } catch {
    return null;
  }
}

function validateTransportSecurity(
  request: NextRequest,
  env: NodeJS.ProcessEnv = process.env,
): NextResponse | null {
  const host = resolveEffectiveHost(request);
  if (!isMcpBffHostAllowed(host, env)) {
    return NextResponse.json(
      {
        error: "forbidden_host",
        message: "Host header is not allowed for local TrainingLoad.ai MCP.",
      },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const origin = request.headers.get("origin");
  if (origin && !isMcpBffOriginAllowed(origin, env)) {
    return NextResponse.json(
      {
        error: "forbidden_origin",
        message: "Origin is not allowed for local TrainingLoad.ai MCP.",
      },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  return null;
}

function applySafeCorsHeaders(
  responseHeaders: Headers,
  originHeader: string | null,
) {
  if (!originHeader) return;
  responseHeaders.set("access-control-allow-origin", originHeader);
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
  const violation = validateTransportSecurity(request, env);
  if (violation) return violation;

  const headers = new Headers({
    "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
    "access-control-allow-headers":
      "Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id, Last-Event-ID, X-Request-Id",
    "access-control-expose-headers":
      "WWW-Authenticate, Mcp-Session-Id, Retry-After",
    "access-control-max-age": "600",
    "cache-control": "no-store",
  });
  applySafeCorsHeaders(headers, request.headers.get("origin"));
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
  headers.set("accept-encoding", "identity");

  const desktopCredential = env.DESKTOP_INTERNAL_CREDENTIAL?.trim();
  if (desktopCredential) {
    headers.set(DESKTOP_INTERNAL_CREDENTIAL_HEADER, desktopCredential);
  }
  return headers;
}

export async function proxyMcpRequest(
  request: NextRequest,
  targetPath: "/mcp" | "/mcp/setup.md",
  env: NodeJS.ProcessEnv = process.env,
): Promise<NextResponse> {
  const violation = validateTransportSecurity(request, env);
  if (violation) return violation;

  const upstreamUrl = new URL(targetPath, getServerApiBaseUrl());
  upstreamUrl.search = request.nextUrl.search;

  const method = request.method.toUpperCase();
  const options: RequestInit & { duplex?: "half" } = {
    method,
    headers: buildMcpUpstreamHeaders(request.headers, env),
    cache: "no-store",
    redirect: "manual",
    signal: request.signal,
  };

  if (method !== "GET" && method !== "HEAD" && request.body) {
    const declaredLength = Number(request.headers.get("content-length"));
    if (
      Number.isFinite(declaredLength) &&
      declaredLength > MAX_MCP_REQUEST_BYTES
    ) {
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          error: { code: -32600, message: "MCP request body exceeds 1 MiB" },
          id: null,
        },
        { status: 413, headers: { "Cache-Control": "no-store" } },
      );
    }

    const contentType = request.headers
      .get("content-type")
      ?.split(";", 1)[0]
      ?.trim()
      .toLowerCase();
    if (contentType === "application/json") {
      const body = await request.arrayBuffer();
      if (body.byteLength > MAX_MCP_REQUEST_BYTES) {
        return NextResponse.json(
          {
            jsonrpc: "2.0",
            error: { code: -32600, message: "MCP request body exceeds 1 MiB" },
            id: null,
          },
          { status: 413, headers: { "Cache-Control": "no-store" } },
        );
      }
      options.body = body;
    } else {
      options.body = request.body;
      options.duplex = "half";
    }
  }

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, options);
  } catch {
    if (request.signal.aborted) {
      return new NextResponse(null, { status: 499 });
    }
    return NextResponse.json(
      {
        error: "upstream_unavailable",
        message: "TrainingLoad.ai MCP server is unavailable.",
      },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }

  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    const lowerKey = key.toLowerCase();
    if (RESPONSE_STRIPPED_HEADERS.has(lowerKey)) return;
    // Do not allow wildcard CORS to leak from upstream into local BFF responses.
    if (lowerKey === "access-control-allow-origin" && value.trim() === "*") {
      return;
    }
    responseHeaders.set(key, value);
  });

  if (targetPath === "/mcp") {
    responseHeaders.set("cache-control", "no-store");
  } else if (!responseHeaders.has("cache-control")) {
    responseHeaders.set("cache-control", "no-store");
  }

  applySafeCorsHeaders(responseHeaders, request.headers.get("origin"));

  return new NextResponse(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

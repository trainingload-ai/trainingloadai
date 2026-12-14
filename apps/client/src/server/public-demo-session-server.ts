import { createHash } from "node:crypto";
import {
  BFF_INGRESS_CLIENT_IP_HEADER,
  buildBffServiceHeaders,
} from "@/lib/bff-upstream-headers";
import { getServerApiBaseUrl } from "@/lib/server-api-base-url";
import {
  PUBLIC_DEMO_TOKEN_COOKIE,
  isPublicDemoCapability,
  type PublicDemoCapability,
} from "@shared/public-demo-policy";

type UpstreamDemoSessionPayload = {
  data?: {
    token?: string;
    datasetVersion?: string;
    expiresAt?: string;
    readOnly?: boolean;
    subject?: string;
    capabilities?: PublicDemoCapability[];
    user?: {
      id?: string;
      name?: string | null;
      email?: string | null;
      emailVerified?: boolean;
    };
  };
};

export type MintedPublicDemoSession = {
  token: string;
  datasetVersion: string | null;
  expiresAt: string;
  readOnly: true;
  subject: "demo_guest";
  capabilities: PublicDemoCapability[];
  user: {
    id: "demo_guest";
    name: string | null;
    email: string | null;
    emailVerified: boolean;
  };
};

export type MintPublicDemoSessionResult =
  | { ok: true; session: MintedPublicDemoSession; coalesced: boolean }
  | {
      ok: false;
      status: number;
      retryAfter?: string | null;
      skippedByCooldown?: boolean;
    };

export type MintPublicDemoSessionOptions = {
  /**
   * Transparent proxy and SSR retries skip hitting backend again during a short
   * per-visitor cooldown after a recent 429/5xx failure to avoid amplification.
   */
  allowCooldownSkip?: boolean;
};

const COALESCE_WINDOW_MS = 10_000;
const MAX_COALESCED_ENTRIES = 1_000;
const BASE_SERVER_FAILURE_COOLDOWN_MS = 2_000;
const MAX_SERVER_FAILURE_COOLDOWN_MS = 15_000;
const MAX_COOLDOWN_ENTRIES = 1_000;

type CoalescedEntry = {
  session: MintedPublicDemoSession;
  expiresAtMs: number;
};

type FailureCooldownEntry = {
  untilMs: number;
  status: number;
  retryAfter: string | null;
};

type ServerSingleFlightState = {
  inFlightMints: Map<string, Promise<MintPublicDemoSessionResult>>;
  coalescedSessions: Map<string, CoalescedEntry>;
  visitorFailureCooldowns: Map<string, FailureCooldownEntry>;
};

const GLOBAL_STATE_KEY = Symbol.for(
  "trainingload.publicDemoSessionServerState",
);

function getServerSingleFlightState(): ServerSingleFlightState {
  const host = globalThis as Record<PropertyKey, unknown>;
  let state = host[GLOBAL_STATE_KEY] as ServerSingleFlightState | undefined;
  if (!state) {
    state = {
      inFlightMints: new Map(),
      coalescedSessions: new Map(),
      visitorFailureCooldowns: new Map(),
    };
    host[GLOBAL_STATE_KEY] = state;
  }
  return state;
}

const { inFlightMints, coalescedSessions, visitorFailureCooldowns } =
  getServerSingleFlightState();

export function extractPublicDemoCookieToken(
  cookieHeader: string | null | undefined,
): string | null {
  if (!cookieHeader) return null;
  for (const segment of cookieHeader.split(";")) {
    const eqIndex = segment.indexOf("=");
    if (eqIndex <= 0) continue;
    const name = segment.slice(0, eqIndex).trim();
    if (name !== PUBLIC_DEMO_TOKEN_COOKIE) continue;
    const rawValue = segment.slice(eqIndex + 1).trim();
    if (!rawValue) return null;
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

export function replacePublicDemoCookieHeader(
  cookieHeader: string | null | undefined,
  token: string,
): string {
  const encoded = `${PUBLIC_DEMO_TOKEN_COOKIE}=${encodeURIComponent(token)}`;
  if (!cookieHeader || !cookieHeader.trim()) return encoded;

  const kept: string[] = [];
  let replaced = false;
  for (const segment of cookieHeader.split(";")) {
    const trimmed = segment.trim();
    if (!trimmed) continue;
    const eqIndex = trimmed.indexOf("=");
    const name = eqIndex > 0 ? trimmed.slice(0, eqIndex).trim() : trimmed;
    if (name === PUBLIC_DEMO_TOKEN_COOKIE) {
      if (!replaced) {
        kept.push(encoded);
        replaced = true;
      }
      continue;
    }
    kept.push(trimmed);
  }
  if (!replaced) kept.push(encoded);
  return kept.join("; ");
}

export function buildPublicDemoSetCookieHeader(
  token: string,
  expiresAt: string,
): string {
  const attributes = [
    `${PUBLIC_DEMO_TOKEN_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
  ];
  const parsedExpiry = new Date(expiresAt);
  if (!Number.isNaN(parsedExpiry.getTime())) {
    attributes.push(`Expires=${parsedExpiry.toUTCString()}`);
  }
  if (process.env.NODE_ENV === "production") {
    attributes.push("Secure");
  }
  return attributes.join("; ");
}

function resolveVisitorKey(headers: Pick<Headers, "get">): string {
  return headers.get(BFF_INGRESS_CLIENT_IP_HEADER)?.trim() || "local";
}

function buildFlightKey(
  headers: Pick<Headers, "get">,
): { visitorKey: string; flightKey: string; hasStaleToken: boolean } {
  const visitorKey = resolveVisitorKey(headers);
  const staleToken = extractPublicDemoCookieToken(headers.get("cookie"));
  const stalePart = staleToken
    ? createHash("sha256").update(staleToken).digest("hex").slice(0, 16)
    : "missing";
  return {
    visitorKey,
    flightKey: `${visitorKey}:${stalePart}`,
    hasStaleToken: Boolean(staleToken),
  };
}

function parseServerCooldownMs(retryAfter: string | null): number {
  if (!retryAfter) return BASE_SERVER_FAILURE_COOLDOWN_MS;
  const trimmed = retryAfter.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(
      MAX_SERVER_FAILURE_COOLDOWN_MS,
      Math.max(BASE_SERVER_FAILURE_COOLDOWN_MS, Math.round(seconds * 1_000)),
    );
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs) && dateMs > Date.now()) {
    return Math.min(
      MAX_SERVER_FAILURE_COOLDOWN_MS,
      Math.max(BASE_SERVER_FAILURE_COOLDOWN_MS, dateMs - Date.now()),
    );
  }
  return BASE_SERVER_FAILURE_COOLDOWN_MS;
}

function setBoundedEntry<T>(
  map: Map<string, T>,
  key: string,
  value: T,
  maxSize: number,
  isExpired: (entry: T) => boolean,
) {
  if (map.has(key)) map.delete(key);
  if (map.size >= maxSize) {
    for (const [entryKey, entry] of map) {
      if (isExpired(entry)) map.delete(entryKey);
    }
    while (map.size >= maxSize) {
      const oldestKey = map.keys().next().value;
      if (oldestKey === undefined) break;
      map.delete(oldestKey);
    }
  }
  map.set(key, value);
}

function normalizeHeaders(input: Headers | Pick<Headers, "get">): Headers {
  if (input instanceof Headers) return input;
  const headers = new Headers();
  for (const key of [
    "cookie",
    "x-lang",
    "x-region",
    "host",
    "x-forwarded-host",
    BFF_INGRESS_CLIENT_IP_HEADER,
  ]) {
    const value = input.get(key);
    if (value) headers.set(key, value);
  }
  return headers;
}

/**
 * Server/BFF single-flight coordinator for `POST /demo/session`.
 *
 * Shared across `/api/public-demo/session`, `/api/proxy/[...path]`, and SSR
 * prefetches so a visitor with an invalidated Demo cookie triggers at most one
 * upstream `POST /demo/session` across all concurrent requests.
 */
export async function mintPublicDemoSessionServer(
  requestHeaders: Headers | Pick<Headers, "get">,
  options?: MintPublicDemoSessionOptions,
): Promise<MintPublicDemoSessionResult> {
  const sourceHeaders = normalizeHeaders(requestHeaders);
  const { visitorKey, flightKey, hasStaleToken } =
    buildFlightKey(sourceHeaders);
  const now = Date.now();

  if (hasStaleToken) {
    const cached = coalescedSessions.get(flightKey);
    if (cached) {
      if (cached.expiresAtMs > now) {
        return { ok: true, session: cached.session, coalesced: true };
      }
      coalescedSessions.delete(flightKey);
    }
  }

  const existing = inFlightMints.get(flightKey);
  if (existing) {
    const settled = await existing;
    return settled.ok ? { ...settled, coalesced: true } : settled;
  }

  if (options?.allowCooldownSkip) {
    const cooldown = visitorFailureCooldowns.get(visitorKey);
    if (cooldown) {
      if (cooldown.untilMs > now) {
        return {
          ok: false,
          status: cooldown.status,
          retryAfter: cooldown.retryAfter,
          skippedByCooldown: true,
        };
      }
      visitorFailureCooldowns.delete(visitorKey);
    }
  }

  const mintPromise: Promise<MintPublicDemoSessionResult> = (async () => {
    let upstream: Response;
    try {
      upstream = await fetch(new URL("/demo/session", getServerApiBaseUrl()), {
        method: "POST",
        headers: buildBffServiceHeaders(sourceHeaders, {
          "x-lang": sourceHeaders.get("x-lang") || "en",
          "x-region": "international",
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      const cooldownMs = BASE_SERVER_FAILURE_COOLDOWN_MS;
      setBoundedEntry(
        visitorFailureCooldowns,
        visitorKey,
        { untilMs: Date.now() + cooldownMs, status: 503, retryAfter: null },
        MAX_COOLDOWN_ENTRIES,
        (entry) => entry.untilMs <= Date.now(),
      );
      return { ok: false, status: 503, retryAfter: null };
    }

    const retryAfter = upstream.headers?.get("retry-after") ?? null;
    const payload = (await upstream
      .json()
      .catch(() => null)) as UpstreamDemoSessionPayload | null;
    const session = payload?.data;

    if (
      !upstream.ok ||
      !session?.token ||
      !session.expiresAt ||
      session.subject !== "demo_guest" ||
      !Array.isArray(session.capabilities) ||
      !session.capabilities.every(isPublicDemoCapability) ||
      session.user?.id !== "demo_guest"
    ) {
      const status = upstream.ok ? 503 : upstream.status || 503;
      const cooldownMs = parseServerCooldownMs(retryAfter);
      setBoundedEntry(
        visitorFailureCooldowns,
        visitorKey,
        { untilMs: Date.now() + cooldownMs, status, retryAfter },
        MAX_COOLDOWN_ENTRIES,
        (entry) => entry.untilMs <= Date.now(),
      );
      return { ok: false, status, retryAfter };
    }

    const minted: MintedPublicDemoSession = {
      token: session.token,
      datasetVersion: session.datasetVersion ?? null,
      expiresAt: session.expiresAt,
      readOnly: true,
      subject: "demo_guest",
      capabilities: session.capabilities,
      user: {
        id: "demo_guest",
        name: session.user.name ?? null,
        email: session.user.email ?? null,
        emailVerified: session.user.emailVerified === true,
      },
    };

    visitorFailureCooldowns.delete(visitorKey);
    if (hasStaleToken) {
      setBoundedEntry(
        coalescedSessions,
        flightKey,
        { session: minted, expiresAtMs: Date.now() + COALESCE_WINDOW_MS },
        MAX_COALESCED_ENTRIES,
        (entry) => entry.expiresAtMs <= Date.now(),
      );
    }

    return { ok: true, session: minted, coalesced: false };
  })();

  inFlightMints.set(flightKey, mintPromise);
  try {
    return await mintPromise;
  } finally {
    if (inFlightMints.get(flightKey) === mintPromise) {
      inFlightMints.delete(flightKey);
    }
  }
}

export function invalidateCoalescedPublicDemoSession(
  requestHeaders: Headers | Pick<Headers, "get">,
): void {
  const { flightKey } = buildFlightKey(requestHeaders);
  coalescedSessions.delete(flightKey);
}

/** Reset server-side single-flight state between unit tests. */
export function resetServerPublicDemoSessionState(): void {
  inFlightMints.clear();
  coalescedSessions.clear();
  visitorFailureCooldowns.clear();
}

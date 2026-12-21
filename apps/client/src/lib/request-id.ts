export const REQUEST_ID_HEADER = "x-request-id";
export const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,128}$/;

let lastApiRequestId: string | undefined;

export function normalizeRequestId(
  raw: string | null | undefined,
): string | undefined {
  if (typeof raw !== "string") return undefined;
  if (raw !== raw.trim()) return undefined;
  return REQUEST_ID_PATTERN.test(raw) ? raw : undefined;
}

export function resolveOrGenerateRequestId(
  raw: string | null | undefined,
): string {
  const existing = normalizeRequestId(raw);
  if (existing) return existing;
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function setLastApiRequestId(raw: string | null | undefined): void {
  const valid = normalizeRequestId(raw);
  if (valid) lastApiRequestId = valid;
}

export function getLastApiRequestId(): string | undefined {
  return lastApiRequestId;
}

export function extractErrorRequestId(error: unknown): string | undefined {
  if (
    error &&
    typeof error === "object" &&
    "requestId" in error &&
    typeof (error as { requestId?: unknown }).requestId === "string"
  ) {
    const direct = normalizeRequestId(
      (error as { requestId: string }).requestId,
    );
    if (direct) return direct;
  }
  return lastApiRequestId;
}

export function clearLastApiRequestIdForTest(): void {
  lastApiRequestId = undefined;
}

export type PublicReviewErrorKey =
  | "file"
  | "limit"
  | "visitorLimit"
  | "networkLimit"
  | "sharedLimit"
  | "activityLimit"
  | "unavailable"
  | "timeout"
  | "invalidResponse"
  | "upstream"
  | "generation"
  | "request";

const PUBLIC_REVIEW_FAILURE_REASON_CODES = new Set([
  "ADMISSION_INVALID",
  "LIMIT_REACHED",
  "VISITOR_LIMIT_REACHED",
  "NETWORK_LIMIT_REACHED",
  "ROLLING_BUDGET_EXHAUSTED",
  "DUPLICATE_ACTIVITY_REVIEW",
  "DAILY_QUOTA_EXCEEDED",
  "UNAVAILABLE",
  "FILE_REQUIRED",
  "FILE_INVALID",
  "CONSENT_REQUIRED",
  "INVALID_LANGUAGE",
  "INVALID_INPUT",
  "ACTIVITY_NOT_FOUND",
  "MULTIPLE_ACTIVITIES_UNSUPPORTED",
  "UPSTREAM_TIMEOUT",
  "UPSTREAM_UNAVAILABLE",
  "RESPONSE_INVALID",
  "INTERNAL_ERROR",
  "REQUEST_CANCELLED",
  "REQUEST_FAILED",
  "DOCS_PROXY_PATH_NOT_ALLOWED",
  "DOCS_PROXY_INVALID_BODY",
  "DOCS_PROXY_BODY_TOO_LARGE",
  "DOCS_PROXY_CLIENT_CLOSED",
  "DOCS_PROXY_UPSTREAM_TIMEOUT",
  "DOCS_PROXY_UPSTREAM_UNAVAILABLE",
  "HTTP_400",
  "HTTP_401",
  "HTTP_403",
  "HTTP_404",
  "HTTP_408",
  "HTTP_413",
  "HTTP_422",
  "HTTP_429",
  "HTTP_4XX",
  "HTTP_500",
  "HTTP_502",
  "HTTP_503",
  "HTTP_504",
  "HTTP_5XX",
  "NETWORK_ERROR",
  "UNKNOWN",
]);

export function publicReviewResponseErrorCode(
  payload: unknown,
  status: number,
): string {
  const value = payload as {
    error_code?: unknown;
    errorCode?: unknown;
    code?: unknown;
    error?: unknown;
    data?: { error_code?: unknown; errorCode?: unknown; code?: unknown };
    response?: { error_code?: unknown; errorCode?: unknown; code?: unknown };
  } | null;
  for (const candidate of [
    value?.error_code,
    value?.errorCode,
    value?.data?.error_code,
    value?.data?.errorCode,
    value?.response?.error_code,
    value?.response?.errorCode,
    value?.code,
    value?.data?.code,
    value?.response?.code,
    typeof value?.error === "string" &&
    /^DOCS_PROXY_[A-Z0-9_]+$/.test(value.error)
      ? value.error
      : undefined,
  ]) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }
  return `HTTP_${status}`;
}

export function publicReviewResponseRecoveryAt(
  payload: unknown,
): string | undefined {
  const value = payload as {
    nextRecoveryAt?: unknown;
    data?: { nextRecoveryAt?: unknown };
    response?: {
      nextRecoveryAt?: unknown;
      data?: { nextRecoveryAt?: unknown };
    };
  } | null;
  for (const recoveryAt of [
    value?.data?.nextRecoveryAt,
    value?.nextRecoveryAt,
    value?.response?.data?.nextRecoveryAt,
    value?.response?.nextRecoveryAt,
  ]) {
    if (typeof recoveryAt === "string" && recoveryAt.trim()) {
      return recoveryAt.trim();
    }
  }
  return undefined;
}

export function publicReviewFailureReasonCode(
  code: string,
  caught?: unknown,
  httpStatus?: number,
): string {
  const normalized = code.trim();
  if (PUBLIC_REVIEW_FAILURE_REASON_CODES.has(normalized)) {
    return normalized;
  }
  if (typeof httpStatus === "number" && Number.isInteger(httpStatus)) {
    const exactStatus = `HTTP_${httpStatus}`;
    if (PUBLIC_REVIEW_FAILURE_REASON_CODES.has(exactStatus)) {
      return exactStatus;
    }
    if (httpStatus >= 400 && httpStatus < 500) return "HTTP_4XX";
    if (httpStatus >= 500 && httpStatus < 600) return "HTTP_5XX";
  }
  if (caught instanceof TypeError) {
    return "NETWORK_ERROR";
  }
  return "UNKNOWN";
}

export function publicReviewErrorKey(code: string): PublicReviewErrorKey {
  if (code === "LIMIT_REACHED" || code === "DAILY_QUOTA_EXCEEDED")
    return "limit";
  if (code === "VISITOR_LIMIT_REACHED") return "visitorLimit";
  if (code === "NETWORK_LIMIT_REACHED") return "networkLimit";
  if (code === "ROLLING_BUDGET_EXHAUSTED") return "sharedLimit";
  if (code === "DUPLICATE_ACTIVITY_REVIEW") return "activityLimit";
  if (code === "UNAVAILABLE") return "unavailable";
  if (code === "UPSTREAM_TIMEOUT" || code === "DOCS_PROXY_UPSTREAM_TIMEOUT")
    return "timeout";
  if (code === "RESPONSE_INVALID") return "invalidResponse";
  if (
    code === "UPSTREAM_UNAVAILABLE" ||
    code === "DOCS_PROXY_UPSTREAM_UNAVAILABLE"
  ) {
    return "upstream";
  }
  if (code === "INTERNAL_ERROR") return "generation";
  if (
    code === "HTTP_400" ||
    code === "HTTP_413" ||
    code === "FILE_REQUIRED" ||
    code === "FILE_INVALID" ||
    code === "ACTIVITY_NOT_FOUND" ||
    code === "MULTIPLE_ACTIVITIES_UNSUPPORTED" ||
    code === "INVALID_INPUT" ||
    code === "DOCS_PROXY_BODY_TOO_LARGE"
  ) {
    return "file";
  }
  return "request";
}

export function formatPublicReviewRecoveryTime(
  value: unknown,
  locale: string,
  timeZone?: string,
) {
  if (typeof value !== "string" || !value.trim()) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
}

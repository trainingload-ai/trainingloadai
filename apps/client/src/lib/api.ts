import { getApiBaseUrl, getRegion } from "./config";
import { isSupportedLocale } from "@/i18n/locales";
import {
  isAbortError,
  parseApiEnvelopeText,
  type ApiEnvelope,
} from "@shared/runtime-reliability";
import { ApiFetchError, payloadTooLargeMessage, sanitizeApiEndpoint } from "./api-error";
import { trackApiFailure } from "./analytics";
import { normalizeRequestId, setLastApiRequestId } from "./request-id";
import { getPendingAuthFailure, handleUnauthorized } from "./auth-failure";
import { notifyAiDataConsentRequired } from "./ai-data-consent-events";
import { isPublicDemoBrowser } from "@/public-demo/public-demo-runtime";
import {
  getPublicDemoSessionGeneration,
  renewPublicDemoSession,
} from "./public-demo-session";

export { ApiFetchError } from "./api-error";

export function parseDownloadFilename(
  contentDisposition: string | null,
): string {
  if (!contentDisposition) return "download";

  const encoded = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (encoded) {
    const value = encoded.trim().replace(/^"|"$/g, "");
    try {
      return decodeURIComponent(value);
    } catch {
      return value || "download";
    }
  }

  return (
    contentDisposition.match(/filename\s*=\s*"([^"]+)"/i)?.[1]?.trim() ||
    contentDisposition.match(/filename\s*=\s*([^;]+)/i)?.[1]?.trim() ||
    "download"
  );
}

export type ApiFetchOptions = RequestInit & {
  /**
   * Caller renders a localized inline/action error and does not want the
   * global query error coordinator to show an additional toast.
   */
  suppressErrorToast?: boolean;
  /** Successful responses from operational endpoints may intentionally omit the API envelope. */
  responseFormat?: "envelope" | "raw-json";
};

const getClientLang = (): string => {
  // 客户端语言从 locale 路由段推断，并透传给后端 i18n。
  if (typeof window === "undefined") return "en";
  const pathname = window.location.pathname || "";
  const firstSeg = pathname.split("/").filter(Boolean)[0];
  return isSupportedLocale(firstSeg) ? firstSeg : "en";
};

function httpErrorMessage(status: number, fallback: string): string {
  return status === 413 ? payloadTooLargeMessage(getClientLang()) : fallback;
}

function getApiFetchBaseUrl(): string {
  // getApiBaseUrl() selects the private/public server origin during SSR and
  // the same-origin Next.js BFF in a browser.
  return getApiBaseUrl();
}

async function readApiEnvelope<T>(
  response: Response,
  suppressNotification = false,
  requestId?: string,
  meta?: { url: string; method: string; startedAt: number },
): Promise<ApiEnvelope<T>> {
  const raw = await response.text();
  const parsed = parseApiEnvelopeText<T>(raw);
  if (!parsed) {
    if (!response.ok) return {};
    if (requestId) setLastApiRequestId(requestId);
    if (meta) {
      reportApiFailureSafely({
        url: meta.url,
        method: meta.method,
        status: 502,
        durationMs: Date.now() - meta.startedAt,
        requestId,
        errorCode: "INVALID_RESPONSE",
      });
    }
    throw new ApiFetchError(
      "Invalid response from server",
      502,
      "INVALID_RESPONSE",
      undefined,
      suppressNotification,
      requestId,
    );
  }

  return parsed;
}

function envelopeErrorCode(envelope: ApiEnvelope<unknown>) {
  return (
    envelope.error_code ||
    envelope.errorCode ||
    (typeof envelope.code === "number" ? String(envelope.code) : undefined)
  );
}

function shouldTrackApiFailure(status: number, errorCode?: string): boolean {
  if (status === 0 || status === 408 || status >= 500) return true;
  if (status === 413 || status === 429) return true;
  if (
    status === 403 &&
    errorCode !== "AI_DATA_CONSENT_REQUIRED" &&
    errorCode !== "DEMO_READ_ONLY"
  ) {
    return true;
  }
  return false;
}

function reportApiFailureSafely(args: {
  url: string;
  method: string;
  status: number;
  durationMs: number;
  requestId?: string;
  errorCode?: string;
}) {
  if (!shouldTrackApiFailure(args.status, args.errorCode)) return;
  try {
    trackApiFailure({
      endpoint: sanitizeApiEndpoint(args.url),
      method: args.method.toUpperCase(),
      status: args.status,
      durationMs: Math.max(0, Math.round(args.durationMs)),
      ...(args.requestId ? { requestId: args.requestId } : {}),
      ...(args.errorCode ? { errorCode: args.errorCode } : {}),
    });
  } catch {
    // Telemetry must never break API error propagation.
  }
}

export async function apiFetchErrorFromResponse(
  response: Response,
  suppressNotification = false,
) {
  const requestId =
    normalizeRequestId(response.headers.get("x-request-id")) ?? undefined;
  if (requestId) setLastApiRequestId(requestId);
  const envelope = await readApiEnvelope<unknown>(
    response,
    suppressNotification,
  );
  const errorCode = envelopeErrorCode(envelope);
  const consentRequired = notifyAiDataConsentRequired(errorCode);
  return new ApiFetchError(
    httpErrorMessage(
      response.status,
      envelope.message || `Request failed (${response.status})`,
    ),
    response.status,
    errorCode,
    envelope.data,
    suppressNotification || consentRequired,
    requestId,
  );
}

export const apiFetch = async <T = unknown>(
  url: string,
  options?: ApiFetchOptions,
): Promise<T | undefined> => {
  const pendingAuthFailure =
    typeof window === "undefined" ? undefined : getPendingAuthFailure();
  if (pendingAuthFailure) return pendingAuthFailure;

  const {
    suppressErrorToast = false,
    responseFormat = "envelope",
    ...requestOptions
  } = options ?? {};
  // 通用 JSON 请求封装：统一补 region/lang/cookie，并抛出标准化错误。
  // When body is FormData, do not set Content-Type, let browser set it automatically
  const isFormData = requestOptions.body instanceof FormData;
  const method = (requestOptions.method ?? "GET").toUpperCase();
  const startedAt = Date.now();

  let response: Response;
  try {
    const executeRequest = () =>
      fetch(`${getApiFetchBaseUrl()}${url}`, {
        ...requestOptions,
        headers: {
          ...(isFormData ? {} : { "Content-Type": "application/json" }),
          "X-Region": getRegion(),
          "X-Registration-Platform": "WEB",
          ...(getClientLang() ? { "x-lang": getClientLang()! } : {}),
          ...(requestOptions.headers || {}),
        },
        credentials: "include",
      });
    const startedDemoGeneration = getPublicDemoSessionGeneration();
    response = await executeRequest();
    if (
      response.status === 401 &&
      (await renewPublicDemoSession({
        failedGeneration: startedDemoGeneration,
        signal: requestOptions.signal ?? undefined,
      }))
    ) {
      response = await executeRequest();
    }
  } catch (error) {
    if (isAbortError(error)) throw error;
    reportApiFailureSafely({
      url,
      method,
      status: 0,
      durationMs: Date.now() - startedAt,
      errorCode: "NETWORK_ERROR",
    });
    const fallback =
      typeof window !== "undefined"
        ? "网络异常，请稍后重试"
        : "Network request failed";
    throw new ApiFetchError(
      fallback,
      0,
      "NETWORK_ERROR",
      undefined,
      suppressErrorToast,
    );
  }

  const requestId =
    normalizeRequestId(response.headers.get("x-request-id")) ?? undefined;

  if (response.ok && responseFormat === "raw-json") {
    const raw = await response.text();
    try {
      return JSON.parse(raw) as T;
    } catch {
      if (requestId) setLastApiRequestId(requestId);
      reportApiFailureSafely({
        url,
        method,
        status: 502,
        durationMs: Date.now() - startedAt,
        requestId,
        errorCode: "INVALID_RESPONSE",
      });
      throw new ApiFetchError(
        "Invalid response from server",
        502,
        "INVALID_RESPONSE",
        undefined,
        suppressErrorToast,
        requestId,
      );
    }
  }

  const res = await readApiEnvelope<T>(response, suppressErrorToast, requestId, {
    url,
    method,
    startedAt,
  });

  if (response.status === 401) {
    if (requestId) setLastApiRequestId(requestId);
    const error = new ApiFetchError(
      res.message || "Unauthorized",
      response.status,
      envelopeErrorCode(res) || "UNAUTHORIZED",
      res.data,
      suppressErrorToast,
      requestId,
    );
    if (typeof window !== "undefined" && !isPublicDemoBrowser())
      return handleUnauthorized(error);
    throw error;
  }

  if (!response.ok) {
    if (requestId) setLastApiRequestId(requestId);
    const msg =
      (typeof res?.message === "string" && res.message) ||
      `Request failed (${response.status})`;
    const errorCode = envelopeErrorCode(res);
    const consentRequired = notifyAiDataConsentRequired(errorCode);
    reportApiFailureSafely({
      url,
      method,
      status: response.status,
      durationMs: Date.now() - startedAt,
      requestId,
      errorCode,
    });
    throw new ApiFetchError(
      httpErrorMessage(response.status, msg),
      response.status,
      errorCode,
      res.data,
      suppressErrorToast || consentRequired,
      requestId,
    );
  }

  return res.data;
};

export const apiDownloadFetch = async (url: string, options?: RequestInit) => {
  const pendingAuthFailure =
    typeof window === "undefined" ? undefined : getPendingAuthFailure();
  if (pendingAuthFailure) return pendingAuthFailure;

  const method = (options?.method ?? "GET").toUpperCase();
  const startedAt = Date.now();
  // 下载接口保留原始 blob，不走统一 response.data 解包。
  let response: Response;
  try {
    const executeRequest = () =>
      fetch(`${getApiFetchBaseUrl()}${url}`, {
        ...options,
        headers: {
          "X-Region": getRegion(),
          ...(getClientLang() ? { "x-lang": getClientLang()! } : {}),
          ...(options?.headers || {}),
        },
        credentials: "include",
      });
    const startedDemoGeneration = getPublicDemoSessionGeneration();
    response = await executeRequest();
    if (
      response.status === 401 &&
      (await renewPublicDemoSession({
        failedGeneration: startedDemoGeneration,
        signal: options?.signal ?? undefined,
      }))
    ) {
      response = await executeRequest();
    }
  } catch (error) {
    if (isAbortError(error)) throw error;
    reportApiFailureSafely({
      url,
      method,
      status: 0,
      durationMs: Date.now() - startedAt,
      errorCode: "NETWORK_ERROR",
    });
    throw new ApiFetchError("Network request failed", 0, "NETWORK_ERROR");
  }
  const requestId =
    normalizeRequestId(response.headers.get("x-request-id")) ?? undefined;
  if (response.status === 401) {
    if (requestId) setLastApiRequestId(requestId);
    const error = new ApiFetchError(
      "Unauthorized",
      401,
      "UNAUTHORIZED",
      undefined,
      false,
      requestId,
    );
    if (typeof window !== "undefined" && !isPublicDemoBrowser())
      return handleUnauthorized(error);
    throw error;
  }
  if (!response.ok) {
    if (requestId) setLastApiRequestId(requestId);
    const res = await readApiEnvelope<unknown>(response, false, requestId, {
      url,
      method,
      startedAt,
    });
    const errorCode = envelopeErrorCode(res);
    reportApiFailureSafely({
      url,
      method,
      status: response.status,
      durationMs: Date.now() - startedAt,
      requestId,
      errorCode,
    });
    throw new ApiFetchError(
      httpErrorMessage(
        response.status,
        res.message || `API request failed (${response.status})`,
      ),
      response.status,
      errorCode,
      res.data,
      false,
      requestId,
    );
  }
  const blob = await response.blob();
  const filename = parseDownloadFilename(
    response.headers.get("Content-Disposition"),
  );

  return { blob, filename };
};

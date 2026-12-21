import httpErrorMessages from "../../../../packages/messages/client-http-errors.json";
import { errorHttpStatus, isAbortError } from "@shared/runtime-reliability";

export class ApiFetchError<T = unknown> extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly errorCode?: string,
    readonly data?: T,
    readonly suppressNotification = false,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = "ApiFetchError";
  }
}

const UUID_SEGMENT =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_SEGMENT = /^\d+$/;
const OPAQUE_ID_SEGMENT = /^(?=.*[0-9])[A-Za-z0-9_-]{16,}$/;

export function sanitizeApiEndpoint(rawUrl: string): string {
  const withoutHash = rawUrl.split("#", 1)[0] ?? rawUrl;
  const pathOnly = withoutHash.split("?", 1)[0] ?? withoutHash;
  const normalized = pathOnly.startsWith("/") ? pathOnly : `/${pathOnly}`;
  return normalized
    .split("/")
    .map((segment) => {
      if (!segment) return segment;
      if (
        NUMERIC_SEGMENT.test(segment) ||
        UUID_SEGMENT.test(segment) ||
        OPAQUE_ID_SEGMENT.test(segment)
      ) {
        return ":id";
      }
      return segment;
    })
    .join("/");
}

export type ApiErrorKind =
  | "authentication"
  | "permission"
  | "not-found"
  | "validation"
  | "payload-too-large"
  | "rate-limit"
  | "network"
  | "server"
  | "cancelled"
  | "unknown";

export function classifyApiError(error: unknown): ApiErrorKind {
  if (isAbortError(error)) return "cancelled";

  const status = errorHttpStatus(error);
  if (status === 401) return "authentication";
  if (status === 403) return "permission";
  if (status === 404) return "not-found";
  if (status === 413) return "payload-too-large";
  if (status === 408 || status === 425 || status === 429) {
    return "rate-limit";
  }
  if (status != null && status >= 500) return "server";
  if (status != null && status >= 400) return "validation";

  if (
    error instanceof ApiFetchError &&
    (error.status === 0 || error.errorCode === "NETWORK_ERROR")
  ) {
    return "network";
  }

  return "unknown";
}

export function payloadTooLargeMessage(locale: string): string {
  const messages = Object.hasOwn(httpErrorMessages, locale)
    ? httpErrorMessages[locale as keyof typeof httpErrorMessages]
    : httpErrorMessages.en;
  return messages.payloadTooLarge;
}

import { isSupportedLocale, LOCALE_PATH_PATTERN } from "@/i18n/locales";

export const REQUEST_PATH_HEADER = "x-trainingload-request-path";
export const LOGIN_CALLBACK_PARAM = "callbackURL";

const OPTIONAL_LOCALE_PATH_PREFIX = `(?:(?:${LOCALE_PATH_PATTERN})/)?`;
const NON_RETURN_PATH_RE = new RegExp(
  `^/${OPTIONAL_LOCALE_PATH_PREFIX}(?:(?:setup|login|signup|forgot-password|reset-password|change-password|onboarding)(?:/|$)|auth/complete(?:/|$))`,
);
const LOCALE_ONLY_PATH_RE = new RegExp(`^/(?:${LOCALE_PATH_PATTERN})/?$`);

/**
 * Sanitize an incoming internal request path so it can safely be passed as
 * `callbackURL` in an unauthenticated redirect without allowing open redirects
 * or auth-route redirect loops.
 */
export function sanitizeServerCallbackPath(
  value: string | null | undefined,
): string | null {
  const trimmed = value?.trim();
  if (!trimmed || !trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return null;
  }

  try {
    const parsed = new URL(trimmed, "http://internal.local");
    if (parsed.origin !== "http://internal.local") {
      return null;
    }

    const pathname = parsed.pathname;
    if (
      pathname === "/" ||
      LOCALE_ONLY_PATH_RE.test(pathname) ||
      NON_RETURN_PATH_RE.test(pathname)
    ) {
      return null;
    }

    return `${pathname}${parsed.search}`;
  } catch {
    return null;
  }
}

export function buildUnauthenticatedRedirectLocation(options: {
  locale: string;
  isSelfHost: boolean;
  requestPath?: string | null;
}): string {
  const safeLocale = isSupportedLocale(options.locale) ? options.locale : "en";
  const targetRoute = options.isSelfHost ? "setup" : "login";
  const basePath = `/${safeLocale}/${targetRoute}`;
  const callbackPath = sanitizeServerCallbackPath(options.requestPath);
  if (!callbackPath) {
    return basePath;
  }
  return `${basePath}?${LOGIN_CALLBACK_PARAM}=${encodeURIComponent(callbackPath)}`;
}

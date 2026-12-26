import {
  analyticsCampaign,
  isProductAnalyticsToolId,
  isToolCtaPlacement,
} from "@shared/product-analytics";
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
  if (!callbackPath && !options.isSelfHost && options.requestPath) {
    // The home route must not become a return URL. Keep only known attribution.
    try {
      const home = new URL(options.requestPath, "http://internal.local");
      const tool = home.searchParams.get("tool");
      const cta = home.searchParams.get("cta");
      if (
        home.origin === "http://internal.local" &&
        (home.pathname === "/" || LOCALE_ONLY_PATH_RE.test(home.pathname)) &&
        home.searchParams.get("from") === "docs-tool" &&
        isProductAnalyticsToolId(tool) &&
        isToolCtaPlacement(cta)
      ) {
        return `${basePath}?${new URLSearchParams({ from: "docs-tool", tool, cta, ...analyticsCampaign((key) => home.searchParams.get(key)) })}`;
      }
    } catch {
      return basePath;
    }
  }
  if (!callbackPath) {
    return basePath;
  }
  return `${basePath}?${LOGIN_CALLBACK_PARAM}=${encodeURIComponent(callbackPath)}`;
}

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

export function loginAttribution(params: URLSearchParams) {
  const clean = new URLSearchParams();
  const from = params.get("from");
  const tool = params.get("tool");
  const cta = params.get("cta");
  if (
    from === "docs-tool" &&
    isProductAnalyticsToolId(tool) &&
    isToolCtaPlacement(cta)
  ) {
    clean.set("from", from);
    clean.set("tool", tool);
    clean.set("cta", cta);
  } else if (
    from &&
    [
      "docs-ai-coach",
      "docs-running-coach",
      "docs-cycling-coach",
      "docs-training-load",
      "docs-alt",
      "docs",
      "converter",
      "fit-course-converter",
    ].includes(from)
  )
    clean.set("from", from);
  for (const [key, value] of Object.entries(
    analyticsCampaign((key) => params.get(key)),
  ))
    clean.set(key, value);
  return clean;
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
      if (
        home.origin === "http://internal.local" &&
        options.requestPath.startsWith("/") &&
        !options.requestPath.startsWith("//") &&
        (home.pathname === "/" || LOCALE_ONLY_PATH_RE.test(home.pathname))
      ) {
        const attribution = loginAttribution(home.searchParams).toString();
        if (attribution) return basePath + "?" + attribution;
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

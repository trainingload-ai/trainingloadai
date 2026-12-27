import type { Metadata } from "next";
import { i18n, SEO_INDEXED_LANGUAGES } from "@/lib/i18n";

const HREFLANG_CODE_BY_LOCALE: Readonly<Record<string, string>> = {
  zh: "zh-Hans",
  "zh-hant": "zh-Hant",
};

export function isDefaultLocale(locale: string) {
  return locale === i18n.defaultLanguage;
}

/** as-needed locale prefix (default locale has no prefix) */
export function localePrefix(locale: string) {
  return isDefaultLocale(locale) ? "" : `/${locale}`;
}

/** SEO-only mapping; product routes, APIs, storage, and translations keep route locale ids. */
export function seoHreflangCodeForLocale(locale: string) {
  return HREFLANG_CODE_BY_LOCALE[locale] ?? locale;
}

function normalizeSitePath(path: string) {
  const withLeadingSlash = path.startsWith("/") ? path : `/${path}`;
  return withLeadingSlash === "/" ? "/" : withLeadingSlash.replace(/\/+$/, "");
}

export const ZONE_2_GUIDE_PATH = "/blog/zone-2-training-guide";

// These routes reject non-English requests. Other noindex translations can still render.
export const ENGLISH_ONLY_ROUTES = [
  "/pace-charts",
  "/pace-charts/5k",
  "/pace-charts/10k",
  "/pace-charts/15k",
  "/pace-charts/10-miles",
  "/pace-charts/half-marathon",
  "/pace-charts/half-marathon/1-30",
  "/pace-charts/half-marathon/1-40",
  "/pace-charts/half-marathon/1-45",
  "/pace-charts/half-marathon/2-00",
  "/pace-charts/marathon/2-55",
  "/pace-charts/marathon/3-15",
  "/pace-charts/marathon/3-25",
  "/pace-charts/marathon/3-45",
  "/pace-charts/marathon/4-30",
  "/running-times/1k",
  "/running-times/1-mile",
  "/running-times/1-5-mile",
  "/running-times/3k",
  "/running-times/2-mile",
  "/running-times/3-mile",
  "/running-times/5k",
  "/running-times/5-mile",
  "/running-times/10k",
  "/running-times/10-mile",
  "/running-times/half-marathon",
  "/cooper-test-calculator",
  "/swimming-calorie-calculator",
  "/stationary-bike-calorie-calculator",
  "/rowing-calorie-calculator",
  "/hiking-calorie-calculator",
  "/track-split-calculator",
  "/carb-loading-calculator",
  "/race-weight-calculator",
  "/sweat-rate-calculator",
  "/pace-band-generator",
  "/grade-adjusted-pace-calculator",
  "/features/mcp/claude-code",
  "/features/mcp/codex",
  "/features/mcp/gemini",
  "/features/mcp/claude",
  "/features/mcp/chatgpt",
  "/features/mcp/grok",
  "/features/mcp/cursor",
  "/features/mcp/coros",
  "/features/mcp/apple-health",
  "/features/mcp/intervals-icu",
  "/features/mcp/strava",
  "/features/mcp/wahoo",
  "/trust",
  "/blog/whoop-vs-garmin",
  "/blog/best-fitness-mcp-servers",
  "/docs/mcp/prompts",
  "/blog/coros-vs-garmin",
  "/blog/garmin-connect-plus-alternatives",
] as const;

/** Bilingual EN + JA routes; all other 8 locales return HTTP 404. */
export const BILINGUAL_EN_JA_PATHS = [
  "/pace-charts/marathon",
  "/pace-charts/marathon/3-00",
  "/pace-charts/marathon/3-30",
  "/pace-charts/marathon/4-00",
  "/running-times/marathon",
  "/steps-to-miles-calculator",
  "/walking-calorie-calculator",
  "/running-calorie-calculator",
  "/features/mcp/garmin",
] as const;

/** Bilingual EN + ZH routes; all other 8 locales return HTTP 404. */
export const BILINGUAL_EN_ZH_PATHS = [
  "/features/mcp/deepseek",
] as const;

export const ROUTE_ALLOWED_LOCALES: Readonly<
  Record<string, readonly string[]>
> = Object.fromEntries([
  ...BILINGUAL_EN_JA_PATHS.map((path) => [path, ["en", "ja"] as const]),
  ...BILINGUAL_EN_ZH_PATHS.map((path) => [path, ["en", "zh"] as const]),
]);

/** English-only SEO pages that should not be indexed or listed in non-English locales yet. */
export const ENGLISH_ONLY_INDEXED_PATHS = [
  "/fit-to-csv",
  "/combine-fit-files",
  "/combine-gpx-files",
  "/fit-file-repair",
  "/cycling-calorie-calculator",
  "/altitude-pace-calculator",
  "/heat-adjusted-pace-calculator",
  "/race-pace-conversion-chart",
  "/treadmill-pace-calculator",
  "/treadmill-calorie-calculator",
  ...ENGLISH_ONLY_ROUTES,
  "/docs/guide/garmin-connect-alternative-for-training-load",
  "/docs/guide/strava-alternative-for-training-load",
  "/docs/guide/chatgpt-and-claude-alternative-for-training-load",
  "/age-grading-calculator",
  "/watts-per-kg-calculator",
  "/ironman-training-plan",
  "/triathlon-training-plan",
  "/blog/hrv-numbers-by-age",
  "/blog/running-electrolytes",
  "/blog/running-form-drills",
  ZONE_2_GUIDE_PATH,
] as const;

const englishOnlyRoutes = new Set<string>(ENGLISH_ONLY_ROUTES);
const englishOnlyIndexedPaths = new Set<string>(ENGLISH_ONLY_INDEXED_PATHS);

export function isEnglishOnlyIndexedPath(path: string): boolean {
  return englishOnlyIndexedPaths.has(normalizeSitePath(path));
}

export function allowedLocalesForPath(path: string): readonly string[] | null {
  const normalized = normalizeSitePath(path);
  if (Object.hasOwn(ROUTE_ALLOWED_LOCALES, normalized)) {
    return ROUTE_ALLOWED_LOCALES[normalized];
  }
  if (englishOnlyRoutes.has(normalized)) {
    return [i18n.defaultLanguage];
  }
  return null;
}

export function isLocaleAllowedForPath(locale: string, path: string): boolean {
  const allowed = allowedLocalesForPath(path);
  return allowed ? allowed.includes(locale) : true;
}

export function seoIndexedLanguagesForPath(path: string): readonly string[] {
  const normalized = normalizeSitePath(path);
  if (Object.hasOwn(ROUTE_ALLOWED_LOCALES, normalized)) {
    return ROUTE_ALLOWED_LOCALES[normalized];
  }
  if (isEnglishOnlyIndexedPath(normalized)) {
    return [i18n.defaultLanguage];
  }
  return SEO_INDEXED_LANGUAGES;
}

export function robotsForPublicPath(
  locale: string,
  path: string,
): Metadata["robots"] {
  const index = seoIndexedLanguagesForPath(path).includes(locale);
  return {
    index,
    follow: true,
    googleBot: {
      index,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  };
}

/** Build a site-relative path with as-needed locale prefix */
export function withLocalePath(locale: string, path: string) {
  const normalized = normalizeSitePath(path);
  if (normalized === "/") return localePrefix(locale) || "/";
  return `${localePrefix(locale)}${normalized}`;
}

/** Build a canonical absolute URL without redirecting trailing slashes. */
export function absoluteLocalizedUrl(
  siteUrl: string,
  locale: string,
  path: string,
) {
  const base = siteUrl.replace(/\/+$/, "");
  return `${base}${withLocalePath(locale, path)}`;
}

export function absoluteAlternatesForLocales(
  siteUrl: string,
  path: string,
  locales: readonly string[],
  xDefaultLocale: string | null = i18n.defaultLanguage,
) {
  return {
    ...Object.fromEntries(
      locales.map((locale) => [
        seoHreflangCodeForLocale(locale),
        absoluteLocalizedUrl(siteUrl, locale, path),
      ]),
    ),
    ...(xDefaultLocale
      ? {
          "x-default": absoluteLocalizedUrl(siteUrl, xDefaultLocale, path),
        }
      : {}),
  };
}

export function alternatesLanguagesForPath(path: string) {
  return {
    ...Object.fromEntries(
      seoIndexedLanguagesForPath(path).map((locale) => [
        seoHreflangCodeForLocale(locale),
        withLocalePath(locale, path),
      ]),
    ),
    "x-default": withLocalePath(i18n.defaultLanguage, path),
  };
}

export function absoluteAlternatesForPath(siteUrl: string, path: string) {
  return absoluteAlternatesForLocales(
    siteUrl,
    path,
    seoIndexedLanguagesForPath(path),
  );
}

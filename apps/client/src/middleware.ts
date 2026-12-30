import createIntlMiddleware from "next-intl/middleware";
import type { NextRequest } from "next/server";
import { routing } from "./i18n/routing";
import { NextResponse } from "next/server";
import {
  LOCALE_COOKIE_NAME,
  resolveRequestLocale,
} from "@/lib/locale-preference";
import { REQUEST_PATH_HEADER } from "@/lib/request-path-header";
import { shouldRewriteUnprefixedPath } from "@/lib/unprefixed-locale-routing";
import { isSelfHostModeEnabled } from "@/lib/self-host-env";
import { isSensitiveDeploymentPath } from "@deployment/route-policy";

// 创建国际化中间件
const intlMiddleware = createIntlMiddleware(routing);
const UNPREFIXED_AUTH_PATHS = new Set([
  "/setup",
  "/login",
  "/signup",
  "/forgot-password",
  "/change-password",
  "/reset-password",
  "/auth/error",
  "/oauth/consent",
]);

function matchSupportedLocale(value: string | null | undefined) {
  const candidates = value?.split(/\s+/).filter(Boolean) ?? [];
  for (const candidate of candidates) {
    const exact = routing.locales.find(
      (locale) => locale.toLowerCase() === candidate.toLowerCase(),
    );
    if (exact) return exact;
  }
  return null;
}

function resolvePreferredLocale(request: NextRequest, rawUrl: URL) {
  const oauthLocale = matchSupportedLocale(
    rawUrl.searchParams.get("ui_locales"),
  );
  return resolveRequestLocale({
    queryLocale: oauthLocale ?? rawUrl.searchParams.get("locale"),
    cookieLocale: request.cookies.get(LOCALE_COOKIE_NAME)?.value,
    acceptLanguage: request.headers.get("accept-language"),
  });
}

// Build same-origin redirect/rewrite targets from the standard Web URL rather
// than NextRequest.nextUrl. Next.js's NextURL constructor replaces 127.0.0.1
// and [::1] with "localhost" across the entire URL string (including query
// parameters), which breaks signed OAuth redirect_uri values for RFC 8252
// native loopback clients.
function buildSameOriginUrl(rawUrl: URL, pathname: string) {
  const target = new URL(rawUrl.toString());
  target.pathname = pathname;
  return target;
}

function rewriteWithLocale(request: NextRequest, rawUrl: URL) {
  const locale = resolvePreferredLocale(request, rawUrl);
  const url = buildSameOriginUrl(rawUrl, `/${locale}${rawUrl.pathname}`);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(
    REQUEST_PATH_HEADER,
    `${rawUrl.pathname}${rawUrl.search}`,
  );
  const response = NextResponse.rewrite(url, {
    request: { headers: requestHeaders },
  });
  if (isSensitiveDeploymentPath(rawUrl.pathname)) {
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  response.cookies.set(LOCALE_COOKIE_NAME, locale, {
    path: "/",
    maxAge: 31536000,
    sameSite: "lax",
  });
  return response;
}

export function middleware(request: NextRequest) {
  const rawUrl = new URL(request.url);

  // Always overwrite the internal request-path header so Server Components can
  // preserve callbackURL on SSR auth redirects without trusting browser input.
  request.headers.set(
    REQUEST_PATH_HEADER,
    `${rawUrl.pathname}${rawUrl.search}`,
  );

  if (isSelfHostModeEnabled(process.env.NEXT_PUBLIC_SELF_HOST_MODE)) {
    const segments = rawUrl.pathname.split("/").filter(Boolean);
    const locale = routing.locales.find((item) => item === segments[0]);
    const route = locale ? segments[1] : segments[0];
    if (["login", "signup", "forgot-password", "reset-password", "change-password"].includes(route)) {
      const url = buildSameOriginUrl(
        rawUrl,
        `/${locale ?? resolvePreferredLocale(request, rawUrl)}/setup`,
      );
      return NextResponse.redirect(url, 307);
    }
  }
  if (shouldRewriteUnprefixedPath(rawUrl.pathname)) {
    return rewriteWithLocale(request, rawUrl);
  }

  if (rawUrl.pathname === "/") {
    const url = buildSameOriginUrl(
      rawUrl,
      `/${resolvePreferredLocale(request, rawUrl)}`,
    );
    return NextResponse.redirect(url, 307);
  }

  if (UNPREFIXED_AUTH_PATHS.has(rawUrl.pathname)) {
    const url = buildSameOriginUrl(
      rawUrl,
      `/${resolvePreferredLocale(request, rawUrl)}${rawUrl.pathname}`,
    );
    return NextResponse.redirect(url, 307);
  }

  // Delegate remaining localized routes to next-intl middleware.
  const response = intlMiddleware(request);

  return response;
}

export const config = {
  matcher: ["/((?!api|mcp|_next|_vercel|.*\\..*).*)"],
};

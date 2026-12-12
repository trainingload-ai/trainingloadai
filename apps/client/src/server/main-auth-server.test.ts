import { afterEach, describe, expect, it, vi } from "vitest";
import { PUBLIC_DEMO_TOKEN_COOKIE } from "@shared/public-demo-policy";
import {
  buildUnauthenticatedRedirectLocation,
  REQUEST_PATH_HEADER,
  sanitizeServerCallbackPath,
} from "@/lib/request-path-header";
import {
  resolveMainLayoutAuth,
  sanitizeInitialViewerSession,
} from "./main-auth-server";

let mockedServerApiBaseUrl = "http://backend:3001";

vi.mock("@/lib/server-api-base-url", () => ({
  getServerApiBaseUrl: () => mockedServerApiBaseUrl,
}));

afterEach(() => {
  mockedServerApiBaseUrl = "http://backend:3001";
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("server callback path sanitization", () => {
  it("preserves safe internal paths and query strings", () => {
    expect(sanitizeServerCallbackPath("/zh/activities?tab=all")).toBe(
      "/zh/activities?tab=all",
    );
    expect(
      buildUnauthenticatedRedirectLocation({
        locale: "zh",
        isSelfHost: false,
        requestPath: "/zh/activities?sport=RUN",
      }),
    ).toBe("/zh/login?callbackURL=%2Fzh%2Factivities%3Fsport%3DRUN");
    expect(
      buildUnauthenticatedRedirectLocation({
        locale: "en",
        isSelfHost: true,
        requestPath: "/en/calendar?date=2026-12-12",
      }),
    ).toBe("/en/setup?callbackURL=%2Fen%2Fcalendar%3Fdate%3D2026-12-12");
  });

  it("drops root paths, auth routes, and open-redirect attempts", () => {
    expect(sanitizeServerCallbackPath("/")).toBeNull();
    expect(sanitizeServerCallbackPath("/zh")).toBeNull();
    expect(sanitizeServerCallbackPath("/en/")).toBeNull();
    expect(sanitizeServerCallbackPath("/zh/login")).toBeNull();
    expect(sanitizeServerCallbackPath("/en/setup")).toBeNull();
    expect(sanitizeServerCallbackPath("//evil.example/phish")).toBeNull();
    expect(sanitizeServerCallbackPath("https://evil.example/phish")).toBeNull();
    expect(
      buildUnauthenticatedRedirectLocation({
        locale: "zh",
        isSelfHost: false,
        requestPath: "/zh",
      }),
    ).toBe("/zh/login");
  });
});

describe("resolveMainLayoutAuth across four runtimes", () => {
  it("redirects immediately on Managed Cloud when no session cookie exists", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);

    const headers = new Headers({
      [REQUEST_PATH_HEADER]: "/zh/account?tab=profile",
    });
    const result = await resolveMainLayoutAuth({
      requestHeaders: headers,
      locale: "zh",
      isSelfHost: false,
      isPublicDemo: false,
    });

    expect(fetcher).not.toHaveBeenCalled();
    expect(result).toEqual({
      kind: "redirect",
      location: "/zh/login?callbackURL=%2Fzh%2Faccount%3Ftab%3Dprofile",
    });
  });

  it("verifies Better Auth cookie on Managed Cloud and strips sensitive fields", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      Response.json({
        session: {
          id: "sess-secret-1",
          token: "super-secret-token-must-never-leak",
          ipAddress: "198.51.100.1",
        },
        user: {
          id: "user-1",
          name: "Athlete",
          email: "athlete@example.com",
          image: "https://assets.trainingload.ai/a.png",
          emailVerified: true,
          role: "admin",
          passwordHash: "must-never-leak",
        },
      }),
    );
    vi.stubGlobal("fetch", fetcher);

    const headers = new Headers({
      cookie: "__Secure-better-auth.session_token=opaque-cookie",
      [REQUEST_PATH_HEADER]: "/en/activities",
    });
    const result = await resolveMainLayoutAuth({
      requestHeaders: headers,
      locale: "en",
      isSelfHost: false,
      isPublicDemo: false,
    });

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(String(fetcher.mock.calls[0][0])).toBe(
      "http://backend:3001/auth/get-session",
    );
    expect(result).toEqual({
      kind: "authenticated",
      initialSession: {
        user: {
          id: "user-1",
          name: "Athlete",
          email: "athlete@example.com",
          image: "https://assets.trainingload.ai/a.png",
          emailVerified: true,
        },
      },
    });
    expect(JSON.stringify(result)).not.toContain("super-secret-token");
    expect(JSON.stringify(result)).not.toContain("passwordHash");
  });

  it("resolves /auth/get-session from origin and forwards Desktop credential on Desktop/Self-host", async () => {
    mockedServerApiBaseUrl = "http://127.0.0.1:43210/api";
    vi.stubEnv("NEXT_PUBLIC_SELF_HOST_MODE", "core-local");
    vi.stubEnv("DESKTOP_INTERNAL_CREDENTIAL", "desktop-secret-123");

    const fetcher = vi.fn().mockResolvedValue(
      Response.json({
        user: { id: "owner-1", name: "Local Owner", email: "", emailVerified: true },
      }),
    );
    vi.stubGlobal("fetch", fetcher);

    const headers = new Headers({
      cookie: "trainingload-self-host-43211.session_token=desktop-cookie",
      [REQUEST_PATH_HEADER]: "/zh/calendar",
    });
    const result = await resolveMainLayoutAuth({
      requestHeaders: headers,
      locale: "zh",
      isSelfHost: true,
      isPublicDemo: false,
    });

    expect(String(fetcher.mock.calls[0][0])).toBe(
      "http://127.0.0.1:43210/auth/get-session",
    );
    expect(
      (fetcher.mock.calls[0][1].headers as Headers).get(
        "x-trainingload-desktop-credential",
      ),
    ).toBe("desktop-secret-123");
    expect(result.kind).toBe("authenticated");
  });

  it("redirects to /setup on Self-host when session cookie is absent or revoked", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json(null));
    vi.stubGlobal("fetch", fetcher);

    const noCookieResult = await resolveMainLayoutAuth({
      requestHeaders: new Headers({ [REQUEST_PATH_HEADER]: "/zh/plans" }),
      locale: "zh",
      isSelfHost: true,
      isPublicDemo: false,
    });
    expect(noCookieResult).toEqual({
      kind: "redirect",
      location: "/zh/setup?callbackURL=%2Fzh%2Fplans",
    });

    const revokedCookieResult = await resolveMainLayoutAuth({
      requestHeaders: new Headers({
        cookie: "better-auth.session_token=expired",
        [REQUEST_PATH_HEADER]: "/zh/plans",
      }),
      locale: "zh",
      isSelfHost: true,
      isPublicDemo: false,
    });
    expect(revokedCookieResult).toEqual({
      kind: "redirect",
      location: "/zh/setup?callbackURL=%2Fzh%2Fplans",
    });
  });

  it("falls back safely to client auth when upstream fails transiently", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("upstream error", { status: 503 })),
    );

    const result = await resolveMainLayoutAuth({
      requestHeaders: new Headers({
        cookie: "better-auth.session_token=still-valid",
        [REQUEST_PATH_HEADER]: "/en/activities",
      }),
      locale: "en",
      isSelfHost: false,
      isPublicDemo: false,
    });

    expect(result).toEqual({ kind: "client-fallback" });
  });

  it("recognizes Public Demo requests with and without an existing demo cookie", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);

    const firstVisit = await resolveMainLayoutAuth({
      requestHeaders: new Headers(),
      locale: "en",
      isSelfHost: false,
      isPublicDemo: true,
    });
    expect(firstVisit).toEqual({ kind: "public-demo", hasSessionCookie: false });

    const returningVisit = await resolveMainLayoutAuth({
      requestHeaders: new Headers({
        cookie: `${PUBLIC_DEMO_TOKEN_COOKIE}=demo-token-1`,
      }),
      locale: "en",
      isSelfHost: false,
      isPublicDemo: true,
    });
    expect(returningVisit).toEqual({
      kind: "public-demo",
      hasSessionCookie: true,
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects malformed user payloads in sanitizeInitialViewerSession", () => {
    expect(sanitizeInitialViewerSession(null)).toBeNull();
    expect(sanitizeInitialViewerSession({ user: { id: "   " } })).toBeNull();
    expect(sanitizeInitialViewerSession({})).toBeNull();
  });
});

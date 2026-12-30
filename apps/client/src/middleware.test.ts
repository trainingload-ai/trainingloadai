import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { shouldRewriteUnprefixedPath } from "./lib/unprefixed-locale-routing";
import { REQUEST_PATH_HEADER } from "./lib/request-path-header";
import { middleware } from "./middleware";

describe("unprefixed callback routing", () => {
  it("classifies the auth completion URL as an internal locale rewrite", () => {
    expect(shouldRewriteUnprefixedPath("/auth/complete")).toBe(true);
    expect(shouldRewriteUnprefixedPath("/other")).toBe(false);
  });

  it("keeps deployment route policy inside the middleware", () => {
    const source = readFileSync(
      resolve(process.cwd(), "src/middleware.ts"),
      "utf8",
    );
    expect(source).toContain("shouldRewriteUnprefixedPath");
    expect(source).toContain("isSensitiveDeploymentPath");
    expect(source).toContain(
      'response.headers.set("Referrer-Policy", "no-referrer")',
    );
    expect(source).toContain("REQUEST_PATH_HEADER");
  });
});

describe("OAuth consent and auth redirects preserve loopback query strings", () => {
  beforeEach(() => {
    // Mirrors next.config.ts skipMiddlewareUrlNormalize: true in runtime tests
    // so NextRequest keeps the raw incoming request.url intact.
    vi.stubEnv("__NEXT_NO_MIDDLEWARE_URL_NORMALIZE", "true");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("preserves RFC 8252 127.0.0.1 redirect_uri and sig byte-for-byte on /oauth/consent redirect", () => {
    const rawQuery =
      "?redirect_uri=http%3A%2F%2F127.0.0.1%3A45999%2Fcallback&sig=probe_hmac_sig&ui_locales=zh";
    const req = new NextRequest(
      `https://app.trainingload.ai/oauth/consent${rawQuery}`,
    );

    const res = middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location");
    expect(location).toBe(
      `https://app.trainingload.ai/zh/oauth/consent${rawQuery}`,
    );
    expect(location).not.toContain("localhost");
    expect(req.headers.get(REQUEST_PATH_HEADER)).toBe(
      `/oauth/consent${rawQuery}`,
    );
  });

  it("preserves IPv6 [::1] redirect_uri (encoded and literal) and sig byte-for-byte on /oauth/consent redirect", () => {
    for (const rawQuery of [
      "?redirect_uri=http%3A%2F%2F%5B%3A%3A1%5D%3A45999%2Fcallback&sig=probe_v6_sig",
      "?redirect_uri=http://[::1]:45999/callback&sig=probe_v6_raw",
    ]) {
      const req = new NextRequest(
        `https://app.trainingload.ai/oauth/consent${rawQuery}`,
        { headers: { "accept-language": "en-US,en;q=0.9" } },
      );

      const res = middleware(req);

      expect(res.status).toBe(307);
      const location = res.headers.get("location");
      expect(location).toBe(
        `https://app.trainingload.ai/en/oauth/consent${rawQuery}`,
      );
      expect(location).not.toContain("localhost");
    }
  });

  it("preserves 127.0.0.1 inside /login callbackURL and stays strictly same-origin", () => {
    const rawQuery =
      "?callbackURL=%2Foauth%2Fconsent%3Fredirect_uri%3Dhttp%253A%252F%252F127.0.0.1%253A45999%252Fcallback%26sig%3Dprobe";
    const req = new NextRequest(
      `https://app.trainingload.ai/login${rawQuery}`,
      { headers: { "accept-language": "zh-CN,zh;q=0.9" } },
    );

    const res = middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location");
    expect(location).toBe(`https://app.trainingload.ai/zh/login${rawQuery}`);
    expect(new URL(location!).origin).toBe("https://app.trainingload.ai");
  });

  it("preserves standard HTTPS redirect_uri and respects ui_locales/accept-language resolution", () => {
    const rawQuery =
      "?redirect_uri=https%3A%2F%2Fchatgpt.com%2Fconnector_platform_oauth_redirect&sig=web_sig";
    const req = new NextRequest(
      `https://app.trainingload.ai/oauth/consent${rawQuery}`,
      { headers: { "accept-language": "en-US,en;q=0.9" } },
    );

    const res = middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location");
    expect(location).toBe(
      `https://app.trainingload.ai/en/oauth/consent${rawQuery}`,
    );
    expect(new URL(location!).origin).toBe("https://app.trainingload.ai");
  });

  it("enables skipMiddlewareUrlNormalize in next.config.ts so Next.js runtime does not rewrite Location via NextURL", () => {
    const nextConfigSource = readFileSync(
      resolve(process.cwd(), "next.config.ts"),
      "utf8",
    );
    expect(nextConfigSource).toMatch(/skipMiddlewareUrlNormalize\s*:\s*true/);
  });

  it("excludes /mcp from locale middleware matcher while keeping /settings/mcp localized", () => {
    const source = readFileSync(
      resolve(process.cwd(), "src/middleware.ts"),
      "utf8",
    );
    expect(source).toContain('matcher: ["/((?!api|mcp|_next|_vercel|.*\\\\..*).*)"]');
  });

  it("does not redirect /login to /setup when NEXT_PUBLIC_SELF_HOST_MODE is false or 0", () => {
    for (const falsy of ["false", "FALSE", "0", "off", "no", ""]) {
      vi.stubEnv("NEXT_PUBLIC_SELF_HOST_MODE", falsy);
      const req = new NextRequest("https://app.trainingload.ai/login", {
        headers: { "accept-language": "en-US,en;q=0.9" },
      });
      const res = middleware(req);
      expect(res.headers.get("location")).toBe(
        "https://app.trainingload.ai/en/login",
      );
    }

    vi.stubEnv("NEXT_PUBLIC_SELF_HOST_MODE", "core-local");
    const selfHostReq = new NextRequest("https://app.trainingload.ai/login", {
      headers: { "accept-language": "en-US,en;q=0.9" },
    });
    const selfHostRes = middleware(selfHostReq);
    expect(selfHostRes.headers.get("location")).toBe(
      "https://app.trainingload.ai/en/setup",
    );
  });
});

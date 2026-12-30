import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  isAnalyticsIdentity,
  isLocalAnalyticsHostname,
  isSelfHostOperationEventName,
  redactAnalyticsText,
  safeBrowserPersonProperties,
  safeBrowserProperties,
  sanitizeAnalyticsUrl,
  stripUrlCredentials,
  toSelfHostGa4OperationName,
} from "@shared/product-analytics";

describe("isLocalAnalyticsHostname", () => {
  it.each([
    "localhost",
    "app.localhost",
    "127.0.0.1",
    "0.0.0.0",
    "192.168.31.131",
    "10.0.0.8",
    "172.16.0.1",
    "172.31.255.254",
    "169.254.1.2",
    "::1",
    "[::1]",
    "fe80::1",
    "fd00::1",
    "trainingload.local",
  ])("treats %s as local", (hostname) => {
    expect(isLocalAnalyticsHostname(hostname)).toBe(true);
  });

  it.each([
    "trainingload.ai",
    "app.trainingload.ai",
    "dev.trainingload.ai",
    "172.15.0.1",
    "172.32.0.1",
  ])("allows analytics on %s", (hostname) => {
    expect(isLocalAnalyticsHostname(hostname)).toBe(false);
  });
});

describe("self-host operation analytics contract", () => {
  it("only accepts fixed operation names", () => {
    expect(isSelfHostOperationEventName("onboarding_started")).toBe(true);
    expect(isSelfHostOperationEventName("activity_123456_opened")).toBe(false);
    expect(isSelfHostOperationEventName("training_value_recorded")).toBe(false);
  });

  it("maps page views to a route-free operation", () => {
    expect(toSelfHostGa4OperationName("$pageview")).toBe("screen_opened");
  });
});

describe("sanitizeAnalyticsUrl", () => {
  it("keeps allowlisted attribution params, strips secrets and hash, and drops poisoned values", () => {
    expect(
      sanitizeAnalyticsUrl(
        "https://www.trainingload.ai/en/tools?utm_source=google&UTM_MEDIUM=cpc&utm_campaign=spring&utm_term=vo2&utm_content=hero&utm_id=42&gclid=g1&fbclid=f1&msclkid=m1&ref=docs&token=tl_mcp_secret&code=abc&email=a@b.com&callbackURL=https://evil.test#section",
      ),
    ).toBe(
      "https://www.trainingload.ai/en/tools?utm_source=google&utm_medium=cpc&utm_campaign=spring&utm_term=vo2&utm_content=hero&utm_id=42&gclid=g1&fbclid=f1&msclkid=m1&ref=docs",
    );
    expect(
      sanitizeAnalyticsUrl(
        "/en/signup?utm_source=athlete@example.com&utm_campaign=sk-proj-1234567890abcdef&ref=safe_partner&state=xyz#frag",
      ),
    ).toBe("/en/signup?ref=safe_partner");
    expect(sanitizeAnalyticsUrl("$direct")).toBe("$direct");
  });

  it("strips embedded credentials, rejects dangerous schemes, and strips query/hash on non-http schemes and bare paths", () => {
    expect(
      sanitizeAnalyticsUrl(
        "https://user:pass@app.trainingload.ai/en?utm_source=x&token=1#frag",
      ),
    ).toBe("https://app.trainingload.ai/en?utm_source=x");
    expect(
      sanitizeAnalyticsUrl(
        "//user:pass@app.trainingload.ai/en?utm_source=x&token=1#frag",
      ),
    ).toBe("//app.trainingload.ai/en?utm_source=x");

    expect(sanitizeAnalyticsUrl("javascript:alert(1)")).toBe("[REDACTED]");
    expect(sanitizeAnalyticsUrl("data:text/html;base64,PHNjcmlwdD4=")).toBe(
      "[REDACTED]",
    );
    expect(sanitizeAnalyticsUrl("vbscript:msgbox(1)")).toBe("[REDACTED]");

    expect(
      sanitizeAnalyticsUrl(
        "trainingload://callback?code=oauth_code&token=secret&state=xyz#frag",
      ),
    ).toBe("trainingload://callback");
    expect(
      sanitizeAnalyticsUrl("android-app://com.foo/bar?q=1#h"),
    ).toBe("android-app://com.foo/bar");
    expect(sanitizeAnalyticsUrl("en/signup?token=secret#frag")).toBe(
      "en/signup",
    );
  });

  it("redacts 3-segment JWTs, %40 emails, %20 Bearer tokens, and checks sensitivity before truncation", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEyMyJ9.secret_sig_tail";
    expect(
      sanitizeAnalyticsUrl(
        `https://app.trainingload.ai/cb/${jwt}/alice%40example.com/Bearer%20secret_tok?ref=ok`,
      ),
    ).toBe(
      "https://app.trainingload.ai/cb/[REDACTED_JWT]/[REDACTED_EMAIL]/Bearer%20[REDACTED]?ref=ok",
    );
    expect(redactAnalyticsText(`auth ${jwt} mail bob%40example.com`)).toBe(
      "auth [REDACTED_JWT] mail [REDACTED_EMAIL]",
    );

    const poisonedPastLimit = `${"a".repeat(125)}user@example.com`;
    const poisonedKeyPastLimit = `${"a".repeat(120)} sk-proj-1234567890abcdef`;
    expect(
      sanitizeAnalyticsUrl(
        `https://app.trainingload.ai/en?utm_source=${encodeURIComponent(poisonedPastLimit)}&utm_campaign=${encodeURIComponent(poisonedKeyPastLimit)}&ref=clean`,
      ),
    ).toBe("https://app.trainingload.ai/en?ref=clean");
  });

  it("redacts URL credentials, cookies, and sensitive key-value pairs in linear time without ReDoS", () => {
    const mixed = redactAnalyticsText(
      "Failed cookie=sid_CANARY password=pass_CANARY access_token=tok_CANARY http://admin:secret_CANARY@localhost:3001/api",
    );
    expect(mixed).toBe(
      "Failed cookie=[REDACTED] password=[REDACTED] access_token=[REDACTED] http://localhost:3001/api",
    );
    expect(mixed).not.toContain("CANARY");

    const cookieHeader = redactAnalyticsText(
      "cookie: a=1; better-auth.session_token=CANARY",
    );
    expect(cookieHeader).toBe("cookie: [REDACTED]");
    expect(cookieHeader).not.toContain("CANARY");

    const multi = redactAnalyticsText(
      "a=1; better-auth.session_token=CANARY id_token=CANARY client_secret=CANARY Authorization: Basic dXNlcjpwYXNz",
    );
    expect(multi).not.toContain("CANARY");
    expect(multi).not.toContain("dXNlcjpwYXNz");

    expect(
      stripUrlCredentials("http://admin:secret_CANARY@localhost:3001/api"),
    ).toBe("http://localhost:3001/api");

    const samples = [
      "a".repeat(50000),
      "a".repeat(100000),
      "a.".repeat(50000),
      `a@${"b.".repeat(20000)}`,
      ":=".repeat(50000),
      `${"//".repeat(25000)}a@`,
    ];
    for (const sample of samples) {
      let best = Number.POSITIVE_INFINITY;
      let out = "";
      for (let run = 0; run < 3; run += 1) {
        const start = performance.now();
        out = redactAnalyticsText(sample);
        best = Math.min(best, performance.now() - start);
      }
      expect(best).toBeLessThan(50);
      expect(out.length).toBeGreaterThan(0);
    }
  });
});

describe("safeBrowserProperties and safeBrowserPersonProperties", () => {
  it("rebuilds standard Web Analytics fields with domain-only referrer, safe slug UTM, and redacted dynamic paths", () => {
    const props = safeBrowserProperties(
      {
        token: "phc_test",
        distinct_id: "01941234-5678-7abc-8def-0123456789ab",
        $current_url:
          "https://app.trainingload.ai/en/activities/abc12345def67890?utm_source=partner_blog&utm_campaign=winter_promo_2026&utm_content=top_banner&utm_term=vo2_max&utm_id=camp_9&gclid=g_123&fbclid=f_456&msclkid=m_789&ref=run_club&token=secret&email=a@b.com#hash",
        $referrer:
          "https://user:pass@www.google.com/search?q=private_query&token=secret#frag",
        $lib: "web",
        $lib_version: "1.467.3",
        $browser: "Chrome",
        $browser_version: 131,
        $os: "Mac OS X",
        $os_version: "10_15_7",
        $device_type: "Desktop",
        $viewport_width: 1440,
        $viewport_height: 900,
        $screen_width: 2880,
        $screen_height: 1800,
        $browser_language: "zh-CN",
        $browser_language_prefix: "zh",
        $raw_user_agent: "Mozilla/5.0 SECRET",
        $ip: "203.0.113.10",
        $initial_referrer: "https://example.com/private/path?secret=1",
      },
      "client",
      "phc_test",
    );

    expect(props).toMatchObject({
      app: "client",
      token: "phc_test",
      $host: "app.trainingload.ai",
      $pathname: "/en/activities/:id",
      $current_url:
        "https://app.trainingload.ai/en/activities/:id?utm_source=partner_blog&utm_campaign=winter_promo_2026&utm_content=top_banner&utm_term=vo2_max&utm_id=camp_9&gclid=g_123&fbclid=f_456&msclkid=m_789&ref=run_club",
      $referrer: "https://www.google.com/",
      $referring_domain: "www.google.com",
      $lib: "web",
      $lib_version: "1.467.3",
      $browser: "Chrome",
      $browser_version: 131,
      $os: "Mac OS X",
      $os_version: "10_15_7",
      $device_type: "Desktop",
      $viewport_width: 1440,
      $viewport_height: 900,
      $screen_width: 2880,
      $screen_height: 1800,
      $browser_language: "zh-CN",
      $browser_language_prefix: "zh",
      utm_source: "partner_blog",
      utm_campaign: "winter_promo_2026",
      utm_content: "top_banner",
      utm_term: "vo2_max",
      utm_id: "camp_9",
      gclid: "g_123",
      fbclid: "f_456",
      msclkid: "m_789",
      ref: "run_club",
      has_gclid: true,
      has_fbclid: true,
      has_msclkid: true,
    });
    const serialized = JSON.stringify(props);
    expect(serialized).not.toContain("abc12345def67890");
    expect(serialized).not.toContain("private_query");
    expect(serialized).not.toContain("user:pass");
    expect(serialized).not.toContain("secret");
    expect(serialized).not.toContain("203.0.113.10");
    expect(serialized).not.toContain("Mozilla");
    expect(props.$raw_user_agent).toBeUndefined();
    expect(props.$ip).toBeUndefined();
    expect(props.$initial_referrer).toBeUndefined();
  });

  it("drops untrusted hosts, dangerous referrers, and poisoned attribution slugs", () => {
    const props = safeBrowserProperties(
      {
        $current_url:
          "https://evil.invalid/en/login?utm_source=alice@example.com&utm_campaign=sk-1234567890abcdef&ref=" +
          "a".repeat(129),
        $referrer: "javascript:alert(1)",
      },
      "docs",
    );
    expect(props.$host).toBeUndefined();
    expect(props.$pathname).toBeUndefined();
    expect(props.$current_url).toBeUndefined();
    expect(props.$referrer).toBeUndefined();
    expect(props.$referring_domain).toBeUndefined();
    expect(props.utm_source).toBeUndefined();
    expect(props.utm_campaign).toBeUndefined();
    expect(props.ref).toBeUndefined();

    const dataRef = safeBrowserProperties(
      {
        $current_url: "http://127.0.0.1:37662/zh/fit-file-viewer?utm_campaign=local_run&secret=1#h",
        $referrer: "data:text/html,hi",
      },
      "docs",
    );
    expect(dataRef.$host).toBe("127.0.0.1:37662");
    expect(dataRef.$pathname).toBe("/zh/fit-file-viewer");
    expect(dataRef.$current_url).toBe(
      "http://127.0.0.1:37662/zh/fit-file-viewer?utm_campaign=local_run",
    );
    expect(dataRef.$referrer).toBeUndefined();
  });

  it("redacts sensitive fragments inside docs paths and filters $set/$set_once allowlists", () => {
    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEyMyJ9.secret_sig_tail";
    const props = safeBrowserProperties(
      {
        $current_url: `https://www.trainingload.ai/zh/tools/alice%40example.com/${jwt}`,
      },
      "docs",
    );
    expect(props.$pathname).toBe("/zh/tools/:id/:id");
    expect(props.$current_url).toBe(
      "https://www.trainingload.ai/zh/tools/:id/:id",
    );

    const clientCases = [
      [
        "https://app.trainingload.ai/en/activities/abc123/CANARY",
        "/en/activities/:id/:id",
      ],
      [
        "https://app.trainingload.ai/en/gift/redeem/GIFT-CANARY",
        "/en/gift/redeem/:id",
      ],
      ["https://app.trainingload.ai/en/calendar/CANARY", "/en/calendar/:id"],
    ] as const;
    for (const [url, expectedPath] of clientCases) {
      const res = safeBrowserProperties({ $current_url: url }, "client");
      expect(res.$pathname).toBe(expectedPath);
      expect(res.$current_url).toBe(`https://app.trainingload.ai${expectedPath}`);
    }

    const docsCases = [
      [
        "https://www.trainingload.ai/en/fit-file-viewer/My_Private_Run.fit",
        "/en/fit-file-viewer/:id",
      ],
      [
        "https://www.trainingload.ai/en/tools/my%20private%20file",
        "/en/tools/:id",
      ],
    ] as const;
    for (const [url, expectedPath] of docsCases) {
      const res = safeBrowserProperties({ $current_url: url }, "docs");
      expect(res.$pathname).toBe(expectedPath);
      expect(res.$current_url).toBe(`https://www.trainingload.ai${expectedPath}`);
    }

    expect(
      safeBrowserPersonProperties(
        {
          locale: "zh",
          email: "athlete@example.com",
          plan: "pro",
          $browser: "Safari",
          $browser_version: "18.2",
          $os: "iOS",
          $os_version: "18.2",
          $device_type: "Mobile",
          $referring_domain: "https://evil.example/path?q=secret",
          utm_campaign: "launch_q4",
          utm_source: "alice@example.com",
        },
        "set",
      ),
    ).toEqual({
      locale: "zh",
      $browser: "Safari",
      $browser_version: "18.2",
      $os: "iOS",
      $os_version: "18.2",
      $device_type: "Mobile",
      $referring_domain: "evil.example",
      utm_campaign: "launch_q4",
    });

    expect(
      safeBrowserPersonProperties(
        {
          $initial_referrer: "https://google.com/search?q=secret",
          $initial_current_url: "https://www.trainingload.ai/?token=secret",
          $initial_referring_domain: "google.com",
          $initial_utm_source: "google",
          $initial_gclid: "g_abc",
          $initial_device_type: "Desktop",
          email: "athlete@example.com",
        },
        "set_once",
      ),
    ).toEqual({
      $initial_referring_domain: "google.com",
      $initial_utm_source: "google",
      $initial_gclid: "g_abc",
      $initial_device_type: "Desktop",
    });
  });

  it("accepts UUIDs, Better Auth IDs, cuids, legacy PostHog IDs and rejects invalid identities", () => {
    expect(isAnalyticsIdentity("01941234-5678-7abc-8def-0123456789ab")).toBe(true);
    expect(isAnalyticsIdentity("AbCdEf0123456789AbCdEf0123456789")).toBe(true);
    expect(isAnalyticsIdentity("cm4abc1234567890123456789")).toBe(true);
    expect(isAnalyticsIdentity("193a5b6c7d8e9f-0abc12345678-26075a51-1fa400-193a5b6c7d8ea0")).toBe(true);
    expect(isAnalyticsIdentity("usr_opaque_42")).toBe(true);
    expect(isAnalyticsIdentity("user-42")).toBe(true);
    expect(isAnalyticsIdentity("athlete@example.com")).toBe(false);
    expect(isAnalyticsIdentity("bad/id")).toBe(false);
    expect(isAnalyticsIdentity("")).toBe(false);
    expect(isAnalyticsIdentity(123)).toBe(false);
  });

  it("preserves standard and *-js browser $lib values while dropping unsafe values", () => {
    expect(safeBrowserProperties({ $lib: "web" }, "client").$lib).toBe("web");
    expect(
      safeBrowserProperties({ $lib: "posthog-js" }, "client").$lib,
    ).toBe("posthog-js");
    expect(
      safeBrowserProperties({ $lib: "bad/lib" }, "client").$lib,
    ).toBeUndefined();
    expect(
      safeBrowserProperties({ $lib: "user@example.com" }, "client").$lib,
    ).toBeUndefined();
    expect(
      safeBrowserProperties({ $lib: "123-js" }, "client").$lib,
    ).toBeUndefined();
    expect(
      safeBrowserProperties({ $lib: "x-js" }, "client").$lib,
    ).toBeUndefined();
  });

  it("preserves all client and docs error boundary names while dropping unknown values", () => {
    const allowedClientBoundaries = [
      "main",
      "map",
      "activity-detail",
      "ai-coach",
      "calendar",
      "locale",
      "locale-global",
      "root-global",
    ] as const;

    for (const boundary of allowedClientBoundaries) {
      expect(
        safeBrowserProperties({ boundary }, "client").boundary,
      ).toBe(boundary);
    }

    expect(
      safeBrowserProperties({ boundary: "docs-home" }, "docs").boundary,
    ).toBe("docs-home");
    expect(
      safeBrowserProperties({ boundary: "unlisted-boundary" }, "client")
        .boundary,
    ).toBeUndefined();
  });

  it("keeps shared analytics privacy sources free of forbidden self-host deliverable markers", () => {
    const repoRoot = resolve(__dirname, "../../../..");
    const finalizeScript = readFileSync(
      resolve(repoRoot, "apps/client/scripts/finalize-selfhost-build.mjs"),
      "utf8",
    );
    const markerBlock = /const\s+forbiddenMarkers\s*=\s*(\[[\s\S]*?\]);/.exec(
      finalizeScript,
    );
    expect(markerBlock).not.toBeNull();
    const forbiddenMarkers = [...markerBlock![1].matchAll(/"([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(forbiddenMarkers.length).toBeGreaterThanOrEqual(10);
    expect(forbiddenMarkers).toContain("PostHog");
    expect(forbiddenMarkers).toContain("posthog");

    for (const relPath of [
      "packages/shared/analytics-privacy.ts",
      "packages/shared/product-analytics.ts",
    ]) {
      const source = readFileSync(resolve(repoRoot, relPath), "utf8");
      const found = forbiddenMarkers.filter((marker) =>
        source.includes(marker),
      );
      expect(found, `${relPath} must not contain forbidden self-host markers`).toEqual(
        [],
      );
    }
  });
});

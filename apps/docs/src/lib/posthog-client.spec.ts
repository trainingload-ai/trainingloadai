import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  capture: vi.fn(),
  captureException: vi.fn(),
  init: vi.fn(),
}));

vi.mock("posthog-js/dist/module.no-external.js", () => ({
  default: {
    capture: mocks.capture,
    captureException: mocks.captureException,
    init: mocks.init,
  },
}));
vi.mock("posthog-js/dist/exception-autocapture.js", () => ({}));

describe("PostHog client loader", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_docs_test");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "/ph");
    mocks.capture.mockReset();
    mocks.captureException.mockReset();
    mocks.init.mockReset();

    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        location: {
          hostname: "www.trainingload.ai",
          pathname: "/en/tools",
        },
      },
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    Reflect.deleteProperty(globalThis, "window");
  });

  it("loads the self-contained no-external bundle once with full collection and no replay", async () => {
    const { capturePostHogEvent, capturePostHogException } =
      await import("@/lib/posthog-client");

    capturePostHogEvent("$pageview", {
      app: "docs",
      page_path: "/en/tools",
    });
    capturePostHogEvent("tool_viewed", {
      app: "docs",
      page_path: "/en/tools",
    });
    capturePostHogException(
      new Error("Boom tl_mcp_SECRET_123 for runner@example.com"),
      {
        boundary: "docs-lang",
        digest: "dg-1",
        route: "/en/tools?token=secret",
      },
    );

    await vi.waitFor(() => {
      expect(mocks.capture).toHaveBeenCalledTimes(2);
      expect(mocks.captureException).toHaveBeenCalledTimes(1);
    });

    expect(mocks.init).toHaveBeenCalledOnce();
    expect(mocks.init).toHaveBeenCalledWith(
      "phc_docs_test",
      expect.objectContaining({
        advanced_disable_feature_flags: true,
        api_host: "/ph",
        ui_host: "https://us.posthog.com",
        autocapture: false,
        capture_pageleave: true,
        capture_pageview: false,
        cross_subdomain_cookie: true,
        opt_out_capturing_persistence_type: "cookie",
        enable_heatmaps: false,
        capture_dead_clicks: false,
        disable_session_recording: true,
        person_profiles: "identified_only",
        respect_dnt: false,
        capture_exceptions: {
          capture_unhandled_errors: true,
          capture_unhandled_rejections: true,
          capture_console_errors: false,
        },
      }),
    );

    const [reportedError, reportedProps] = mocks.captureException.mock
      .calls[0] as [Error, Record<string, unknown>];
    expect(reportedError.message).not.toContain("tl_mcp_SECRET_123");
    expect(reportedError.message).not.toContain("runner@example.com");
    expect(reportedProps).toEqual({
      app: "docs",
      boundary: "docs-lang",
      digest: "dg-1",
      page_path: "/en/tools",
      route: "/en/tools",
    });
  });

  it("preserves allowlisted channel dimensions while stripping secrets, hashes, and poisoned values", async () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "https://eu.i.posthog.com");
    const { capturePostHogEvent } = await import("@/lib/posthog-client");

    capturePostHogEvent("$pageview", {
      app: "docs",
      page_path: "/en/tools",
    });

    await vi.waitFor(() => expect(mocks.init).toHaveBeenCalledOnce());

    const config = mocks.init.mock.calls[0]?.[1];
    expect(config.api_host).toBe("https://eu.i.posthog.com");
    expect(config.ui_host).toBe("https://eu.posthog.com");

    const sanitized = config.before_send({
      event: "$exception",
      $set: {
        email: "user@example.com",
        note: "Bearer leak",
        $browser: "Chrome",
        $os: "Mac OS X",
      },
      $set_once: {
        $initial_referrer: "https://search.example/private?q=secret",
        $initial_referring_domain: "search.example",
        $initial_utm_campaign: "spring_2026",
        plan: "pro",
      },
      properties: {
        token: "phc_docs_test",
        distinct_id: "bb1f00e1-308d-42f0-a365-83b45bb0434c",
        access_token: "drop-me",
        $lib: "web",
        $browser: "Chrome",
        $os: "Mac OS X",
        $device_type: "Desktop",
        $current_url:
          "https://www.trainingload.ai/en/tools?utm_source=google&utm_campaign=launch&ref=blog&gclid=g1&token=secret&code=abc&email=a@b.com&callbackURL=https://evil.test#top",
        $initial_referrer:
          "https://search.example/result?utm_medium=organic&utm_term=user@example.com&q=private#x",
        $referrer: "$direct",
        $exception_list: [
          {
            type: "Error",
            value: "Rejected sk-proj-1234567890abcdef by athlete@example.com",
            stacktrace: {
              frames: [
                {
                  filename:
                    "https://www.trainingload.ai/_next/app.js?token=leak",
                },
              ],
            },
          },
        ],
      },
    });

    const serialized = JSON.stringify(sanitized);
    expect(serialized).not.toContain("token=secret");
    expect(serialized).not.toContain("code=abc");
    expect(serialized).not.toContain("a@b.com");
    expect(serialized).not.toContain("callbackURL");
    expect(serialized).not.toContain("user@example.com");
    expect(serialized).not.toContain("sk-proj-1234567890abcdef");
    expect(serialized).not.toContain("token=leak");
    expect(serialized).not.toContain("#top");
    expect(sanitized.properties.token).toBe("phc_docs_test");
    expect(sanitized.properties).toMatchObject({
      utm_source: "google",
      utm_campaign: "launch",
      ref: "blog",
      has_gclid: true,
    });
    expect(sanitized.properties.$host).toBe("www.trainingload.ai");
    expect(sanitized.properties.$pathname).toBe("/en/tools");
    expect(sanitized.properties.$current_url).toBe(
      "https://www.trainingload.ai/en/tools?utm_source=google&utm_campaign=launch&ref=blog&gclid=g1",
    );
    expect(sanitized.properties.$referrer).toBe("$direct");
    expect(sanitized.properties.$referring_domain).toBe("$direct");
    expect(sanitized.properties.$lib).toBe("web");
    expect(sanitized.properties.$browser).toBe("Chrome");
    expect(sanitized.properties.$os).toBe("Mac OS X");
    expect(sanitized.properties.$device_type).toBe("Desktop");
    expect(sanitized.properties.$initial_referrer).toBeUndefined();
    expect(sanitized.properties.access_token).toBeUndefined();
    expect(sanitized.$set).toEqual({
      $browser: "Chrome",
      $os: "Mac OS X",
    });
    expect(sanitized.$set_once).toEqual({
      $initial_referring_domain: "search.example",
      $initial_utm_campaign: "spring_2026",
    });
    expect(sanitized.properties.$exception_list[0].value).toContain(
      "Rejected sk-[REDACTED] by [REDACTED_EMAIL]",
    );
    expect(sanitized.properties.$exception_list[0].stacktrace).toBeUndefined();
  });

  it("does not load PostHog when the production token is absent", async () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "");
    const { capturePostHogEvent, capturePostHogException } =
      await import("@/lib/posthog-client");

    capturePostHogEvent("$pageview", { app: "docs", page_path: "/en/tools" });
    capturePostHogException(new Error("boom"));

    await Promise.resolve();
    expect(mocks.init).not.toHaveBeenCalled();
    expect(mocks.capture).not.toHaveBeenCalled();
    expect(mocks.captureException).not.toHaveBeenCalled();
  });

  it("does not load PostHog for self-host unless telemetry is explicit", async () => {
    vi.stubEnv("NEXT_PUBLIC_SELF_HOST_MODE", "core-local");
    vi.stubEnv("NEXT_PUBLIC_TELEMETRY_ENABLED", "false");
    const { capturePostHogEvent, capturePostHogException } =
      await import("@/lib/posthog-client");

    capturePostHogEvent("$pageview", { app: "docs", page_path: "/en/tools" });
    capturePostHogException(new Error("boom"));

    await Promise.resolve();
    expect(mocks.init).not.toHaveBeenCalled();
    expect(mocks.capture).not.toHaveBeenCalled();
    expect(mocks.captureException).not.toHaveBeenCalled();
  });

  it("keeps the localhost dev test intercept inert in production and rejects non-local/non-relative configs", async () => {
    const win = globalThis.window as unknown as {
      location: { hostname: string; pathname: string };
      __TL_LOCAL_POSTHOG_TEST__?: {
        enabled?: boolean;
        token?: string;
        apiHost?: string;
      };
    };
    win.location.hostname = "127.0.0.1";
    win.__TL_LOCAL_POSTHOG_TEST__ = {
      enabled: true,
      token: "phc_local_test",
      apiHost: "/ph",
    };

    // Must remain strictly disabled in production builds even on localhost.
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "");
    let mod = await import("@/lib/posthog-client");
    expect(mod.isPostHogEnabled()).toBe(false);

    // Must reject non-local hostnames in development.
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "development");
    win.location.hostname = "www.trainingload.ai";
    mod = await import("@/lib/posthog-client");
    expect(mod.isPostHogEnabled()).toBe(false);

    // Must reject external apiHost URLs in development.
    vi.resetModules();
    win.location.hostname = "127.0.0.1";
    win.__TL_LOCAL_POSTHOG_TEST__ = {
      enabled: true,
      token: "phc_local_test",
      apiHost: "https://us.i.posthog.com",
    };
    mod = await import("@/lib/posthog-client");
    expect(mod.isPostHogEnabled()).toBe(false);

    // Allows relative proxy /ph strictly on localhost in development.
    vi.resetModules();
    win.__TL_LOCAL_POSTHOG_TEST__ = {
      enabled: true,
      token: "phc_local_test",
      apiHost: "/ph",
    };
    mod = await import("@/lib/posthog-client");
    expect(mod.isPostHogEnabled()).toBe(true);
    mod.capturePostHogEvent("tool_viewed", {
      app: "docs",
      tool_id: "fit_file_viewer",
    });
    await vi.waitFor(() => expect(mocks.init).toHaveBeenCalledOnce());
    expect(mocks.init).toHaveBeenCalledWith(
      "phc_local_test",
      expect.objectContaining({
        api_host: "/ph",
        opt_out_useragent_filter: true,
      }),
    );
  });

  it("maps first-party relative proxy and EU/US hosts to matching ui_host", async () => {
    const { resolvePostHogClientHosts } = await import("@/lib/posthog-client");
    expect(resolvePostHogClientHosts("/ph/")).toEqual({
      apiHost: "/ph",
      uiHost: "https://us.posthog.com",
    });
    expect(resolvePostHogClientHosts("https://eu.i.posthog.com/")).toEqual({
      apiHost: "https://eu.i.posthog.com",
      uiHost: "https://eu.posthog.com",
    });
    expect(resolvePostHogClientHosts(undefined)).toEqual({
      apiHost: "https://us.i.posthog.com",
      uiHost: "https://us.posthog.com",
    });
  });

  it("redacts bare 3-segment JWTs, encoded emails/Bearer, drops untrusted frame URLs, and runs in linear time", async () => {
    const { capturePostHogEvent } = await import("@/lib/posthog-client");
    capturePostHogEvent("$pageview", { app: "docs", page_path: "/en/tools" });
    await vi.waitFor(() => expect(mocks.init).toHaveBeenCalledOnce());
    const config = mocks.init.mock.calls[0]?.[1];

    const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEyMyJ9.secret_sig_tail";
    const start = performance.now();
    const sanitized = config.before_send({
      event: "$exception",
      properties: {
        token: "phc_docs_test",
        message: `jwt=${jwt} mail=runner%40example.com auth=Bearer%20secret_tok`,
        longPlain: "a".repeat(50000),
        longEmailLike: `a@${"b.".repeat(20000)}`,
        $exception_list: [
          {
            type: "Error",
            value: `bad ${jwt}`,
            stacktrace: {
              frames: [
                {
                  filename: undefined,
                  abs_path: null,
                },
              ],
            },
          },
        ],
      },
    });
    expect(performance.now() - start).toBeLessThan(50);

    expect(sanitized.properties.message).toBeUndefined();
    expect(sanitized.properties.$exception_list).toEqual([
      { type: "Error", value: "bad [REDACTED_JWT]" },
    ]);
  });
});

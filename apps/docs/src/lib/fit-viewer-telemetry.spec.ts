import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  trackToolEvent: vi.fn(),
  trackMarketingEvent: vi.fn(),
}));

vi.mock("@/lib/tool-analytics", () => ({
  TOOL_ANALYTICS_SCHEMA_VERSION: "1.0",
  trackToolEvent: mocks.trackToolEvent,
}));

vi.mock("@/lib/analytics", () => ({
  trackMarketingEvent: mocks.trackMarketingEvent,
}));

import {
  bucketDurationMs,
  bucketFitFileSize,
  bucketMessageGroupCount,
  bucketPointCount,
  bucketPrivacyTrimMeters,
  bucketRecordCount,
  bucketReliefExaggeration,
  buildFitViewerAppUrl,
  classifyFitParseError,
  createEpisodeGuard,
  createIntentDeduper,
  FIT_VIEWER_TOOL_ID,
  safeFitFileProperties,
  safeFitViewerProperties,
  sanitizeFitFileExtension,
  sanitizeFitMessageGroup,
  sanitizeFitSport,
  toAnalyticsFitTab,
  trackFitViewerEvent,
  trackFitViewerFirstDownloadPrompt,
} from "@/lib/fit-viewer-telemetry";

afterEach(() => {
  vi.clearAllMocks();
});

describe("fit-viewer telemetry contract", () => {
  it("builds authoritative /calendar URLs with exact attribution parameters", () => {
    const dialogUrl = new URL(
      buildFitViewerAppUrl({
        lang: "zh",
        ctaSource: "first_download_dialog",
      }),
    );
    expect(dialogUrl.origin).toBe("https://app.trainingload.ai");
    expect(dialogUrl.pathname).toBe("/zh/calendar");
    expect(Object.fromEntries(dialogUrl.searchParams)).toEqual({
      from: "docs-tool",
      tool: "fit_file_viewer",
      cta: "post_conversion_prompt",
      utm_source: "docs_tool",
      utm_medium: "tool_cta",
      utm_campaign: "fit_file_viewer",
      utm_content: "first_download_dialog",
      ref: "fit_file_viewer",
    });

    const footerUrl = new URL(
      buildFitViewerAppUrl({
        lang: "en",
        ctaSource: "footer_promo",
      }),
    );
    expect(footerUrl.origin).toBe("https://app.trainingload.ai");
    expect(footerUrl.pathname).toBe("/en/calendar");
    expect(Object.fromEntries(footerUrl.searchParams)).toEqual({
      from: "docs-tool",
      tool: "fit_file_viewer",
      cta: "tool_footer",
      utm_source: "docs_tool",
      utm_medium: "tool_cta",
      utm_campaign: "fit_file_viewer",
      utm_content: "footer_promo",
      ref: "fit_file_viewer",
    });

    const fallbackLangUrl = new URL(
      buildFitViewerAppUrl({
        lang: "xx-invalid",
        ctaSource: "footer_promo",
      }),
    );
    expect(fallbackLangUrl.pathname).toBe("/en/calendar");
  });

  it("maps tabs, buckets, sports, message groups, and errors to bounded enums", () => {
    expect(toAnalyticsFitTab("overview")).toBe("overview");
    expect(toAnalyticsFitTab("map")).toBe("3d_route");
    expect(toAnalyticsFitTab("chart")).toBe("charts");
    expect(toAnalyticsFitTab("messages")).toBe("fit_messages");

    expect(sanitizeFitFileExtension("morning-run.FIT")).toBe("fit");
    expect(sanitizeFitFileExtension("route.gpx")).toBe("gpx");
    expect(sanitizeFitFileExtension("secret.alice_private_ext")).toBe("other");
    expect(sanitizeFitFileExtension("no-extension")).toBe("none");

    expect(bucketFitFileSize(1024)).toBe("0_100kb");
    expect(bucketFitFileSize(250 * 1024)).toBe("100kb_1mb");
    expect(bucketFitFileSize(2 * 1024 * 1024)).toBe("1mb_5mb");
    expect(bucketFitFileSize(10 * 1024 * 1024)).toBe("5mb_25mb");
    expect(bucketFitFileSize(30 * 1024 * 1024)).toBe("over_25mb");

    expect(bucketDurationMs(42)).toBe("lt_100ms");
    expect(bucketDurationMs(200)).toBe("100_500ms");
    expect(bucketDurationMs(900)).toBe("500_2000ms");
    expect(bucketDurationMs(3000)).toBe("2000_5000ms");
    expect(bucketDurationMs(9000)).toBe("gte_5000ms");

    expect(bucketPointCount(0)).toBe("0");
    expect(bucketPointCount(320)).toBe("1_500");
    expect(bucketPointCount(1200)).toBe("501_1500");
    expect(bucketPointCount(3200)).toBe("1501_5000");
    expect(bucketPointCount(9000)).toBe("over_5000");

    expect(bucketRecordCount(0)).toBe("0");
    expect(bucketRecordCount(400)).toBe("1_500");
    expect(bucketRecordCount(1500)).toBe("501_2000");
    expect(bucketRecordCount(2501)).toBe("2001_10000");
    expect(bucketRecordCount(15000)).toBe("over_10000");

    expect(bucketMessageGroupCount(0)).toBe("0");
    expect(bucketMessageGroupCount(4)).toBe("1_5");
    expect(bucketMessageGroupCount(12)).toBe("6_15");
    expect(bucketMessageGroupCount(20)).toBe("over_15");

    expect(bucketReliefExaggeration(1)).toBe("1x");
    expect(bucketReliefExaggeration(1.8)).toBe("1_2x");
    expect(bucketReliefExaggeration(2.7)).toBe("2_3x");
    expect(bucketReliefExaggeration(4.2)).toBe("3_4.5x");
    expect(bucketReliefExaggeration(5.5)).toBe("over_4.5x");

    expect(bucketPrivacyTrimMeters(0)).toBe("0m");
    expect(bucketPrivacyTrimMeters(50)).toBe("1_100m");
    expect(bucketPrivacyTrimMeters(200)).toBe("101_200m");
    expect(bucketPrivacyTrimMeters(400)).toBe("201_500m");

    expect(sanitizeFitSport("running", "trail")).toBe("trail_running");
    expect(sanitizeFitSport("cycling", "road")).toBe("cycling");
    expect(sanitizeFitSport("custom_secret_sport", null)).toBe("other");
    expect(sanitizeFitSport(null, null)).toBe("unknown");

    expect(sanitizeFitMessageGroup("recordMesgs", true)).toBe("recordMesgs");
    expect(sanitizeFitMessageGroup("unknownCustomProfile", true)).toBe(
      "other_standard",
    );
    expect(sanitizeFitMessageGroup("12345", false)).toBe("unprofiled");

    expect(classifyFitParseError(new Error("INVALID_FIT"), "parsing")).toEqual({
      error_code: "invalid_file",
      error_category: "invalid_fit",
    });
    expect(classifyFitParseError(new Error("NO_MESSAGES"), "parsing")).toEqual({
      error_code: "invalid_file",
      error_category: "no_messages",
    });
    expect(
      classifyFitParseError(new Error("WORKER_TERMINATED"), "parsing"),
    ).toEqual({
      error_code: "worker_unavailable",
      error_category: "worker",
    });
    // Node environment lacks Worker, so parsing errors fall back to worker_unavailable.
    expect(
      classifyFitParseError(new Error("unknown failure"), "parsing"),
    ).toEqual({
      error_code: "worker_unavailable",
      error_category: "worker",
    });

    vi.stubGlobal("Worker", class {});
    try {
      expect(
        classifyFitParseError(
          new Error("secret stack for alice@example.com /Users/alice/run.fit"),
          "parsing",
        ),
      ).toEqual({
        error_code: "parse_failed",
        error_category: "decode",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("drops personal filenames, emails, coordinates, device serials, metrics, queries, poster text, and raw errors", () => {
    const fileProps = safeFitFileProperties({
      name: "alice-smith-home-45.9237-6.8694-alice@example.com.fit",
      size: 262144,
    });
    expect(fileProps).toEqual({
      file_extension: "fit",
      file_size_mb: 0.25,
      file_size_bucket: "100kb_1mb",
    });

    const sanitized = safeFitViewerProperties({
      action: "inspect_file",
      entry_source: "inspect_file",
      lang: "zh",
      duration_ms: 123.7,
      file_size_mb: 0.254,
      metric_count: 2,
      has_gps: true,
      has_matches: false,
      // Privacy traps that MUST be stripped:
      fileName: "alice-smith-home-45.9237.fit",
      file_path: "/Users/alice/Downloads/secret.fit",
      email: "alice@example.com",
      lat: 45.9237,
      lon: 6.8694,
      serialNumber: "SN-987654321",
      heartRateBpm: 178,
      powerW: 312,
      pace: "4:02 /km",
      distanceMeters: 42195,
      altitudeM: 2537,
      search_query: "secret_query_alice_123",
      poster_title: "Alice Morning Loop",
      poster_subtitle: "Home to Office",
      authorization: "Bearer sk-proj-secret-token",
      error_message: "Crash at /Users/alice/run.fit lat=45.9237",
      error_stack: "Error: boom\n    at secret.ts:1:1",
      message_group: "secret_custom_group_alice",
      sport: "alice_secret_sport",
      reason_code: "arbitrary free text",
    });

    expect(sanitized).toEqual({
      action: "inspect_file",
      entry_source: "inspect_file",
      lang: "zh",
      duration_ms: 124,
      file_size_mb: 0.25,
      metric_count: 2,
      has_gps: true,
      has_matches: false,
    });

    trackFitViewerEvent("tool_completed", {
      action: "inspect_file",
      fileName: "alice-smith-home-45.9237.fit",
      email: "alice@example.com",
      lat: 45.9237,
      heartRateBpm: 178,
      search_query: "secret_query_alice_123",
      error_stack: "stack trace secret",
      ...fileProps,
    });

    expect(mocks.trackToolEvent).toHaveBeenCalledOnce();
    const emitted = JSON.stringify(mocks.trackToolEvent.mock.calls[0]);
    for (const leak of [
      "alice-smith",
      "alice@example.com",
      "45.9237",
      "178",
      "secret_query_alice_123",
      "stack trace secret",
    ]) {
      expect(emitted).not.toContain(leak);
    }
    expect(mocks.trackToolEvent).toHaveBeenCalledWith(
      "tool_completed",
      FIT_VIEWER_TOOL_ID,
      {
        action: "inspect_file",
        file_extension: "fit",
        file_size_mb: 0.25,
        file_size_bucket: "100kb_1mb",
      },
    );

    trackFitViewerFirstDownloadPrompt("fit_viewer_first_download_prompt_shown", {
      lang: "zh",
      cta_placement: "post_conversion_prompt",
      cta_source: "first_download_dialog",
      export_format: "json",
      entry_source: "inspect_file",
      fileName: "alice-private.fit",
    });
    expect(mocks.trackMarketingEvent).toHaveBeenCalledWith(
      "fit_viewer_first_download_prompt_shown",
      {
        event_schema_version: "1.0",
        tool_id: "fit_file_viewer",
        lang: "zh",
        cta_placement: "post_conversion_prompt",
        cta_source: "first_download_dialog",
        export_format: "json",
        entry_source: "inspect_file",
      },
    );
  });

  it("deduplicates repeated renders and scrub episodes cleanly", () => {
    const deduper = createIntentDeduper();
    expect(deduper.claim("viz:1:route_3d")).toBe(true);
    expect(deduper.claim("viz:1:route_3d")).toBe(false);
    expect(deduper.claim("viz:2:route_3d")).toBe(true);
    deduper.reset("viz:1:route_3d");
    expect(deduper.claim("viz:1:route_3d")).toBe(true);

    const episode = createEpisodeGuard<"mouse" | "touch" | "keyboard">();
    expect(episode.enter("mouse")).toBe(true);
    expect(episode.enter("mouse")).toBe(false);
    expect(episode.enter("keyboard")).toBe(true);
    expect(episode.enter("keyboard")).toBe(false);
    episode.clear("mouse");
    expect(episode.enter("mouse")).toBe(true);
    expect(episode.enter("keyboard")).toBe(false);
    episode.clear();
    expect(episode.enter("keyboard")).toBe(true);
  });

  it("stays completely silent and never throws if underlying analytics throws", () => {
    mocks.trackToolEvent.mockImplementationOnce(() => {
      throw new Error("PostHog SDK boom");
    });
    mocks.trackMarketingEvent.mockImplementationOnce(() => {
      throw new Error("Marketing sink boom");
    });

    expect(() =>
      trackFitViewerEvent("tool_started", { action: "inspect_file" }),
    ).not.toThrow();
    expect(() =>
      trackFitViewerFirstDownloadPrompt(
        "fit_viewer_first_download_prompt_dismissed",
        { reason: "escape" },
      ),
    ).not.toThrow();
  });
});

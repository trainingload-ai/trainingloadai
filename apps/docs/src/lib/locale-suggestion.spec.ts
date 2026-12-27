import { describe, expect, it } from "vitest";
import { i18n } from "@/lib/i18n";

import {
  buildLocaleSuggestionHref,
  getSuggestedLocale,
} from "@/lib/locale-suggestion";

describe("browser language suggestions", () => {
  it.each([
    ["zh-CN", "zh"],
    ["zh-SG", "zh"],
    ["zh-Hans", "zh"],
    ["zh", "zh"],
    ["zh-TW", "zh-hant"],
    ["zh-HK", "zh-hant"],
    ["zh-MO", "zh-hant"],
    ["zh-Hant", "zh-hant"],
    ["zh-Hans-TW", "zh"],
    ["ZH_hant_HK", "zh-hant"],
    ["ja-JP", "ja"],
    ["ko-KR", "ko"],
    ["de-DE", "de"],
    ["fr-CA", "fr"],
    ["es-MX", "es"],
    ["pt-PT", "pt-BR"],
    ["it-IT", "it"],
  ])("matches %s to %s", (language, expected) => {
    expect(getSuggestedLocale([language], "en")).toBe(expected);
  });

  it("respects the first supported browser preference", () => {
    expect(getSuggestedLocale(["ar", "ja-JP", "zh-CN"], "en")).toBe("ja");
    expect(getSuggestedLocale(["en-US", "zh-CN"], "en")).toBeNull();
    expect(getSuggestedLocale(["zh-TW", "en"], "zh-hant")).toBeNull();
    expect(getSuggestedLocale(["en-GB"], "zh")).toBe("en");
  });

  it("ignores unsupported and malformed preferences", () => {
    expect(getSuggestedLocale([], "en")).toBeNull();
    expect(getSuggestedLocale(["", "not a locale", "ar"], "en")).toBeNull();
    expect(getSuggestedLocale(["invalid!", "zh-CN"], "en")).toBe("zh");
  });

  it("keeps the current page, query and anchor when switching languages", () => {
    expect(
      buildLocaleSuggestionHref(
        "/docs/workflow",
        "zh",
        "?utm_source=directory",
        "#training-loop",
      ),
    ).toBe("/zh/docs/workflow?utm_source=directory#training-loop");
    expect(buildLocaleSuggestionHref("/zh-hant/docs/metrics", "en")).toBe(
      "/docs/metrics",
    );
    expect(buildLocaleSuggestionHref("/", "ja")).toBe("/ja");
  });

  it.each([
    "/running-times/1-mile",
    "/running-times/3k",
    "/running-times/3-mile",
    "/cooper-test-calculator",
    "/swimming-calorie-calculator",
    "/stationary-bike-calorie-calculator",
    "/pace-band-generator",
    "/grade-adjusted-pace-calculator",
  ])("does not suggest a missing translation of %s", (path) => {
    for (const locale of i18n.languages) {
      if (locale === "en") continue;
      expect(
        buildLocaleSuggestionHref(path, locale, "?q=1", "#faq"),
      ).toBeNull();
    }
    expect(buildLocaleSuggestionHref(`/en${path}/`, "zh")).toBeNull();
  });

  it.each([
    "/combine-fit-files",
    "/running-pace-calculator",
    "/docs/metrics",
  ])("keeps available translations of %s regardless of indexing", (path) => {
    expect(buildLocaleSuggestionHref(path, "zh", "?q=1", "#faq")).toBe(
      `/zh${path}?q=1#faq`,
    );
  });

  it("only suggests JA or EN on bilingual EN+JA routes", () => {
    for (const path of [
      "/pace-charts/marathon/4-00",
      "/running-times/5k",
      "/running-times/10k",
      "/running-times/half-marathon",
      "/running-times/marathon",
      "/fit-to-csv",
      "/steps-to-miles-calculator",
      "/walking-calorie-calculator",
      "/running-calorie-calculator",
      "/features/mcp/garmin",
    ]) {
      expect(buildLocaleSuggestionHref(path, "ja")).toBe(`/ja${path}`);
      expect(buildLocaleSuggestionHref(path, "zh")).toBeNull();
    }
    expect(buildLocaleSuggestionHref("/pace-charts/5k", "ja")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";

import { LOCALE_NATIVE_LABELS } from "@shared/locale-display-names";
import { i18n } from "@/lib/i18n";
import {
  buildLocalePathname,
  canSwitchLocale,
  LOCALE_OPTIONS,
  usesBlogIndexForLocaleSwitch,
} from "@/lib/locale-options";

describe("docs locale option labels", () => {
  it("renders native endonyms shared with the product client", () => {
    expect(LOCALE_OPTIONS.map((option) => option.key)).toEqual([
      ...i18n.languages,
    ]);
    expect(
      Object.fromEntries(
        LOCALE_OPTIONS.map((option) => [option.key, option.label]),
      ),
    ).toEqual(LOCALE_NATIVE_LABELS);
    expect(LOCALE_OPTIONS.map((option) => option.label)).toEqual([
      "English",
      "Deutsch",
      "Français",
      "Español",
      "Português (Brasil)",
      "Italiano",
      "한국어",
      "日本語",
      "简体中文",
      "繁體中文",
    ]);
  });
});

it.each([
  "/blog/hrv-numbers-by-age",
  "/blog/zone-2-training-guide",
  "/blog/running-electrolytes",
  "/blog/running-form-drills",
])("offers the localized blog for %s", (guide) => {
  expect(canSwitchLocale(guide)).toBe(true);
  expect(usesBlogIndexForLocaleSwitch(guide)).toBe(true);
  for (const { key } of LOCALE_OPTIONS) {
    if (key !== "en") {
      expect(buildLocalePathname(`/en${guide}/?from=blog#top`, key)).toBe(
        `/${key}/blog`,
      );
    }
  }
  expect(buildLocalePathname(guide, "en")).toBe(guide);
});

it.each([
  "/pace-charts",
  "/pace-charts/5k",
  "/pace-charts/10k",
  "/pace-charts/half-marathon",
  "/pace-charts/marathon/2-55",
  "/pace-charts/marathon/3-45",
  "/running-times/1-mile",
  "/running-times/3k",
  "/running-times/3-mile",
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
])("keeps the language switch disabled for %s", (path) => {
  expect(canSwitchLocale(path)).toBe(false);
  expect(buildLocalePathname(`/en${path}/?source=blog`, "ja")).toBeNull();
});

it.each([
  "/blog/what-is-training-load",
  "/combine-fit-files",
  "/docs/metrics/pace/grade-adjusted-pace",
])("keeps available translations reachable for %s", (path) => {
  expect(canSwitchLocale(path)).toBe(true);
  expect(usesBlogIndexForLocaleSwitch(path)).toBe(false);
  expect(buildLocalePathname(path, "zh")).toBe(`/zh${path}`);
});

it.each([
  "/pace-charts/marathon",
  "/pace-charts/marathon/3-00",
  "/pace-charts/marathon/3-30",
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
])("restricts locale switching to EN and JA on %s", (path) => {
  expect(canSwitchLocale(path)).toBe(true);
  expect(buildLocalePathname(path, "en")).toBe(path);
  expect(buildLocalePathname(path, "ja")).toBe(`/ja${path}`);
  expect(buildLocalePathname(`/ja${path}`, "en")).toBe(path);
  for (const blocked of [
    "zh",
    "zh-hant",
    "de",
    "fr",
    "es",
    "it",
    "ko",
    "pt-BR",
  ] as const) {
    expect(buildLocalePathname(path, blocked)).toBeNull();
    expect(buildLocalePathname(`/ja${path}`, blocked)).toBeNull();
  }
});

it("restricts locale switching to EN and ZH on /features/mcp/deepseek", () => {
  const path = "/features/mcp/deepseek";
  expect(canSwitchLocale(path)).toBe(true);
  expect(buildLocalePathname(path, "en")).toBe(path);
  expect(buildLocalePathname(path, "zh")).toBe(`/zh${path}`);
  expect(buildLocalePathname(`/zh${path}`, "en")).toBe(path);
  for (const blocked of [
    "ja",
    "zh-hant",
    "de",
    "fr",
    "es",
    "it",
    "ko",
    "pt-BR",
  ] as const) {
    expect(buildLocalePathname(path, blocked)).toBeNull();
    expect(buildLocalePathname(`/zh${path}`, blocked)).toBeNull();
  }
});

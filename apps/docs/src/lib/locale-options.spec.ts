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
  "/running-times/1-mile",
  "/running-times/3k",
  "/running-times/3-mile",
  "/running-times/5k",
  "/running-times/10k",
  "/running-times/half-marathon",
  "/running-times/marathon",
  "/cooper-test-calculator",
  "/swimming-calorie-calculator",
  "/stationary-bike-calorie-calculator",
  "/rowing-calorie-calculator",
  "/track-split-calculator",
  "/pace-band-generator",
  "/grade-adjusted-pace-calculator",
])("keeps the language switch disabled for %s", (path) => {
  expect(canSwitchLocale(path)).toBe(false);
  expect(buildLocalePathname(`/en${path}/?source=blog`, "ja")).toBeNull();
});

it.each([
  "/blog/what-is-training-load",
  "/pace-charts/5k",
  "/fit-to-csv",
  "/docs/metrics/pace/grade-adjusted-pace",
])("keeps available translations reachable for %s", (path) => {
  expect(canSwitchLocale(path)).toBe(true);
  expect(usesBlogIndexForLocaleSwitch(path)).toBe(false);
  expect(buildLocalePathname(path, "zh")).toBe(`/zh${path}`);
});

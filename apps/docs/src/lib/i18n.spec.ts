import { describe, expect, it } from "vitest";
import { i18n, isSupportedLocale } from "./i18n";

describe("isSupportedLocale", () => {
  it("accepts all 10 configured locales", () => {
    expect(i18n.languages).toHaveLength(10);
    for (const locale of [
      "en",
      "de",
      "fr",
      "es",
      "pt-BR",
      "it",
      "ko",
      "ja",
      "zh",
      "zh-hant",
    ]) {
      expect(isSupportedLocale(locale)).toBe(true);
    }
  });

  it("rejects reserved namespaces, wrong casing, empty strings, and unknown locales", () => {
    for (const invalid of [
      "api",
      "monitoring",
      "EN",
      "Zh",
      "pt-br",
      "",
      "invalid-locale",
    ]) {
      expect(isSupportedLocale(invalid)).toBe(false);
    }
  });
});

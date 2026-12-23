import { describe, expect, it } from "vitest";
import { i18n, isSupportedLocale, resolveDocsLocale } from "./i18n";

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

describe("resolveDocsLocale", () => {
  it("returns every supported locale unchanged", () => {
    for (const locale of i18n.languages) {
      expect(resolveDocsLocale(locale)).toBe(locale);
    }
  });

  it("falls back to the default locale for unsupported strings and non-string values", () => {
    for (const invalid of [
      "plan",
      "pricing",
      "docs",
      "converter",
      "",
      "EN",
      undefined,
      null,
      404,
      ["zh"],
      { lang: "zh" },
    ]) {
      expect(resolveDocsLocale(invalid)).toBe(i18n.defaultLanguage);
    }
  });
});

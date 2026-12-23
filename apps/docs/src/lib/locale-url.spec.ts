import { describe, expect, it } from "vitest";
import {
  BILINGUAL_EN_JA_PATHS,
  BILINGUAL_EN_ZH_PATHS,
  ENGLISH_ONLY_INDEXED_PATHS,
  absoluteAlternatesForLocales,
  absoluteAlternatesForPath,
  absoluteLocalizedUrl,
  alternatesLanguagesForPath,
  isLocaleAllowedForPath,
  robotsForPublicPath,
  seoHreflangCodeForLocale,
  seoIndexedLanguagesForPath,
  withLocalePath,
} from "@/lib/locale-url";

const PRIMARY_INDEXED_LOCALES = ["en", "zh", "ja", "zh-hant"] as const;
const SECONDARY_NOINDEX_LOCALES = [
  "ko",
  "de",
  "fr",
  "es",
  "it",
  "pt-BR",
] as const;

describe("locale URL SEO helpers", () => {
  it("uses canonical, non-redirecting locale root paths", () => {
    expect(withLocalePath("en", "/")).toBe("/");
    expect(withLocalePath("zh", "/")).toBe("/zh");
    expect(withLocalePath("zh-hant", "/")).toBe("/zh-hant");
    expect(withLocalePath("zh", "/training-load/")).toBe(
      "/zh/training-load",
    );
  });

  it("maps Chinese route locales to explicit script hreflang codes", () => {
    expect(seoHreflangCodeForLocale("zh")).toBe("zh-Hans");
    expect(seoHreflangCodeForLocale("zh-hant")).toBe("zh-Hant");
    expect(seoHreflangCodeForLocale("en")).toBe("en");
  });

  it.each([
    "/",
    "/tools",
    "/converter",
    "/tcx-to-fit",
    "/gpx-to-fit",
    "/fit-to-tcx",
    "/fit-to-gpx",
    "/fit-course-converter",
    "/fit-file-viewer",
    "/lactate-curve-calculator",
    "/docs",
    "/docs/metrics",
    "/blog",
    "/pricing",
  ])(
    "limits indexing and hreflang alternates to the four primary locales on %s",
    (path) => {
      expect(seoIndexedLanguagesForPath(path)).toEqual([
        ...PRIMARY_INDEXED_LOCALES,
      ]);

      const alternates = alternatesLanguagesForPath(path);
      expect(Object.keys(alternates)).toEqual([
        "en",
        "zh-Hans",
        "ja",
        "zh-Hant",
        "x-default",
      ]);
      for (const secondary of SECONDARY_NOINDEX_LOCALES) {
        expect(alternates).not.toHaveProperty(secondary);
      }

      expect(absoluteAlternatesForPath("https://example.com/", path)).toEqual(
        Object.fromEntries(
          Object.entries(alternates).map(([lang, url]) => [
            lang,
            `https://example.com${url}`,
          ]),
        ),
      );

      for (const primary of PRIMARY_INDEXED_LOCALES) {
        expect(robotsForPublicPath(primary, path)).toMatchObject({
          index: true,
          follow: true,
          googleBot: { index: true, follow: true },
        });
      }

      for (const secondary of SECONDARY_NOINDEX_LOCALES) {
        expect(robotsForPublicPath(secondary, path)).toMatchObject({
          index: false,
          follow: true,
          googleBot: { index: false, follow: true },
        });
      }
    },
  );

  it.each(ENGLISH_ONLY_INDEXED_PATHS)(
    "keeps English-only indexing on %s",
    (path) => {
      expect(seoIndexedLanguagesForPath(path)).toEqual(["en"]);
      expect(Object.keys(alternatesLanguagesForPath(path))).toEqual([
        "en",
        "x-default",
      ]);
      expect(robotsForPublicPath("en", path)).toMatchObject({
        index: true,
        follow: true,
        googleBot: { index: true, follow: true },
      });
      for (const locale of ["zh", "ja", "zh-hant", ...SECONDARY_NOINDEX_LOCALES]) {
        expect(robotsForPublicPath(locale, path)).toMatchObject({
          index: false,
          follow: true,
          googleBot: { index: false, follow: true },
        });
      }
    },
  );

  it("registers /docs/guide/garmin-connect-alternative-for-training-load as English-only", () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(
      "/docs/guide/garmin-connect-alternative-for-training-load",
    );
  });

  it("registers /docs/guide/strava-alternative-for-training-load as English-only", () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(
      "/docs/guide/strava-alternative-for-training-load",
    );
  });

  it("registers /docs/guide/chatgpt-and-claude-alternative-for-training-load as English-only", () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(
      "/docs/guide/chatgpt-and-claude-alternative-for-training-load",
    );
  });

  it.each(BILINGUAL_EN_JA_PATHS)(
    "enforces strict EN + JA bilingual whitelist on %s",
    (path) => {
      expect(seoIndexedLanguagesForPath(path)).toEqual(["en", "ja"]);
      expect(Object.keys(alternatesLanguagesForPath(path))).toEqual([
        "en",
        "ja",
        "x-default",
      ]);
      expect(
        absoluteAlternatesForPath("https://www.trainingload.ai", path),
      ).toEqual({
        en: `https://www.trainingload.ai${path}`,
        ja: `https://www.trainingload.ai/ja${path}`,
        "x-default": `https://www.trainingload.ai${path}`,
      });
      expect(isLocaleAllowedForPath("en", path)).toBe(true);
      expect(isLocaleAllowedForPath("ja", path)).toBe(true);
      expect(robotsForPublicPath("en", path)).toMatchObject({ index: true });
      expect(robotsForPublicPath("ja", path)).toMatchObject({ index: true });
      for (const blocked of [
        "zh",
        "zh-hant",
        ...SECONDARY_NOINDEX_LOCALES,
      ]) {
        expect(isLocaleAllowedForPath(blocked, path)).toBe(false);
        expect(robotsForPublicPath(blocked, path)).toMatchObject({
          index: false,
        });
      }
    },
  );

  it.each(BILINGUAL_EN_ZH_PATHS)(
    "enforces strict EN + ZH bilingual whitelist on %s",
    (path) => {
      expect(seoIndexedLanguagesForPath(path)).toEqual(["en", "zh"]);
      expect(Object.keys(alternatesLanguagesForPath(path))).toEqual([
        "en",
        "zh-Hans",
        "x-default",
      ]);
      expect(
        absoluteAlternatesForPath("https://www.trainingload.ai", path),
      ).toEqual({
        en: `https://www.trainingload.ai${path}`,
        "zh-Hans": `https://www.trainingload.ai/zh${path}`,
        "x-default": `https://www.trainingload.ai${path}`,
      });
      expect(isLocaleAllowedForPath("en", path)).toBe(true);
      expect(isLocaleAllowedForPath("zh", path)).toBe(true);
      expect(robotsForPublicPath("en", path)).toMatchObject({ index: true });
      expect(robotsForPublicPath("zh", path)).toMatchObject({ index: true });
      for (const blocked of [
        "ja",
        "zh-hant",
        ...SECONDARY_NOINDEX_LOCALES,
      ]) {
        expect(isLocaleAllowedForPath(blocked, path)).toBe(false);
        expect(robotsForPublicPath(blocked, path)).toMatchObject({
          index: false,
        });
      }
    },
  );

  it("keeps /pace-charts/marathon/3-25 strictly English-only (rejects ja)", () => {
    expect(BILINGUAL_EN_JA_PATHS).not.toContain("/pace-charts/marathon/3-25");
    expect(isLocaleAllowedForPath("en", "/pace-charts/marathon/3-25")).toBe(
      true,
    );
    expect(isLocaleAllowedForPath("ja", "/pace-charts/marathon/3-25")).toBe(
      false,
    );
    expect(seoIndexedLanguagesForPath("/pace-charts/marathon/3-25")).toEqual([
      "en",
    ]);
  });

  it("supports content-specific locale sets and x-default locales", () => {
    expect(
      absoluteAlternatesForLocales(
        "https://example.com/",
        "/guide/",
        ["en", "zh-hant"],
        "zh-hant",
      ),
    ).toEqual({
      en: "https://example.com/guide",
      "zh-Hant": "https://example.com/zh-hant/guide",
      "x-default": "https://example.com/zh-hant/guide",
    });
    expect(absoluteLocalizedUrl("https://example.com/", "zh", "/")).toBe(
      "https://example.com/zh",
    );
  });
});

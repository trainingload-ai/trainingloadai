import en from "@trainingloadai/messages/docs/en.json";
import { describe, expect, it, vi } from "vitest";

const { pages, source } = vi.hoisted(() => {
  const articleSlug = ["what-are-ctl-atl-tsb"];
  const englishOnlySlug = ["running-electrolytes"];
  const nativePages = [
    {
      path: "en/hrv-numbers-by-age",
      slugs: ["hrv-numbers-by-age"],
      data: { title: "hrvNumbersByAge" },
    },
    {
      path: "en/what-are-ctl-atl-tsb",
      slugs: articleSlug,
      data: { title: "What Are CTL, ATL, and TSB?" },
    },
    {
      path: "zh/what-are-ctl-atl-tsb",
      slugs: articleSlug,
      data: { title: "什么是 CTL、ATL、TSB？" },
    },
    {
      path: "en/zone-2-training-guide",
      slugs: ["zone-2-training-guide"],
      data: { title: "zone2TrainingGuide.post.title" },
    },
    {
      path: "en/running-electrolytes",
      slugs: englishOnlySlug,
      data: {
        title: "Running Electrolytes: How Much Sodium You Need & When to Take Them",
      },
    },
    {
      path: "en/whoop-vs-garmin",
      slugs: ["whoop-vs-garmin"],
      data: {
        title: "WHOOP vs Garmin for Runners & Cyclists: An Honest 2026 Comparison",
      },
    },
    {
      path: "en/best-fitness-mcp-servers",
      slugs: ["best-fitness-mcp-servers"],
      data: {
        title: "Best Fitness & Garmin MCP Servers in 2026: Architecture, Privacy & Pricing Compared",
      },
    },
    {
      path: "en/coros-vs-garmin",
      slugs: ["coros-vs-garmin"],
      data: {
        title: "COROS vs Garmin in 2026: Battery, GPS, Training Load & Ecosystem Compared",
      },
    },
    {
      path: "en/garmin-connect-plus-alternatives",
      slugs: ["garmin-connect-plus-alternatives"],
      data: {
        title: "Is Garmin Connect+ Worth It in 2026? Honest Review & Best Free Alternatives",
      },
    },
  ];

  return {
    pages: nativePages,
    source: {
      getPage(slug: string[], lang: string) {
        const slugKey = slug.join("/");
        return (
          nativePages.find((page) => page.path === `${lang}/${slugKey}`) ??
          nativePages.find((page) => page.path === `en/${slugKey}`)
        );
      },
      getPages() {
        return nativePages;
      },
      generateParams() {
        return nativePages.map((page) => ({
          lang: page.path.split("/")[0]!,
          slug: page.slugs,
        }));
      },
    },
  };
});

vi.mock("@/.source", () => ({ blog: {} }));
vi.mock("fumadocs-core/source", () => ({
  loader: () => source,
}));
import {
  blogAlternatesForSlug,
  blogIndexAlternates,
  generateBlogParamsWithFallback,
  getBlogPagesWithFallback,
  getBlogPageWithFallback,
  getNativeBlogLanguages,
} from "@/lib/blog-source";

const ARTICLE_SLUG = ["what-are-ctl-atl-tsb"];
const ENGLISH_ONLY_SLUG = ["running-electrolytes"];

describe("blog localization and SEO", () => {
  it("resolves Zone 2 metadata for the article and English blog index only", () => {
    const slug = ["zone-2-training-guide"];
    const article = getBlogPageWithFallback(slug, "en")?.page;
    const listed = getBlogPagesWithFallback("en").find(
      (page) => page.slugs[0] === slug[0],
    );
    expect(article?.data.title).toMatch(/^Zone 2 Training Guide/);
    expect(listed?.data.title).toBe(article?.data.title);
    expect(getBlogPageWithFallback(slug, "ja")).toBeUndefined();
    expect(
      getBlogPagesWithFallback("zh").some((page) => page.slugs[0] === slug[0]),
    ).toBe(false);
    expect(
      generateBlogParamsWithFallback().filter(
        (item) => item.slug[0] === slug[0],
      ),
    ).toEqual([{ lang: "en", slug }]);
    const url = "https://www.trainingload.ai/blog/zone-2-training-guide";
    expect(blogAlternatesForSlug("https://www.trainingload.ai", slug)).toEqual({
      en: url,
      "x-default": url,
    });
  });

  it("serves native English and Chinese articles", () => {
    const english = getBlogPageWithFallback(ARTICLE_SLUG, "en");
    const chinese = getBlogPageWithFallback(ARTICLE_SLUG, "zh");

    expect(english?.contentLanguage).toBe("en");
    expect(english?.isFallback).toBe(false);
    expect(chinese?.contentLanguage).toBe("zh");
    expect(chinese?.isFallback).toBe(false);
  });

  it("falls back to English for locales without a native translation", () => {
    const fallback = getBlogPageWithFallback(ARTICLE_SLUG, "de");

    expect(fallback?.contentLanguage).toBe("en");
    expect(fallback?.isFallback).toBe(true);
    expect(fallback?.page.data.title).toContain("CTL");
    expect(pages).toHaveLength(9);
  });

  it("resolves the HRV listing and article from one English message namespace", () => {
    const slug = ["hrv-numbers-by-age"];
    const path = "en/hrv-numbers-by-age";
    const url = "https://www.trainingload.ai/blog/hrv-numbers-by-age";
    const copy = en.hrvNumbersByAge;
    expect(
      getBlogPagesWithFallback("en").find((item) => item.path === path)?.data
        .title,
    ).toBe(copy.title);
    expect(getBlogPageWithFallback(slug, "en")?.page.data).toMatchObject({
      title: copy.title,
      seoTitle: copy.metadata.title,
      description: copy.metadata.description,
    });
    expect(
      getBlogPagesWithFallback("de").some((item) => item.path === path),
    ).toBe(false);
    expect(getBlogPageWithFallback(slug, "de")).toBeUndefined();
    expect(
      generateBlogParamsWithFallback().filter((p) => p.slug[0] === slug[0]),
    ).toEqual([{ lang: "en", slug }]);
    expect(blogAlternatesForSlug("https://www.trainingload.ai", slug)).toEqual({
      en: url,
      "x-default": url,
    });
  });

  it("keeps fallback locales out of hreflang and sitemap locale sets", () => {
    expect(getNativeBlogLanguages()).toEqual(["en", "zh"]);
    expect(blogIndexAlternates("https://www.trainingload.ai/")).toEqual({
      en: "https://www.trainingload.ai/blog",
      "zh-Hans": "https://www.trainingload.ai/zh/blog",
      "x-default": "https://www.trainingload.ai/blog",
    });
    expect(
      blogAlternatesForSlug("https://www.trainingload.ai/", ARTICLE_SLUG),
    ).toEqual({
      en: "https://www.trainingload.ai/blog/what-are-ctl-atl-tsb",
      "zh-Hans": "https://www.trainingload.ai/zh/blog/what-are-ctl-atl-tsb",
      "x-default": "https://www.trainingload.ai/blog/what-are-ctl-atl-tsb",
    });
  });

  it("pre-renders the article for every supported locale", () => {
    const params = generateBlogParamsWithFallback().filter(
      ({ slug }) => slug.join("/") === ARTICLE_SLUG.join("/"),
    );

    expect(params).toHaveLength(10);
    expect(params.map(({ lang }) => lang)).toContain("de");
    expect(params.map(({ lang }) => lang)).toContain("zh-hant");
  });

  it("isolates English-only /blog/running-electrolytes from non-EN routes, static params, alternates, and blog index lists", () => {
    const english = getBlogPageWithFallback(ENGLISH_ONLY_SLUG, "en");
    expect(english?.contentLanguage).toBe("en");
    expect(english?.isFallback).toBe(false);

    const nonEnglishLocales = [
      "zh",
      "zh-hant",
      "ja",
      "ko",
      "de",
      "es",
      "fr",
      "pt-BR",
      "it",
    ];
    for (const locale of nonEnglishLocales) {
      expect(getBlogPageWithFallback(ENGLISH_ONLY_SLUG, locale)).toBeUndefined();
      const indexSlugs = getBlogPagesWithFallback(locale).map((p) =>
        p.slugs.join("/"),
      );
      expect(indexSlugs).not.toContain("running-electrolytes");
    }

    const englishIndexSlugs = getBlogPagesWithFallback("en").map((p) =>
      p.slugs.join("/"),
    );
    expect(englishIndexSlugs).toContain("running-electrolytes");

    const staticParams = generateBlogParamsWithFallback().filter(
      ({ slug }) => slug.join("/") === "running-electrolytes",
    );
    expect(staticParams).toEqual([{ lang: "en", slug: ENGLISH_ONLY_SLUG }]);

    expect(
      blogAlternatesForSlug("https://www.trainingload.ai/", ENGLISH_ONLY_SLUG),
    ).toEqual({
      en: "https://www.trainingload.ai/blog/running-electrolytes",
      "x-default": "https://www.trainingload.ai/blog/running-electrolytes",
    });
  });

  it.each([
    "whoop-vs-garmin",
    "best-fitness-mcp-servers",
    "coros-vs-garmin",
    "garmin-connect-plus-alternatives",
  ])(
    "isolates English-only /blog/%s from non-EN routes, static params, alternates, and blog index lists",
    (slugName) => {
      const slug = [slugName];
      const english = getBlogPageWithFallback(slug, "en");
      expect(english?.contentLanguage).toBe("en");
      expect(english?.isFallback).toBe(false);

      for (const locale of [
        "zh",
        "zh-hant",
        "ja",
        "ko",
        "de",
        "es",
        "fr",
        "pt-BR",
        "it",
      ]) {
        expect(getBlogPageWithFallback(slug, locale)).toBeUndefined();
        expect(
          getBlogPagesWithFallback(locale).map((p) => p.slugs.join("/")),
        ).not.toContain(slugName);
      }

      expect(
        getBlogPagesWithFallback("en").map((p) => p.slugs.join("/")),
      ).toContain(slugName);
      expect(
        generateBlogParamsWithFallback().filter(
          ({ slug: s }) => s.join("/") === slugName,
        ),
      ).toEqual([{ lang: "en", slug }]);
      expect(
        blogAlternatesForSlug("https://www.trainingload.ai/", slug),
      ).toEqual({
        en: `https://www.trainingload.ai/blog/${slugName}`,
        "x-default": `https://www.trainingload.ai/blog/${slugName}`,
      });
    },
  );
});

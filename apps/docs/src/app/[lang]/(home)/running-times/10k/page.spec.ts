import "@/i18n/mock-server-translations";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import ja from "@trainingloadai/messages/docs/ja.json";
import {
  BILINGUAL_EN_JA_PATHS,
  isLocaleAllowedForPath,
} from "@/lib/locale-url";
import { isPaceChartSlug } from "@/lib/pace-charts";
import {
  SEO_METADATA_LIMITS,
  optimizeSeoText,
  seoDisplayUnits,
} from "@/lib/seo-metadata";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

import RunningTimesTenKPage, { generateMetadata } from "./page";

describe("/running-times/10k page & SEO contract", () => {
  const pageSource = readFileSync(
    new URL("./page.tsx", import.meta.url),
    "utf8",
  );
  const componentSource = readFileSync(
    resolve(process.cwd(), "src/components/calculators/RunningStandards.tsx"),
    "utf8",
  );
  const engineSource = readFileSync(
    resolve(process.cwd(), "src/lib/running-standards.ts"),
    "utf8",
  );
  const dataSource = readFileSync(
    resolve(process.cwd(), "src/lib/running-standards-data.ts"),
    "utf8",
  );
  const copy = en.runningStandards.distances["10k"];

  it("locks TDK, H1, and chart alt in packages/messages/docs/en.json within seo-metadata limits", () => {
    expect(copy.metadata.title).toBe(
      "Average 10K Time by Age & Gender (Good 10K Run Standards)",
    );
    expect(copy.metadata.description).toBe(
      "A 10K is 6.21 miles and takes an average runner 48–56 minutes. Check good 10K run times by age & gender (Beginner to Elite), plus instant percentile & VDOT.",
    );
    expect(copy.hero.h1).toBe(
      "Average 10K Time by Age & Gender (How Long Is a 10K Run?)",
    );
    expect(copy.standardsSection.chartAlt).toBe(
      "Average 10K running time chart by age and gender from beginner to elite",
    );

    const titleUnits = seoDisplayUnits(copy.metadata.title);
    const descUnits = seoDisplayUnits(copy.metadata.description);
    expect(titleUnits).toBeGreaterThanOrEqual(SEO_METADATA_LIMITS.title.min);
    expect(titleUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.title.max);
    expect(descUnits).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(descUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.description.max);

    const optimized = optimizeSeoText({
      locale: "en",
      context: "calculator",
      title: copy.metadata.title,
      description: copy.metadata.description,
    });
    expect(optimized.title).toBe(copy.metadata.title);
    expect(optimized.description).toBe(copy.metadata.description);
  });

  it("enforces EN+JA bilingual whitelist, returns notFound for 8 other locales, renders full JA SSR HTML + @graph JSON-LD, and keeps zero broken links", async () => {
    expect(BILINGUAL_EN_JA_PATHS).toContain("/running-times/10k");
    expect(isLocaleAllowedForPath("en", "/running-times/10k")).toBe(true);
    expect(isLocaleAllowedForPath("ja", "/running-times/10k")).toBe(true);
    expect(pageSource).toContain(
      "if (!isLocaleAllowedForPath(lang, CONFIG.path)) notFound();",
    );

    for (const blocked of [
      "zh",
      "zh-hant",
      "de",
      "es",
      "fr",
      "it",
      "ko",
      "pt-BR",
    ]) {
      const props = { params: Promise.resolve({ lang: blocked }) };
      await expect(generateMetadata(props)).rejects.toThrow(
        "NEXT_HTTP_ERROR_FALLBACK;404",
      );
      await expect(RunningTimesTenKPage(props)).rejects.toThrow(
        "NEXT_HTTP_ERROR_FALLBACK;404",
      );
    }

    const enMetadata = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(enMetadata.alternates?.canonical).toBe(
      "https://www.trainingload.ai/running-times/10k",
    );
    expect(Object.keys(enMetadata.alternates?.languages ?? {})).toEqual([
      "en",
      "ja",
      "x-default",
    ]);

    const jaMetadata = await generateMetadata({
      params: Promise.resolve({ lang: "ja" }),
    });
    expect(jaMetadata.title).toBe(
      "10km（10キロ）ランニング平均タイム｜男女・年代別＆レベル目安",
    );
    expect(jaMetadata.description).toBe(
      "10km（10キロ）マラソンの平均タイムを男女別・年代別・レベル別で詳しく解説。60分切り・50分切り・45分切り・40分切りに必要な1kmペースと練習の目安がすぐ分かります。",
    );
    expect(jaMetadata.alternates?.canonical).toBe(
      "https://www.trainingload.ai/ja/running-times/10k",
    );
    expect(jaMetadata.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/running-times/10k",
      ja: "https://www.trainingload.ai/ja/running-times/10k",
      "x-default": "https://www.trainingload.ai/running-times/10k",
    });

    const jaElement = await RunningTimesTenKPage({
      params: Promise.resolve({ lang: "ja" }),
    });
    const IntlProvider = NextIntlClientProvider as ComponentType<{
      locale: string;
      timeZone: string;
      messages: Record<string, unknown>;
      children?: ReactNode;
    }>;
    const jaHtml = renderToStaticMarkup(
      createElement(
        IntlProvider,
        {
          locale: "ja",
          timeZone: "UTC",
          messages: { runningStandards: ja.runningStandards },
        },
        jaElement,
      ),
    );
    expect(jaHtml.match(/<h1\b/g)).toHaveLength(1);
    expect(jaHtml).toContain(
      "10km（10キロ）ランニング平均タイム｜男女・年代別レベル目安",
    );
    expect(jaHtml).toContain("60分切り");
    expect(jaHtml).toContain("50分切り");
    expect(jaHtml).toContain("45分切り");
    expect(jaHtml).toContain("40分切り");
    expect(jaHtml).toContain('href="/ja/running-times/5k"');
    expect(jaHtml).toContain('href="/ja/running-times/half-marathon"');
    expect(jaHtml).toContain('href="/ja/running-times/marathon"');
    expect(jaHtml).toContain('href="/ja/running-pace-calculator"');
    expect(jaHtml).toContain('href="/ja/race-time-predictor"');
    expect(jaHtml).toContain('href="/ja/vdot-calculator"');
    expect(jaHtml).toContain('href="/ja/pace-charts/marathon"');
    expect(jaHtml).toContain("average-10k-time-by-age-chart-ja.png");
    expect(jaHtml).toContain(
      'href="/images/charts/average-10k-time-by-age-chart-ja.png"',
    );
    expect(jaHtml).not.toContain("/pace-charts/10k");
    expect(jaHtml).not.toContain("/ja/running-times/1k");
    expect(jaHtml).not.toMatch(
      /計算機|変換機|Beginner|Novice|Intermediate|Advanced|Elite|Trainingload\.ai|\bHub\b|ハブ|\bv4\b|\bBeta\b/,
    );
    const jaLdMatches = [
      ...jaHtml.matchAll(
        /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
      ),
    ];
    expect(jaLdMatches).toHaveLength(1);
    const jaGraph = JSON.parse(jaLdMatches[0][1])["@graph"] as Array<
      Record<string, unknown>
    >;
    expect(jaGraph.map((node) => node["@type"])).toEqual([
      "WebPage",
      "WebApplication",
      "FAQPage",
      "BreadcrumbList",
    ]);
    const jaFaqNode = jaGraph.find((node) => node["@type"] === "FAQPage");
    expect(jaFaqNode?.mainEntity).toHaveLength(5);

    expect(pageSource).toContain("<TopographicPageHero");
    expect(pageSource.match(/<h1\b/g)).toBeNull();
    expect(pageSource).toContain("schemaGraph");
    expect(pageSource).toContain("webPageSchema");
    expect(pageSource).toContain("webApplicationSchema");
    expect(pageSource).toContain("faqPageSchema");
    expect(pageSource).toContain("breadcrumbSchema");
    expect(pageSource).toContain("<JsonLd");
    expect(pageSource).toContain("<RunningStandards");
    expect(copy.faq.items).toHaveLength(5);

    const quickFactsValues = copy.hero.quickAnswerItems.map((i) => i.value);
    expect(quickFactsValues).toContain("6.2 miles");
    expect(copy.hero.quickAnswerItems[0].detail).toContain("6.21 miles exact");
    expect(quickFactsValues).toContain("48:28");
    expect(quickFactsValues).toContain("56:14");
    expect(quickFactsValues).toContain("1:05–1:15");

    expect(
      copy.benchmarksSection.rows.map((row) => [
        row.milestone,
        row.paceKm,
        row.paceMi,
      ]),
    ).toEqual([
      ["Sub-60 10K", "6:00 /km", "9:39 /mi"],
      ["Sub-50 10K", "5:00 /km", "8:03 /mi"],
      ["Sub-45 10K", "4:30 /km", "7:15 /mi"],
      ["Sub-40 10K", "4:00 /km", "6:26 /mi"],
    ]);

    // Reciprocal links to shipped /running-times/half-marathon and /running-times/marathon sibling pages
    expect(
      copy.related.items.some(
        (item) => item.href === "/running-times/half-marathon",
      ),
    ).toBe(true);
    expect(
      copy.related.items.some((item) => item.href === "/running-times/marathon"),
    ).toBe(true);

    // Ensure every related link target exists on disk in apps/docs
    for (const item of copy.related.items) {
      if (item.href.startsWith("/pace-charts/")) {
        const slug = item.href.replace("/pace-charts/", "");
        expect(isPaceChartSlug(slug)).toBe(true);
        expect(
          existsSync(
            resolve(
              process.cwd(),
              "src/app/[lang]/(home)/pace-charts/[distance]/page.tsx",
            ),
          ),
        ).toBe(true);
      } else if (item.href.startsWith("/blog/")) {
        const slug = item.href.replace("/blog/", "");
        expect(
          existsSync(resolve(process.cwd(), `content/blog/en/${slug}.mdx`)),
        ).toBe(true);
      } else {
        expect(
          existsSync(
            resolve(
              process.cwd(),
              `src/app/[lang]/(home)${item.href}/page.tsx`,
            ),
          ),
        ).toBe(true);
      }
    }

    // Ensure display copy lives in en.json rather than hardcoded in TS/TSX
    expect(engineSource).not.toContain("Average 10K Time");
    expect(dataSource).not.toContain("Average 10K Time");
    expect(pageSource).not.toContain("Average 10K Time");
    expect(pageSource).not.toContain("How Long Is a 10K");
    expect(componentSource).not.toContain("Average 10K Time");
    expect(componentSource).not.toContain("Frequently Asked Questions");
    expect(componentSource).not.toContain('"running_standards_10k"');
  });

  it("guards reciprocal /running-times/10k links on multilingual pages so non-EN routes never link to /zh/running-times/10k", () => {
    const reciprocalPages = [
      "src/app/[lang]/(home)/vdot-calculator/page.tsx",
      "src/app/[lang]/(home)/running-pace-calculator/page.tsx",
      "src/app/[lang]/(home)/race-time-predictor/page.tsx",
      "src/app/[lang]/(home)/pace-charts/[distance]/page.tsx",
    ];

    for (const relPath of reciprocalPages) {
      const src = readFileSync(resolve(process.cwd(), relPath), "utf8");
      expect(src).toContain('"/running-times/10k"');
      expect(src).not.toContain("${prefix}/running-times/10k");
      expect(src).toMatch(/lang\s*===\s*"en"/);
    }
  });

  it("ships both the 1200x900 chart PNG and OG image on disk", () => {
    expect(
      existsSync(
        resolve(
          process.cwd(),
          "public/images/charts/average-10k-time-by-age-chart.png",
        ),
      ),
    ).toBe(true);
    const jaChartPath = resolve(
      process.cwd(),
      "public/images/charts/average-10k-time-by-age-chart-ja.png",
    );
    expect(existsSync(jaChartPath)).toBe(true);
    const jaPngHeader = readFileSync(jaChartPath).subarray(16, 24);
    expect(jaPngHeader.readUInt32BE(0)).toBe(1200);
    expect(jaPngHeader.readUInt32BE(4)).toBe(900);
    expect(
      existsSync(resolve(process.cwd(), "public/og/running-times-10k.png")),
    ).toBe(true);
  });
});

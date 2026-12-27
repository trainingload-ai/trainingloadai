import "@/i18n/mock-server-translations";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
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
import { getHalfMarathonTargetPageSpec } from "@/lib/race-target-paces";
import {
  SEO_METADATA_LIMITS,
  optimizeSeoText,
  seoDisplayUnits,
} from "@/lib/seo-metadata";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

import RunningTimesHalfMarathonPage, { generateMetadata } from "./page";

function routeExistsOnDisk(href: string): boolean {
  const cleanHref = href.split("?")[0];
  if (cleanHref.startsWith("/blog/")) {
    const slug = cleanHref.replace("/blog/", "");
    return existsSync(resolve(process.cwd(), `content/blog/en/${slug}.mdx`));
  }
  const paceTargetMatch = /^\/pace-charts\/half-marathon\/([^/]+)$/.exec(
    cleanHref,
  );
  if (paceTargetMatch) {
    return (
      Boolean(getHalfMarathonTargetPageSpec(paceTargetMatch[1])) &&
      existsSync(
        resolve(
          process.cwd(),
          "src/app/[lang]/(home)/pace-charts/[distance]/[target]/page.tsx",
        ),
      )
    );
  }
  const paceChartMatch = /^\/pace-charts\/([^/]+)$/.exec(cleanHref);
  if (paceChartMatch) {
    return (
      isPaceChartSlug(paceChartMatch[1]) &&
      existsSync(
        resolve(
          process.cwd(),
          "src/app/[lang]/(home)/pace-charts/[distance]/page.tsx",
        ),
      )
    );
  }
  return existsSync(
    resolve(process.cwd(), `src/app/[lang]/(home)${cleanHref}/page.tsx`),
  );
}

describe("/running-times/half-marathon page & SEO contract", () => {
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
  const copy = en.runningStandards.distances["half-marathon"];

  it("locks TDK, H1, and chart alt in packages/messages/docs/en.json within seo-metadata limits", () => {
    expect(copy.metadata.title).toBe(
      "Average Half Marathon Time by Age & Gender (13.1 Mi Guide)",
    );
    expect(copy.metadata.description).toBe(
      "A half marathon is 13.1 miles (21.1 km) and averages 1:46 for men and 2:03 for women. Check good half marathon times by age, gender & instant VDOT score.",
    );
    expect(copy.hero.h1).toBe(
      "Average Half Marathon Time by Age & Gender (Good 13.1-Mile Standards)",
    );
    expect(copy.standardsSection.chartAlt).toBe(
      "Average half marathon time chart by age and gender from beginner to elite",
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

    // Do not cannibalize /pace-charts/half-marathon or /half-marathon-training-plan primary keywords
    const lowerKeywords = copy.metadata.keywords.map((k) => k.toLowerCase());
    expect(lowerKeywords).not.toContain("half marathon pace chart");
    expect(lowerKeywords).not.toContain("half marathon training plan");
  });

  it("enforces EN+JA bilingual whitelist, returns notFound for 8 other locales, and renders full EN + JA SSR HTML + @graph JSON-LD", async () => {
    expect(BILINGUAL_EN_JA_PATHS).toContain("/running-times/half-marathon");
    expect(isLocaleAllowedForPath("en", "/running-times/half-marathon")).toBe(
      true,
    );
    expect(isLocaleAllowedForPath("ja", "/running-times/half-marathon")).toBe(
      true,
    );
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
      await expect(RunningTimesHalfMarathonPage(props)).rejects.toThrow(
        "NEXT_HTTP_ERROR_FALLBACK;404",
      );
    }

    const metadata = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(metadata.alternates?.canonical).toBe(
      "https://www.trainingload.ai/running-times/half-marathon",
    );
    expect(Object.keys(metadata.alternates?.languages ?? {})).toEqual([
      "en",
      "ja",
      "x-default",
    ]);

    const jaMetadata = await generateMetadata({
      params: Promise.resolve({ lang: "ja" }),
    });
    expect(jaMetadata.title).toBe(
      "ハーフマラソン平均タイム｜男女・年代別＆2時間切りレベル目安",
    );
    expect(jaMetadata.description).toBe(
      "ハーフマラソン（21.0975km）の平均タイムを男女別・年代別・レベル別で一覧表示。2時間切り・1時間45分切り・1時間30分切りに必要な1kmペースとフルマラソン換算も確認できます。",
    );
    expect(jaMetadata.alternates?.canonical).toBe(
      "https://www.trainingload.ai/ja/running-times/half-marathon",
    );
    expect(jaMetadata.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/running-times/half-marathon",
      ja: "https://www.trainingload.ai/ja/running-times/half-marathon",
      "x-default": "https://www.trainingload.ai/running-times/half-marathon",
    });

    const jaElement = await RunningTimesHalfMarathonPage({
      params: Promise.resolve({ lang: "ja" }),
    });
    const jaHtml = renderToStaticMarkup(
      <NextIntlClientProvider
        locale="ja"
        timeZone="UTC"
        messages={{ runningStandards: ja.runningStandards }}
      >
        {jaElement}
      </NextIntlClientProvider>,
    );
    expect(jaHtml.match(/<h1\b/g)).toHaveLength(1);
    expect(jaHtml).toContain("ハーフマラソン平均タイム｜男女・年代別レベル目安");
    expect(jaHtml).toContain("21.0975km");
    expect(jaHtml).toContain("2時間30分切り");
    expect(jaHtml).toContain("2時間切り");
    expect(jaHtml).toContain("1時間45分切り");
    expect(jaHtml).toContain("1時間30分切り");
    expect(jaHtml).toContain("ハーフ×2 + 10〜15分");
    expect(jaHtml).toContain('href="/ja/running-times/5k"');
    expect(jaHtml).toContain('href="/ja/running-times/10k"');
    expect(jaHtml).toContain('href="/ja/running-times/marathon"');
    expect(jaHtml).toContain('href="/ja/running-pace-calculator"');
    expect(jaHtml).toContain('href="/ja/race-time-predictor"');
    expect(jaHtml).toContain('href="/ja/vdot-calculator"');
    expect(jaHtml).toContain('href="/ja/pace-charts/marathon"');
    expect(jaHtml).toContain("average-half-marathon-time-by-age-chart-ja.png");
    expect(jaHtml).toContain(
      'href="/images/charts/average-half-marathon-time-by-age-chart-ja.png"',
    );
    expect(jaHtml).not.toContain("/pace-charts/half-marathon");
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

    const element = await RunningTimesHalfMarathonPage({
      params: Promise.resolve({ lang: "en" }),
    });
    const html = renderToStaticMarkup(
      <NextIntlClientProvider
        locale="en"
        timeZone="UTC"
        messages={{ runningStandards: en.runningStandards }}
      >
        {element}
      </NextIntlClientProvider>,
    );

    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain(
      "Average Half Marathon Time by Age &amp; Gender (Good 13.1-Mile Standards)",
    );
    expect(html).toContain(
      "How Long Is a Half Marathon? (Distance &amp; Typical Finish Times)",
    );
    expect(html).toContain("Half Marathon Time Standards by Age &amp; Gender");
    expect(html).toContain("Male Half Marathon Times by Age (18–70+)");
    expect(html).toContain("Female Half Marathon Times by Age (18–70+)");
    expect(html).toContain(
      "Key Half Marathon Milestones: Sub-2:00, Sub-1:45 &amp; Sub-1:30",
    );
    expect(html).toContain(
      "Predicting Your Full Marathon Time From a Half Marathon",
    );
    expect(html).toContain("Frequently Asked Questions");

    // Quick Facts values & default calculator output
    expect(html).toContain("13.1 miles (21.0975 km)");
    expect(html).toContain("1:45:48");
    expect(html).toContain("2:02:58");
    expect(html).toContain("~2:05–2:20");
    expect(html).toContain("5:27/km");
    expect(html).toContain("8:46/mi");
    expect(html).toContain("38.3");
    expect(html).toContain("3:59:46");

    // Milestone SSR rows & verified deep links
    expect(html).toContain('data-milestone-row="sub215"');
    expect(html).toContain('data-milestone-row="sub200"');
    expect(html).toContain('data-milestone-row="sub145"');
    expect(html).toContain('data-milestone-row="sub130"');
    expect(html).toContain('data-milestone-row="sub120"');
    expect(html).toContain('href="/pace-charts/half-marathon/2-00"');
    expect(html).toContain('href="/pace-charts/half-marathon/1-45"');
    expect(html).toContain('href="/pace-charts/half-marathon"');
    expect(html).toContain('href="/race-time-predictor"');

    // Verify single @graph JSON-LD with WebPage, WebApplication, FAQPage (5 Q&As), BreadcrumbList
    const ldMatches = [
      ...html.matchAll(
        /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
      ),
    ];
    expect(ldMatches).toHaveLength(1);
    const graph = JSON.parse(ldMatches[0][1])["@graph"] as Array<
      Record<string, unknown>
    >;
    const types = graph.map((node) => node["@type"]);
    expect(types).toEqual([
      "WebPage",
      "WebApplication",
      "FAQPage",
      "BreadcrumbList",
    ]);
    const faqNode = graph.find((node) => node["@type"] === "FAQPage");
    expect(faqNode?.mainEntity).toHaveLength(5);
    const breadcrumbNode = graph.find(
      (node) => node["@type"] === "BreadcrumbList",
    );
    const breadcrumbItems = breadcrumbNode?.itemListElement as Array<{
      item: string;
    }>;
    expect(breadcrumbItems.map((i) => i.item)).toEqual([
      "https://www.trainingload.ai/",
      "https://www.trainingload.ai/tools",
      "https://www.trainingload.ai/running-times/half-marathon",
    ]);
  });

  it("verifies zero broken internal links, wired 1-45 sibling link, and zero hardcoded prose in TS/TSX", () => {
    expect(
      copy.related.items.some(
        (item) => item.href === "/pace-charts/half-marathon/1-45",
      ),
    ).toBe(true);

    expect(
      copy.related.items.some((item) => item.href === "/running-times/marathon"),
    ).toBe(true);
    expect(
      copy.related.items.some((item) => item.href === "/age-grading-calculator"),
    ).toBe(true);

    for (const item of copy.related.items) {
      expect(routeExistsOnDisk(item.href)).toBe(true);
    }

    expect(engineSource).not.toContain("Average Half Marathon Time");
    expect(dataSource).not.toContain("Average Half Marathon Time");
    expect(pageSource).not.toContain("Average Half Marathon Time");
    expect(pageSource).not.toContain("How Long Is a Half Marathon");
    expect(componentSource).not.toContain("Average Half Marathon Time");
    expect(componentSource).not.toContain("Frequently Asked Questions");
    expect(componentSource).not.toContain('"running_standards_half_marathon"');
  });

  it("guards reciprocal /running-times/half-marathon links on multilingual pages against non-EN prefixed 404s", () => {
    const reciprocalPages = [
      "src/app/[lang]/(home)/pace-charts/[distance]/page.tsx",
      "src/app/[lang]/(home)/race-time-predictor/page.tsx",
    ];

    for (const relPath of reciprocalPages) {
      const src = readFileSync(resolve(process.cwd(), relPath), "utf8");
      expect(src).toContain('"/running-times/half-marathon"');
      expect(src).not.toContain("${prefix}/running-times/half-marathon");
      expect(src).toMatch(/lang\s*===\s*"en"/);
    }
  });

  it("ships both the 1200x900 chart PNG and 1200x630 OG image on disk", () => {
    const chartPath = resolve(
      process.cwd(),
      "public/images/charts/average-half-marathon-time-by-age-chart.png",
    );
    expect(existsSync(chartPath)).toBe(true);
    const chartHeader = readFileSync(chartPath).subarray(16, 24);
    expect(chartHeader.readUInt32BE(0)).toBe(1200);
    expect(chartHeader.readUInt32BE(4)).toBe(900);

    const jaChartPath = resolve(
      process.cwd(),
      "public/images/charts/average-half-marathon-time-by-age-chart-ja.png",
    );
    expect(existsSync(jaChartPath)).toBe(true);
    const jaChartHeader = readFileSync(jaChartPath).subarray(16, 24);
    expect(jaChartHeader.readUInt32BE(0)).toBe(1200);
    expect(jaChartHeader.readUInt32BE(4)).toBe(900);

    const ogPath = resolve(
      process.cwd(),
      "public/og/running-times-half-marathon.png",
    );
    expect(existsSync(ogPath)).toBe(true);
    const ogHeader = readFileSync(ogPath).subarray(16, 24);
    expect(ogHeader.readUInt32BE(0)).toBe(1200);
    expect(ogHeader.readUInt32BE(4)).toBe(630);
  });
});

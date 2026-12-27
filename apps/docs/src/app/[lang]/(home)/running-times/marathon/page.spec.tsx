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
import { isMarathonTargetSlug } from "@/lib/marathon-target-paces";
import { isPaceChartSlug } from "@/lib/pace-charts";
import {
  BOSTON_QUALIFYING_2026_STANDARDS,
  buildMilestonePaceRows,
} from "@/lib/running-standards";
import {
  SEO_METADATA_LIMITS,
  optimizeSeoText,
  seoDisplayUnits,
} from "@/lib/seo-metadata";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

import RunningTimesMarathonPage, { generateMetadata } from "./page";

function routeExistsOnDisk(href: string): boolean {
  const cleanHref = href.split("?")[0];
  if (cleanHref.startsWith("/blog/")) {
    const slug = cleanHref.replace("/blog/", "");
    return existsSync(resolve(process.cwd(), `content/blog/en/${slug}.mdx`));
  }
  const marathonTargetMatch = /^\/pace-charts\/marathon\/([^/]+)$/.exec(
    cleanHref,
  );
  if (marathonTargetMatch) {
    return (
      isMarathonTargetSlug(marathonTargetMatch[1]) &&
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

describe("/running-times/marathon page & SEO contract", () => {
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
  const copy = en.runningStandards.distances.marathon;

  it("locks TDK, H1, and chart alt in packages/messages/docs/en.json within seo-metadata limits", () => {
    expect(copy.metadata.title).toBe(
      "Average Marathon Time by Age & Gender (Good 26.2 Standards)",
    );
    expect(copy.metadata.description).toBe(
      "What is an average or good marathon time? Compare 26.2-mile running standards by age, gender & skill level (Beginner to Elite), plus BQ gaps & VDOT score.",
    );
    expect(copy.hero.h1).toBe(
      "Average Marathon Time by Age & Gender (Good & Fast 26.2 Standards)",
    );
    expect(copy.standardsSection.chartAlt).toBe(
      "Average marathon finish time chart by age and gender from beginner to elite",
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

    // Do not cannibalize /pace-charts/marathon or /marathon-training-plan primary keywords
    const lowerKeywords = copy.metadata.keywords.map((k) => k.toLowerCase());
    expect(lowerKeywords).not.toContain("marathon pace chart");
    expect(lowerKeywords).not.toContain("marathon training plan");
  });

  it("enforces EN+JA bilingual whitelist, returns notFound for 8 other locales, and renders full EN + JA SSR HTML + @graph JSON-LD", async () => {
    expect(BILINGUAL_EN_JA_PATHS).toContain("/running-times/marathon");
    expect(isLocaleAllowedForPath("en", "/running-times/marathon")).toBe(true);
    expect(isLocaleAllowedForPath("ja", "/running-times/marathon")).toBe(true);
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
      await expect(RunningTimesMarathonPage(props)).rejects.toThrow(
        "NEXT_HTTP_ERROR_FALLBACK;404",
      );
    }

    const metadata = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(metadata.alternates?.canonical).toBe(
      "https://www.trainingload.ai/running-times/marathon",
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
      "フルマラソン平均タイム一覧（男女・年齢別）＆レベル判定｜TrainingLoad.ai",
    );
    expect(jaMetadata.description).toBe(
      "フルマラソン（42.195km）の男女別・年齢別平均タイムを初心者から上級者まで5段階で比較。完走タイムを入力するだけで1kmペース・レベル判定・次大会の目標タイムを無料計算。",
    );
    expect(jaMetadata.alternates?.canonical).toBe(
      "https://www.trainingload.ai/ja/running-times/marathon",
    );
    expect(jaMetadata.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/running-times/marathon",
      ja: "https://www.trainingload.ai/ja/running-times/marathon",
      "x-default": "https://www.trainingload.ai/running-times/marathon",
    });

    const jaElement = await RunningTimesMarathonPage({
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
    expect(jaHtml).toContain("フルマラソン平均タイム（男女・年齢別）");
    expect(jaHtml).toContain("3時間45分切り（3:45:00）");
    expect(jaHtml).toContain("VDOT 44.6");
    expect(jaHtml).not.toContain("VDOT 44.8");
    expect(jaHtml).not.toContain("（Intermediate）");
    expect(jaHtml).not.toContain("サブ3.75");
    expect(jaHtml).not.toContain("計算機");
    expect(jaHtml).toContain("5:34/km");
    expect(jaHtml).toContain('href="/ja/pace-charts/marathon"');
    expect(jaHtml).toContain('href="/ja/pace-charts/marathon/4-00"');
    expect(jaHtml).toContain('href="/ja/pace-charts/marathon/3-30"');
    expect(jaHtml).toContain('href="/ja/pace-charts/marathon/3-00"');
    expect(jaHtml).toContain('href="/ja/race-time-predictor"');
    expect(jaHtml).toContain("average-marathon-time-by-age-chart-ja.png");
    expect(jaHtml).toContain(
      'href="/images/charts/average-marathon-time-by-age-chart-ja.png"',
    );
    expect(jaHtml).toContain('href="/ja/running-times/5k"');
    expect(jaHtml).toContain('href="/ja/running-times/10k"');
    expect(jaHtml).toContain('href="/ja/running-times/half-marathon"');
    expect(jaHtml).not.toContain('href="/ja/pace-charts/marathon/3-45"');
    expect(jaHtml).not.toContain('href="/ja/running-times/1k"');
    expect(jaHtml).not.toMatch(/Trainingload\.ai|\bHub\b|ハブ|\bv4\b|\bBeta\b/);
    const jaLdMatches = [
      ...jaHtml.matchAll(
        /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
      ),
    ];
    expect(jaLdMatches).toHaveLength(1);
    const jaGraph = JSON.parse(jaLdMatches[0][1])["@graph"] as Array<
      Record<string, unknown>
    >;
    const jaFaqNode = jaGraph.find((node) => node["@type"] === "FAQPage");
    expect(jaFaqNode?.mainEntity).toHaveLength(5);

    const element = await RunningTimesMarathonPage({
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
      "Average Marathon Time by Age &amp; Gender (Good &amp; Fast 26.2 Standards)",
    );
    expect(html).toContain("26.2 miles (42.195 km)");
    expect(html).toContain("~4:21–4:32");
    expect(html).toContain("3:42 (M) / 4:19 (F)");
    expect(html).toContain("Marathon Time Standards by Age &amp; Gender");
    expect(html).toContain("Male Marathon Times by Age (18–75+)");
    expect(html).toContain("Female Marathon Times by Age (18–75+)");
    expect(html).toContain("What Is a Good First Marathon Time?");
    expect(html).toContain(
      "Iconic Marathon Milestones: Sub-4:00, Sub-3:45, Sub-3:30 &amp; Sub-3:00",
    );
    expect(html).toContain(
      "Boston Marathon Qualifying Times (BQ 2026) by Age Group",
    );
    expect(html).toContain("Frequently Asked Questions");

    // Default Male / 35 / 3:55:00 calculator output & BQ 2026 gap in SSR HTML
    expect(html).toContain("Novice → Intermediate");
    expect(html).toContain("5:34/km");
    expect(html).toContain("8:58/mi");
    expect(html).toContain("38.9");
    expect(html).toContain("55:00 off 3:00:00 standard");
    expect(html).toContain("cut-off buffer");

    // Milestones & BQ 2026 tables rendered in SSR
    for (const id of ["sub430", "sub400", "sub345", "sub330", "sub300"]) {
      expect(html).toContain(`data-milestone-row="${id}"`);
    }
    expect(html).toContain('href="/pace-charts/marathon/4-00"');
    expect(html).toContain('href="/pace-charts/marathon/3-45"');
    expect(html).toContain('href="/pace-charts/marathon/3-30"');
    expect(html).toContain('href="/pace-charts/marathon/3-00"');
    expect(html).toContain('href="/pace-charts/marathon"');

    for (const bracket of BOSTON_QUALIFYING_2026_STANDARDS) {
      expect(html).toContain(`data-bq-bracket="${bracket.id}"`);
    }

    // Single @graph JSON-LD with WebPage, WebApplication, FAQPage (5 Q&As), BreadcrumbList
    const ldMatches = [
      ...html.matchAll(
        /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
      ),
    ];
    expect(ldMatches).toHaveLength(1);
    const graph = JSON.parse(ldMatches[0][1])["@graph"] as Array<
      Record<string, unknown>
    >;
    expect(graph.map((node) => node["@type"])).toEqual([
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
      "https://www.trainingload.ai/running-times/marathon",
    ]);
  });

  it("verifies zero broken internal links and zero hardcoded prose in TS/TSX", () => {
    expect(
      copy.related.items.some(
        (item) => item.href === "/pace-charts/marathon/2-55",
      ),
    ).toBe(true);
    expect(
      copy.related.items.some(
        (item) => item.href === "/pace-charts/marathon/3-45",
      ),
    ).toBe(true);
    expect(
      copy.related.items.some(
        (item) => item.href === "/running-times/half-marathon",
      ),
    ).toBe(true);
    expect(
      copy.related.items.some((item) => item.href === "/age-grading-calculator"),
    ).toBe(true);

    for (const item of copy.related.items) {
      expect(routeExistsOnDisk(item.href)).toBe(true);
    }
    for (const milestone of buildMilestonePaceRows("marathon")) {
      expect(routeExistsOnDisk(milestone.splitsHref ?? "/pace-charts/marathon")).toBe(
        true,
      );
    }

    expect(engineSource).not.toContain("Average Marathon Time");
    expect(dataSource).not.toContain("Average Marathon Time");
    expect(pageSource).not.toContain("Average Marathon Time");
    expect(componentSource).not.toContain("Average Marathon Time");
    expect(pageSource).not.toContain("Frequently Asked Questions");
    expect(componentSource).not.toContain("Frequently Asked Questions");
    expect(componentSource).not.toContain("Boston Marathon Qualifying");
  });

  it("guards reciprocal /running-times/marathon links on multilingual pages against non-EN 404 paths", () => {
    const multilingualReciprocalFiles = [
      "src/app/[lang]/(home)/vdot-calculator/page.tsx",
      "src/app/[lang]/(home)/pace-charts/[distance]/page.tsx",
      "src/lib/running-plan-pages.ts",
    ];

    for (const relPath of multilingualReciprocalFiles) {
      const src = readFileSync(resolve(process.cwd(), relPath), "utf8");
      expect(src).toContain('"/running-times/marathon"');
      expect(src).not.toContain("${prefix}/running-times/marathon");
      expect(src).toMatch(/(?:lang|locale)\s*===\s*"en"/);
    }
  });

  it("ships both the 1200x900 chart PNG and 1200x630 OG PNG on disk", () => {
    const chartPath = resolve(
      process.cwd(),
      "public/images/charts/average-marathon-time-by-age-chart.png",
    );
    expect(existsSync(chartPath)).toBe(true);
    const chartHeader = readFileSync(chartPath).subarray(16, 24);
    expect(chartHeader.readUInt32BE(0)).toBe(1200);
    expect(chartHeader.readUInt32BE(4)).toBe(900);

    const jaChartPath = resolve(
      process.cwd(),
      "public/images/charts/average-marathon-time-by-age-chart-ja.png",
    );
    expect(existsSync(jaChartPath)).toBe(true);
    const jaChartHeader = readFileSync(jaChartPath).subarray(16, 24);
    expect(jaChartHeader.readUInt32BE(0)).toBe(1200);
    expect(jaChartHeader.readUInt32BE(4)).toBe(900);

    const ogPath = resolve(
      process.cwd(),
      "public/og/running-times-marathon.png",
    );
    expect(existsSync(ogPath)).toBe(true);
    const ogHeader = readFileSync(ogPath).subarray(16, 24);
    expect(ogHeader.readUInt32BE(0)).toBe(1200);
    expect(ogHeader.readUInt32BE(4)).toBe(630);
  });
});

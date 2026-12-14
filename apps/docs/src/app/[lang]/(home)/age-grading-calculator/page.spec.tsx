import "@/i18n/mock-server-translations";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import {
  AGE_GRADING_CHART_IMAGE,
  AGE_GRADING_OG_IMAGE,
  AGE_GRADING_PATH,
  QUICK_REFERENCE_AGES,
  WMA_LEVEL_IDS,
} from "@/lib/age-grading";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  alternatesLanguagesForPath,
  isEnglishOnlyIndexedPath,
  robotsForPublicPath,
  seoIndexedLanguagesForPath,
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

import AgeGradingCalculatorPage, { generateMetadata } from "./page";

const here = path.dirname(fileURLToPath(import.meta.url));
const docsRoot = path.resolve(here, "../../../../..");
const homeRoot = path.resolve(here, "..");

function routeExistsOnDisk(href: string): boolean {
  const cleanHref = href.split("?")[0];
  if (cleanHref === "/") return true;
  const paceChartMatch = /^\/pace-charts\/([^/]+)$/.exec(cleanHref);
  if (paceChartMatch) {
    return (
      isPaceChartSlug(paceChartMatch[1]) &&
      existsSync(path.join(homeRoot, "pace-charts/[distance]/page.tsx"))
    );
  }
  return existsSync(path.join(homeRoot, cleanHref.slice(1), "page.tsx"));
}

describe("/age-grading-calculator page, SEO, i18n, and style contract", () => {
  const copy = en.ageGradingCalculator;
  const pageSource = readFileSync(path.join(here, "page.tsx"), "utf8");
  const clientSource = readFileSync(path.join(here, "client.tsx"), "utf8");
  const cssSource = readFileSync(
    path.join(here, "age-grading-calculator.module.css"),
    "utf8",
  );
  const engineSource = readFileSync(
    path.join(docsRoot, "src/lib/age-grading.ts"),
    "utf8",
  );
  const dataSource = readFileSync(
    path.join(docsRoot, "src/lib/age-grading-data.ts"),
    "utf8",
  );

  it("keeps title, description, H1, and chart alt locked within SEO_METADATA_LIMITS", () => {
    expect(copy.metadata.title).toBe(
      "Age Grading Calculator — WMA Age-Graded Running Score Tool",
    );
    expect(copy.metadata.description).toBe(
      "Calculate your WMA age-graded running percentage, equivalent open time, and performance level across 1 Mile to Marathon. Compare runners of any age or gender.",
    );
    expect(copy.page.h1).toBe(
      "Age Grading Calculator (WMA Age-Graded Running Calculator)",
    );
    expect(copy.page.quickRefSection.chartAlt).toBe(
      "WMA age-graded running percentage chart by age and level",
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

  it("enforces strict English-only indexing and throws notFound() for non-EN locales", async () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(AGE_GRADING_PATH);
    expect(isEnglishOnlyIndexedPath(AGE_GRADING_PATH)).toBe(true);
    expect(seoIndexedLanguagesForPath(AGE_GRADING_PATH)).toEqual(["en"]);
    expect(Object.keys(alternatesLanguagesForPath(AGE_GRADING_PATH))).toEqual([
      "en",
      "x-default",
    ]);
    expect(robotsForPublicPath("en", AGE_GRADING_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("zh", AGE_GRADING_PATH)).toMatchObject({
      index: false,
      follow: true,
    });

    for (const nonEn of ["zh", "ja", "de"]) {
      const props = { params: Promise.resolve({ lang: nonEn }) };
      await expect(generateMetadata(props)).rejects.toThrow(
        "NEXT_HTTP_ERROR_FALLBACK;404",
      );
      await expect(AgeGradingCalculatorPage(props)).rejects.toThrow(
        "NEXT_HTTP_ERROR_FALLBACK;404",
      );
    }

    const metadata = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(metadata.alternates?.canonical).toBe(
      "https://www.trainingload.ai/age-grading-calculator",
    );
    expect(Object.keys(metadata.alternates?.languages ?? {})).toEqual([
      "en",
      "x-default",
    ]);
  });

  it("renders full SSR HTML with single H1, required H2s, target keywords, SSR tables, and single @graph JSON-LD", async () => {
    const element = await AgeGradingCalculatorPage({
      params: Promise.resolve({ lang: "en" }),
    });
    const html = renderToStaticMarkup(
      <NextIntlClientProvider
        locale="en"
        timeZone="UTC"
        messages={{ ageGradingCalculator: en.ageGradingCalculator }}
      >
        {element}
      </NextIntlClientProvider>,
    );

    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain(
      "Age Grading Calculator (WMA Age-Graded Running Calculator)",
    );
    expect(html).toContain(
      "Age-Graded Score Chart: What Is a Good Age-Graded Percentage?",
    );
    expect(html).toContain(
      "How the WMA Age-Grading Formula Works (Open Standard &amp; Age Factor)",
    );
    expect(html).toContain(
      "Age-Graded Times Across Ages: 5K &amp; Marathon Quick Reference Table",
    );
    expect(html).toContain("Frequently Asked Questions");

    // Verify all 6 target keywords appear naturally in rendered SSR content
    const lowerHtml = html.toLowerCase();
    for (const kw of [
      "age grading calculator",
      "age graded running calculator",
      "wma age grading calculator",
      "running age grading calculator",
      "age graded percentage chart",
      "good age graded score",
    ]) {
      expect(lowerHtml).toContain(kw);
    }

    // Verify all 6 WMA tier rows and all 6 quick-reference age rows render in SSR
    for (const level of WMA_LEVEL_IDS) {
      expect(html).toContain(`data-tier-row="${level}"`);
    }
    for (const age of QUICK_REFERENCE_AGES) {
      expect(html).toContain(`data-age-row="${age}"`);
    }

    // Verify static PNG alt & lazy loading
    expect(html).toContain(
      'alt="WMA age-graded running percentage chart by age and level"',
    );
    expect(html).toContain('loading="lazy"');

    // Verify single @graph JSON-LD with WebPage, WebApplication, BreadcrumbList, FAQPage (5 Q&As)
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
      "BreadcrumbList",
      "FAQPage",
    ]);
    const faqNode = graph.find((node) => node["@type"] === "FAQPage");
    expect(faqNode?.mainEntity).toHaveLength(5);
  });

  it("verifies all outbound links exist, bidirectional /running-times/* links are wired, and /tools guards EN-only link", () => {
    const relatedHrefs = new Set(copy.page.related.items.map((i) => i.href));
    for (const required of [
      "/running-times/1-mile",
      "/running-times/5k",
      "/running-times/10k",
      "/running-times/half-marathon",
      "/running-times/marathon",
      "/vdot-calculator",
      "/race-time-predictor",
      "/running-pace-calculator",
      "/pace-charts/5k",
      "/pace-charts/marathon",
      "/tools",
    ]) {
      expect(relatedHrefs.has(required)).toBe(true);
    }

    for (const href of relatedHrefs) {
      expect(routeExistsOnDisk(href), `Expected ${href} to exist`).toBe(true);
    }

    // Bidirectional links from all five EN-only /running-times/* pages
    for (const dist of [
      "1-mile",
      "5k",
      "10k",
      "half-marathon",
      "marathon",
    ] as const) {
      const items = en.runningStandards.distances[dist].related.items;
      expect(items.some((i) => i.href === AGE_GRADING_PATH)).toBe(true);
    }

    // Multilingual /tools page must guard /age-grading-calculator with lang === "en"
    const toolsSource = readFileSync(
      path.join(homeRoot, "tools/page.tsx"),
      "utf8",
    );
    expect(toolsSource).toContain('"/age-grading-calculator"');
    expect(toolsSource).not.toContain('withLocalePath(lang, "/age-grading-calculator")');
    expect(toolsSource).toMatch(/lang\s*===\s*"en"/);
  });

  it("enforces zero hardcoded prose in TS/TSX, CSS highlight specificity guardrails, and exact PNG asset dimensions", () => {
    for (const src of [engineSource, dataSource, pageSource, clientSource]) {
      expect(src).not.toContain("Age Grading Calculator (WMA");
      expect(src).not.toContain("Frequently Asked Questions");
      expect(src).not.toContain("Regional Class");
      expect(src).not.toContain("Compare Two Runners");
    }

    // CSS specificity guardrail: zebra & hover rules must exclude highlighted rows
    expect(cssSource).toContain(
      'tr:nth-child(even):not([data-highlight="true"])',
    );
    expect(cssSource).toContain('tr:not([data-highlight="true"]):hover');

    // No <h2> after <CalculatorPromo
    const promoIdx = pageSource.indexOf("<CalculatorPromo");
    expect(promoIdx).toBeGreaterThan(-1);
    expect(pageSource.slice(promoIdx)).not.toContain("<h2");

    // Static PNG chart (1200x900) and OG image (1200x630)
    const chartPath = path.join(
      docsRoot,
      "public",
      AGE_GRADING_CHART_IMAGE.slice(1),
    );
    expect(existsSync(chartPath)).toBe(true);
    const chartHeader = readFileSync(chartPath).subarray(16, 24);
    expect(chartHeader.readUInt32BE(0)).toBe(1200);
    expect(chartHeader.readUInt32BE(4)).toBe(900);

    const ogPath = path.join(docsRoot, "public", AGE_GRADING_OG_IMAGE.slice(1));
    expect(existsSync(ogPath)).toBe(true);
    const ogHeader = readFileSync(ogPath).subarray(16, 24);
    expect(ogHeader.readUInt32BE(0)).toBe(1200);
    expect(ogHeader.readUInt32BE(4)).toBe(630);
  });
});

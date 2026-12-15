import "@/i18n/mock-server-translations";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { llmFreeToolPages } from "@/lib/llms-catalog";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  isEnglishOnlyIndexedPath,
} from "@/lib/locale-url";
import { buildMilestonePaceRows } from "@/lib/running-standards";
import {
  SEO_METADATA_LIMITS,
  optimizeSeoText,
  seoDisplayUnits,
} from "@/lib/seo-metadata";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

import RunningTimesThreeKPage, { generateMetadata } from "./page";

function routeExistsOnDisk(href: string): boolean {
  const cleanHref = href.split("?")[0];
  return existsSync(
    resolve(process.cwd(), `src/app/[lang]/(home)${cleanHref}/page.tsx`),
  );
}

describe("/running-times/3k page & SEO contract", () => {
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
  const copy = en.runningStandards.distances["3k"];

  it("locks TDK, H1, and chart alt in packages/messages/docs/en.json within seo-metadata limits", () => {
    expect(copy.metadata.title).toBe(
      "Average 3K Run Time by Age & Gender (Good 3K / 3000m Times)",
    );
    expect(copy.metadata.description).toBe(
      "A 3K is 1.86 miles (7.5 track laps) and takes an average runner 14–16 minutes. Check good 3K & 3000m run times by age & gender, plus instant percentile & VDOT.",
    );
    expect(copy.hero.h1).toBe(
      "Average 3K Time by Age & Gender (How Long Is a 3K Run?)",
    );
    expect(copy.standardsSection.chartAlt).toBe(
      "Average 3K and 3000m running time chart by age and gender from beginner to elite",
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

    // Do not cannibalize /running-times/5k or /running-times/1-mile primary keywords
    const lowerKeywords = copy.metadata.keywords.map((k) => k.toLowerCase());
    expect(lowerKeywords).not.toContain("average 5k time");
    expect(lowerKeywords).not.toContain("average 1 mile time");
    expect(lowerKeywords).not.toContain("average mile time");
  });

  it("enforces English-only indexing, returns notFound for non-EN locales, and renders full SSR HTML + @graph JSON-LD", async () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain("/running-times/3k");
    expect(isEnglishOnlyIndexedPath("/running-times/3k")).toBe(true);
    expect(llmFreeToolPages).toContainEqual({
      path: "/running-times/3k",
      title: copy.metadata.title,
      description: copy.metadata.description,
    });
    expect(pageSource).toContain('if (lang !== "en") notFound();');

    for (const nonEn of ["zh", "ja", "de"]) {
      const props = { params: Promise.resolve({ lang: nonEn }) };
      await expect(generateMetadata(props)).rejects.toThrow(
        "NEXT_HTTP_ERROR_FALLBACK;404",
      );
      await expect(RunningTimesThreeKPage(props)).rejects.toThrow(
        "NEXT_HTTP_ERROR_FALLBACK;404",
      );
    }

    const metadata = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(metadata.alternates?.canonical).toBe(
      "https://www.trainingload.ai/running-times/3k",
    );
    expect(Object.keys(metadata.alternates?.languages ?? {})).toEqual([
      "en",
      "x-default",
    ]);

    const element = await RunningTimesThreeKPage({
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
      "Average 3K Time by Age &amp; Gender (How Long Is a 3K Run?)",
    );
    expect(html).toContain("1.86 miles");
    expect(html).toContain("7.5 laps");
    expect(html).toContain("13:55");
    expect(html).toContain("16:15");
    expect(html).toContain("19–22 min");
    expect(html).toContain(
      "How Long Is a 3K in Miles &amp; How Long Does It Take?",
    );
    expect(html).toContain("3K (3000m) Running Time Standards by Age &amp; Gender");
    expect(html).toContain("Male 3K Times by Age (15–70)");
    expect(html).toContain("Female 3K Times by Age (15–70)");
    expect(html).toContain("your exact age");
    expect(html).toContain("Male, age 30 · Intermediate standard 13:55");
    expect(html).not.toContain("70+");
    expect(html).not.toContain("Your bracket");
    expect(html).toContain(
      "Popular 3K Benchmarks: Sub-18, Sub-15, Sub-12 &amp; Sub-10 (Plus 400m Lap Splits)",
    );
    expect(html).toContain("Frequently Asked Questions");

    // Default Male / 30 / 14:00 calculator output & 400m lap split in SSR HTML
    expect(html).toContain("4:40/km");
    expect(html).toContain("7:31/mi");
    expect(html).toContain("1:52 / 400m lap");
    expect(html).toContain("40.1");

    // Milestones SSR table rendered with Sub-18, Sub-15, Sub-12, Sub-10 and lap splits
    for (const id of ["sub18", "sub15", "sub12", "sub10"]) {
      expect(html).toContain(`data-milestone-row="${id}"`);
    }
    expect(html).toContain("2:24/lap");
    expect(html).toContain("2:00/lap");
    expect(html).toContain("1:36/lap");
    expect(html).toContain("1:20/lap");
    expect(html).toContain("55.8");

    // Do NOT link to unmerged sibling pages yet
    expect(html).not.toContain("/cooper-test-calculator");
    expect(html).not.toContain("/running-times/3-mile");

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
      "https://www.trainingload.ai/running-times/3k",
    ]);
  });

  it("verifies bidirectional EN-only links, zero broken internal links, and zero hardcoded prose in TS/TSX", () => {
    const requiredOutbound = [
      "/running-times/1-mile",
      "/running-times/5k",
      "/running-times/10k",
      "/running-times/half-marathon",
      "/running-times/marathon",
      "/age-grading-calculator",
      "/vdot-calculator",
      "/vo2-max-calculator",
      "/race-time-predictor",
      "/5k-training-plan",
    ];
    for (const href of requiredOutbound) {
      expect(copy.related.items.some((item) => item.href === href)).toBe(true);
    }

    for (const item of copy.related.items) {
      expect(routeExistsOnDisk(item.href)).toBe(true);
      expect(item.href).not.toBe("/cooper-test-calculator");
      expect(item.href).not.toBe("/running-times/3-mile");
    }

    // Reciprocal links from all EN-only sibling /running-times/* pages and /age-grading-calculator
    for (const dist of [
      "1-mile",
      "5k",
      "10k",
      "half-marathon",
      "marathon",
    ] as const) {
      const items = en.runningStandards.distances[dist].related.items;
      expect(items.some((item) => item.href === "/running-times/3k")).toBe(true);
    }
    expect(
      en.ageGradingCalculator.page.related.items.some(
        (item) => item.href === "/running-times/3k",
      ),
    ).toBe(true);

    expect(buildMilestonePaceRows("3k")).toHaveLength(4);

    // Zero hardcoded prose in TS/TSX
    expect(engineSource).not.toContain("Average 3K");
    expect(dataSource).not.toContain("Average 3K");
    expect(dataSource).not.toContain("400m lap");
    expect(pageSource).not.toContain("Average 3K");
    expect(componentSource).not.toContain("Average 3K");
    expect(pageSource).not.toContain("Frequently Asked Questions");
    expect(componentSource).not.toContain("Frequently Asked Questions");
  });

  it("ships both the 1200x900 chart PNG and 1200x630 OG PNG on disk", () => {
    expect(copy.assets.chart.subtitle).toContain("Reference ages 15–70");
    expect(JSON.stringify(copy.assets.chart)).not.toContain("70+");
    const svg = readFileSync(
      resolve(process.cwd(), "public/og/running-times-3k.svg"),
      "utf8",
    );
    expect(svg).toContain(copy.assets.og.screenTitle);
    expect(svg).toContain("2:00/lap");
    expect(svg).toContain("15:00");
    const chartPath = resolve(
      process.cwd(),
      "public/images/charts/average-3k-time-by-age-chart.png",
    );
    expect(existsSync(chartPath)).toBe(true);
    const chartHeader = readFileSync(chartPath).subarray(16, 24);
    expect(chartHeader.readUInt32BE(0)).toBe(1200);
    expect(chartHeader.readUInt32BE(4)).toBe(900);

    const ogPath = resolve(process.cwd(), "public/og/running-times-3k.png");
    expect(existsSync(ogPath)).toBe(true);
    const ogHeader = readFileSync(ogPath).subarray(16, 24);
    expect(ogHeader.readUInt32BE(0)).toBe(1200);
    expect(ogHeader.readUInt32BE(4)).toBe(630);
  });
});

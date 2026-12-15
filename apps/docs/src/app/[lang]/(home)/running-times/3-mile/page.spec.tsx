import "@/i18n/mock-server-translations";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  isEnglishOnlyIndexedPath,
} from "@/lib/locale-url";
import { llmFreeToolPages } from "@/lib/llms-catalog";
import { isPaceChartSlug } from "@/lib/pace-charts";
import {
  SEO_METADATA_LIMITS,
  optimizeSeoText,
  seoDisplayUnits,
} from "@/lib/seo-metadata";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

import RunningTimesThreeMilePage, {
  generateMetadata,
  generateStaticParams,
} from "./page";

function routeExistsOnDisk(href: string): boolean {
  const cleanHref = href.split("?")[0];
  if (cleanHref.startsWith("/blog/")) {
    const slug = cleanHref.replace("/blog/", "");
    return existsSync(resolve(process.cwd(), `content/blog/en/${slug}.mdx`));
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

describe("/running-times/3-mile page & SEO contract", () => {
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
  const copy = en.runningStandards.distances["3-mile"];

  it("locks TDK, H1, and chart alt in packages/messages/docs/en.json within seo-metadata limits", () => {
    expect(copy.metadata.title).toBe(
      "Average 3 Mile Run Time by Age & Gender (Good 3-Mile Times)",
    );
    expect(copy.metadata.description).toBe(
      "Running 3 miles (4.83 km) takes an average runner 23–28 minutes. Check good 3-mile run times by age & gender (Beginner to Elite), USMC PFT benchmarks & VDOT.",
    );
    expect(copy.hero.h1).toBe(
      "Average 3 Mile Run Time by Age & Gender (How Long Does It Take?)",
    );
    expect(copy.standardsSection.chartAlt).toBe(
      "Average 3 mile run time chart by age and gender from beginner to elite",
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

    // Do not cannibalize /running-times/5k primary keywords
    const lowerKeywords = copy.metadata.keywords.map((k) => k.toLowerCase());
    expect(lowerKeywords).not.toContain("average 5k time");
    expect(lowerKeywords).not.toContain("5k pace chart");
    expect(lowerKeywords).not.toContain("5k training plan");
  });

  it("enforces English-only indexing, emits EN-only static params, returns notFound for non-EN locales, and renders full SSR HTML + @graph JSON-LD", async () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain("/running-times/3-mile");
    expect(isEnglishOnlyIndexedPath("/running-times/3-mile")).toBe(true);
    expect(llmFreeToolPages).toContainEqual({
      path: "/running-times/3-mile",
      title: copy.metadata.title,
      description: copy.metadata.description,
    });
    expect(generateStaticParams()).toEqual([{ lang: "en" }]);
    expect(pageSource).toContain('if (lang !== "en") notFound();');

    for (const nonEn of ["zh", "ja", "de"]) {
      const props = { params: Promise.resolve({ lang: nonEn }) };
      await expect(generateMetadata(props)).rejects.toThrow(
        "NEXT_HTTP_ERROR_FALLBACK;404",
      );
      await expect(RunningTimesThreeMilePage(props)).rejects.toThrow(
        "NEXT_HTTP_ERROR_FALLBACK;404",
      );
    }

    const metadata = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(metadata.alternates?.canonical).toBe(
      "https://www.trainingload.ai/running-times/3-mile",
    );
    expect(Object.keys(metadata.alternates?.languages ?? {})).toEqual([
      "en",
      "x-default",
    ]);

    const element = await RunningTimesThreeMilePage({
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
      "Average 3 Mile Run Time by Age &amp; Gender (How Long Does It Take?)",
    );
    expect(html).toContain(
      "How Long Does It Take to Run 3 Miles? (By Fitness Level)",
    );
    expect(html).toContain("3 Mile Run Time Standards by Age &amp; Gender");
    expect(html).toContain("Male 3 Mile Run Times by Age (15–70)");
    expect(html).toContain("Female 3 Mile Run Times by Age (15–70)");
    expect(html).toContain("Male, age 30 · Intermediate standard 23:30");
    expect(html).toContain("your exact age");
    expect(html).not.toContain("70+");
    expect(html).not.toContain("age bracket");
    expect(html).not.toContain("Use your age row");
    expect(html).toContain(
      "Popular 3-Mile Benchmarks: Sub-30, Sub-24, Sub-21 &amp; USMC PFT (18:00)",
    );
    expect(html).toContain("Frequently Asked Questions");
    expect(html.match(/href="\/running-times\/3k"/g)).toHaveLength(1);
    expect(html.match(/href="\/cooper-test-calculator"/g)).toHaveLength(1);

    // Quick Facts & 5K comparison + USMC PFT benchmarks
    expect(html).toContain("3.00 miles (4.83 km)");
    expect(html).toContain("96.6% of a 5K");
    expect(html).toContain("23:30");
    expect(html).toContain("27:25");
    expect(html).toContain("30–37 min");
    expect(html).toContain("8:00/mi");
    expect(html).toContain("4:58/km");
    expect(html).toContain("38.5");

    // SSR milestone rows & USMC PFT callouts
    for (const id of ["sub30", "sub27", "sub24", "sub21", "sub18"]) {
      expect(html).toContain(`data-milestone-row="${id}"`);
    }
    expect(html).toContain("10:00/mi");
    expect(html).toContain("6:13/km");
    expect(html).toContain("7:00/mi");
    expect(html).toContain("4:21/km");
    expect(html).toContain("6:00/mi");
    expect(html).toContain("3:44/km");
    expect(html).toContain("21:00 earns 100 points");
    expect(html).toContain("18:00 earns 100 points");
    expect(html).toContain("ages 17–40 at standard altitude");
    expect(html).toContain("combat arms specialties");
    expect(html).toContain("www.fitness.marines.mil");
    expect(html).toContain("www.marines.mil");
    expect(html).toContain("24:54");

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
    expect(faqNode?.mainEntity).toMatchObject(
      copy.faq.items.map(({ question, answer }) => ({
        name: question,
        acceptedAnswer: { text: answer },
      })),
    );
    const breadcrumbNode = graph.find(
      (node) => node["@type"] === "BreadcrumbList",
    );
    const breadcrumbItems = breadcrumbNode?.itemListElement as Array<{
      item: string;
    }>;
    expect(breadcrumbItems.map((i) => i.item)).toEqual([
      "https://www.trainingload.ai/",
      "https://www.trainingload.ai/tools",
      "https://www.trainingload.ai/running-times/3-mile",
    ]);
  });

  it("verifies bidirectional EN-only sibling links, zero broken links and zero hardcoded prose in TS/TSX", () => {
    const relatedHrefs = copy.related.items.map((item) => item.href);
    for (const required of [
      "/running-times/1-mile",
      "/running-times/3k",
      "/cooper-test-calculator",
      "/running-times/5k",
      "/running-times/10k",
      "/running-times/half-marathon",
      "/running-times/marathon",
      "/age-grading-calculator",
      "/5k-training-plan",
      "/couch-to-5k-training-plan",
      "/pace-charts/5k",
      "/vdot-calculator",
      "/race-time-predictor",
    ]) {
      expect(relatedHrefs).toContain(required);
    }

    // All outbound related links resolve on disk
    for (const href of relatedHrefs) {
      expect(routeExistsOnDisk(href), `Expected ${href} to exist`).toBe(true);
    }

    // Reciprocal links from sibling /running-times/* pages and /age-grading-calculator
    for (const sibling of [
      "1-mile",
      "3k",
      "5k",
      "10k",
      "half-marathon",
      "marathon",
    ] as const) {
      const siblingItems = en.runningStandards.distances[sibling].related.items;
      expect(
        siblingItems.some((item) => item.href === "/running-times/3-mile"),
        `Expected /running-times/${sibling} to link back to /running-times/3-mile`,
      ).toBe(true);
    }
    expect(
      en.ageGradingCalculator.page.related.items.some(
        (item) => item.href === "/running-times/3-mile",
      ),
    ).toBe(true);

    // Zero hardcoded English display prose in TS/TSX
    expect(engineSource).not.toContain("Average 3 Mile");
    expect(dataSource).not.toContain("Average 3 Mile");
    expect(dataSource).not.toContain("USMC");
    expect(pageSource).not.toContain("Average 3 Mile");
    expect(pageSource).not.toContain("USMC");
    expect(componentSource).not.toContain("Average 3 Mile");
    expect(pageSource).not.toContain("Frequently Asked Questions");
    expect(componentSource).not.toContain("Frequently Asked Questions");
    expect(componentSource).not.toContain('"running_standards_3_mile"');
  });

  it("ships both the 1200x900 chart PNG and 1200x630 OG PNG on disk", () => {
    const chartPath = resolve(
      process.cwd(),
      "public/images/charts/average-3-mile-run-time-by-age-chart.png",
    );
    expect(existsSync(chartPath)).toBe(true);
    const chartHeader = readFileSync(chartPath).subarray(16, 24);
    expect(chartHeader.readUInt32BE(0)).toBe(1200);
    expect(chartHeader.readUInt32BE(4)).toBe(900);

    const ogPath = resolve(process.cwd(), "public/og/running-times-3-mile.png");
    expect(existsSync(ogPath)).toBe(true);
    const ogHeader = readFileSync(ogPath).subarray(16, 24);
    expect(ogHeader.readUInt32BE(0)).toBe(1200);
    expect(ogHeader.readUInt32BE(4)).toBe(630);
  });
});

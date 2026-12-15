import "@/i18n/mock-server-translations";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import zh from "@trainingloadai/messages/docs/zh.json";
import {
  COOPER_AGE_BRACKET_IDS,
  COOPER_EXPERIENCED_NORMS,
  COOPER_TEST_CHART_IMAGE,
  COOPER_TEST_OG_IMAGE,
  COOPER_TEST_PATH,
  COOPER_TRACK_PACING_DISTANCES_M,
} from "@/lib/cooper-test";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  alternatesLanguagesForPath,
  isEnglishOnlyIndexedPath,
  robotsForPublicPath,
  seoIndexedLanguagesForPath,
} from "@/lib/locale-url";
import {
  SEO_METADATA_LIMITS,
  optimizeSeoText,
  seoDisplayUnits,
} from "@/lib/seo-metadata";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

vi.mock("@/app/[lang]/(home)/vo2-max-calculator/client", () => ({
  Vo2MaxCalculatorClient: () => null,
}));

vi.mock("@/app/[lang]/(home)/vo2-max-calculator/promo", () => ({
  Vo2ResultPromo: () => null,
  Vo2FooterCta: () => null,
}));

vi.mock("@/app/[lang]/(home)/vo2-max-calculator/reference-table", () => ({
  Vo2ReferenceTable: () => null,
}));

import CooperTestCalculatorPage, { generateMetadata } from "./page";
import Vo2MaxCalculatorPage from "../vo2-max-calculator/page";
import ToolsPage from "../tools/page";

const here = path.dirname(fileURLToPath(import.meta.url));
const docsRoot = path.resolve(here, "../../../../..");
const homeRoot = path.resolve(here, "..");

function routeExistsOnDisk(href: string): boolean {
  const cleanHref = href.split("?")[0];
  if (cleanHref === "/") return true;
  if (cleanHref.startsWith("/docs/")) {
    const slug = cleanHref.slice("/docs/".length);
    return (
      existsSync(path.join(docsRoot, "content/docs/en", `${slug}.mdx`)) ||
      existsSync(path.join(docsRoot, "content/docs/en", slug, "index.mdx"))
    );
  }
  return existsSync(path.join(homeRoot, cleanHref.slice(1), "page.tsx"));
}

describe("/cooper-test-calculator page, SEO, i18n, and style contract", () => {
  const copy = en.cooperTestCalculator;
  const pageSource = readFileSync(path.join(here, "page.tsx"), "utf8");
  const clientSource = readFileSync(path.join(here, "client.tsx"), "utf8");
  const cssSource = readFileSync(
    path.join(here, "cooper-test-calculator.module.css"),
    "utf8",
  );
  const engineSource = readFileSync(
    path.join(docsRoot, "src/lib/cooper-test.ts"),
    "utf8",
  );
  const dataSource = readFileSync(
    path.join(docsRoot, "src/lib/cooper-test-data.ts"),
    "utf8",
  );

  it("keeps title, description, H1, and chart alt locked within SEO_METADATA_LIMITS with zero truncation", () => {
    expect(copy.metadata.title).toBe(
      "Cooper Test Calculator — 12-Minute Run VO2 Max & Age Norms",
    );
    expect(copy.metadata.description).toBe(
      "Calculate your VO2 max, fitness rating by age and gender, average pace, and MAS from the Cooper 12-minute run test or 1.5-mile run. Free instant calculator.",
    );
    expect(copy.page.h1).toBe(
      "Cooper Test Calculator (12-Minute Run VO2 Max & Age Standards)",
    );
    expect(copy.page.standards.chartAlt).toBe(
      "Cooper 12-minute run test VO2 max and distance standards chart by age and gender",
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
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(COOPER_TEST_PATH);
    expect(isEnglishOnlyIndexedPath(COOPER_TEST_PATH)).toBe(true);
    expect(seoIndexedLanguagesForPath(COOPER_TEST_PATH)).toEqual(["en"]);
    expect(Object.keys(alternatesLanguagesForPath(COOPER_TEST_PATH))).toEqual([
      "en",
      "x-default",
    ]);
    expect(robotsForPublicPath("en", COOPER_TEST_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("zh", COOPER_TEST_PATH)).toMatchObject({
      index: false,
      follow: true,
    });

    for (const nonEn of ["zh", "ja", "de"]) {
      const props = { params: Promise.resolve({ lang: nonEn }) };
      await expect(generateMetadata(props)).rejects.toThrow(
        "NEXT_HTTP_ERROR_FALLBACK;404",
      );
      await expect(CooperTestCalculatorPage(props)).rejects.toThrow(
        "NEXT_HTTP_ERROR_FALLBACK;404",
      );
    }

    const metadata = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(metadata.alternates?.canonical).toBe(
      "https://www.trainingload.ai/cooper-test-calculator",
    );
    expect(Object.keys(metadata.alternates?.languages ?? {})).toEqual([
      "en",
      "x-default",
    ]);
  });

  it("renders full SSR HTML with single H1, required H2/H3s, SSR norms & pacing tables, and single @graph JSON-LD", async () => {
    const element = await CooperTestCalculatorPage({
      params: Promise.resolve({ lang: "en" }),
    });
    const html = renderToStaticMarkup(
      <NextIntlClientProvider
        locale="en"
        timeZone="UTC"
        messages={{ cooperTestCalculator: en.cooperTestCalculator }}
      >
        {element}
      </NextIntlClientProvider>,
    );

    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain(
      "Cooper Test Calculator (12-Minute Run VO2 Max &amp; Age Standards)",
    );
    expect(html).toContain(
      "Cooper Test Standards by Age and Gender (12-Minute Run Norms Chart)",
    );
    expect(html).toContain("Male Cooper Test Distance Norms (Ages 13–50+)");
    expect(html).toContain("Female Cooper Test Distance Norms (Ages 13–50+)");
    expect(html).toContain(
      "Experienced Athletes Standards (Track &amp; Endurance Benchmarks)",
    );
    expect(html).toContain("How the Cooper Test VO2 Max Formula Works");
    expect(html).toContain(
      "How to Run an Accurate 12-Minute Cooper Test (Pacing &amp; Track Lap Strategy)",
    );
    expect(html).toContain("Frequently Asked Questions");
    expect(html.match(/href="\/running-times\/3k"/g)).toHaveLength(1);
    expect(html.match(/href="\/running-times\/3-mile"/g)).toHaveLength(1);

    // Verify all Male & Female age norm rows, Experienced rows, and Track Pacing rows render in SSR
    for (const bracket of COOPER_AGE_BRACKET_IDS) {
      expect(html).toContain(`data-norm-row="male-${bracket}"`);
      expect(html).toContain(`data-norm-row="female-${bracket}"`);
    }
    for (const exp of COOPER_EXPERIENCED_NORMS) {
      expect(html).toContain(`data-experienced-row="${exp.sex}"`);
    }
    for (const dist of COOPER_TRACK_PACING_DISTANCES_M) {
      expect(html).toContain(`data-track-row="${dist}"`);
    }

    // Default prefilled values visible in SSR
    expect(html).toContain("42.4");
    expect(html).toContain("5:00/km");
    expect(html).toContain("12.0 km/h");
    expect(html).toContain("2:00 / lap");
    expect(html).toContain("26:10");
    expect(html).toContain("54:19");

    // Static PNG alt & lazy loading
    expect(html).toContain(
      'alt="Cooper 12-minute run test VO2 max and distance standards chart by age and gender"',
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

  it("verifies all outbound links exist and guards EN-only reciprocal links on /vo2-max-calculator and /tools", async () => {
    const relatedHrefs = new Set(copy.page.related.items.map((i) => i.href));
    for (const required of [
      "/vo2-max-calculator",
      "/vdot-calculator",
      "/race-time-predictor",
      "/age-grading-calculator",
      "/running-times/1-mile",
      "/running-times/3k",
      "/running-times/3-mile",
      "/running-times/5k",
      "/docs/metrics/maximal-oxygen-uptake",
      "/features/effective-vo2max-trend",
      "/tools",
    ]) {
      expect(relatedHrefs.has(required)).toBe(true);
    }

    for (const href of relatedHrefs) {
      expect(routeExistsOnDisk(href), `Expected ${href} to exist`).toBe(true);
    }

    // Actual SSR render guard for /vo2-max-calculator (EN includes link; ZH never leaks it)
    const vo2EnHtml = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" timeZone="UTC" messages={en}>
        {await Vo2MaxCalculatorPage({
          params: Promise.resolve({ lang: "en" }),
          searchParams: Promise.resolve({}),
        })}
      </NextIntlClientProvider>,
    );
    expect(vo2EnHtml).toContain('href="/cooper-test-calculator"');

    const vo2ZhHtml = renderToStaticMarkup(
      <NextIntlClientProvider locale="zh" timeZone="UTC" messages={zh}>
        {await Vo2MaxCalculatorPage({
          params: Promise.resolve({ lang: "zh" }),
          searchParams: Promise.resolve({}),
        })}
      </NextIntlClientProvider>,
    );
    expect(vo2ZhHtml).not.toContain("/cooper-test-calculator");
    expect(vo2ZhHtml).not.toContain("/zh/cooper-test-calculator");

    // Actual SSR render guard for /tools (EN includes link; ZH never leaks it)
    const toolsEnHtml = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" timeZone="UTC" messages={en}>
        {await ToolsPage({
          params: Promise.resolve({ lang: "en" }),
        })}
      </NextIntlClientProvider>,
    );
    expect(toolsEnHtml).toContain('href="/cooper-test-calculator"');

    const toolsZhHtml = renderToStaticMarkup(
      <NextIntlClientProvider locale="zh" timeZone="UTC" messages={zh}>
        {await ToolsPage({
          params: Promise.resolve({ lang: "zh" }),
        })}
      </NextIntlClientProvider>,
    );
    expect(toolsZhHtml).not.toContain("/cooper-test-calculator");
    expect(toolsZhHtml).not.toContain("/zh/cooper-test-calculator");
  });

  it("enforces zero hardcoded prose in TS/TSX, CSS highlight specificity guardrails, and exact PNG dimensions", () => {
    for (const src of [engineSource, dataSource, pageSource, clientSource]) {
      expect(src).not.toContain("Cooper Test Calculator (12-Minute");
      expect(src).not.toContain("Frequently Asked Questions");
      expect(src).not.toContain("Very Poor");
      expect(src).not.toContain("Maximal Aerobic Speed");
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
      COOPER_TEST_CHART_IMAGE.slice(1),
    );
    expect(existsSync(chartPath)).toBe(true);
    const chartHeader = readFileSync(chartPath).subarray(16, 24);
    expect(chartHeader.readUInt32BE(0)).toBe(1200);
    expect(chartHeader.readUInt32BE(4)).toBe(900);

    const ogPath = path.join(
      docsRoot,
      "public",
      COOPER_TEST_OG_IMAGE.slice(1),
    );
    expect(existsSync(ogPath)).toBe(true);
    const ogHeader = readFileSync(ogPath).subarray(16, 24);
    expect(ogHeader.readUInt32BE(0)).toBe(1200);
    expect(ogHeader.readUInt32BE(4)).toBe(630);
  });
});

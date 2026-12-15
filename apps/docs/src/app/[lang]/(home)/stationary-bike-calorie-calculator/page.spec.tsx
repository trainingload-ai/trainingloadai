import "@/i18n/mock-server-translations";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import zh from "@trainingloadai/messages/docs/zh.json";
import ja from "@trainingloadai/messages/docs/ja.json";
import { llmFreeToolPages } from "@/lib/llms-catalog";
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
import {
  STATIONARY_BIKE_CALORIE_PATH,
  STATIONARY_BIKE_CHART_IMAGE,
  STATIONARY_BIKE_OG_IMAGE,
  buildStationaryBikeChartRows,
} from "@/lib/stationary-bike-calories";
import { TREADMILL_CALORIE_RELATED_HREFS } from "@/lib/treadmill-calorie";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

import StationaryBikeCalorieCalculatorPage, { generateMetadata } from "./page";
import ToolsPage from "../tools/page";

const here = path.dirname(fileURLToPath(import.meta.url));
const docsRoot = path.resolve(here, "../../../../..");
const homeRoot = path.resolve(here, "..");

function routeExistsOnDisk(href: string): boolean {
  const cleanHref = href.split("?")[0];
  if (cleanHref === "/") return true;
  return existsSync(path.join(homeRoot, cleanHref.slice(1), "page.tsx"));
}

describe("/stationary-bike-calorie-calculator page, SEO, i18n, style, and ecosystem guardrails", () => {
  const copy = en.stationaryBikeCalorieCalculator;
  const pageSource = readFileSync(path.join(here, "page.tsx"), "utf8");
  const clientSource = readFileSync(path.join(here, "client.tsx"), "utf8");
  const cssSource = readFileSync(
    path.join(here, "stationary-bike-calorie-calculator.module.css"),
    "utf8",
  );
  const engineSource = readFileSync(
    path.join(docsRoot, "src/lib/stationary-bike-calories.ts"),
    "utf8",
  );

  it("keeps title, description, H1, and chart alt locked within SEO_METADATA_LIMITS with zero optimizeSeoText mutation", () => {
    expect(copy.metadata.title).toBe(
      "Stationary Bike Calorie Calculator — Exercise Bike & Watts",
    );
    expect(copy.page.title).toBe(
      "Stationary Bike Calorie Calculator (Exercise & Spin Bike)",
    );
    expect(copy.page.printable.imageAlt).toBe(
      "Calories burned on a stationary bike in 30 and 60 minutes by intensity and body weight",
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

  it("enforces strict English-only indexing, llms-catalog listing, and notFound() for non-EN locales", async () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(STATIONARY_BIKE_CALORIE_PATH);
    expect(isEnglishOnlyIndexedPath(STATIONARY_BIKE_CALORIE_PATH)).toBe(true);
    expect(seoIndexedLanguagesForPath(STATIONARY_BIKE_CALORIE_PATH)).toEqual([
      "en",
    ]);
    expect(
      Object.keys(alternatesLanguagesForPath(STATIONARY_BIKE_CALORIE_PATH)),
    ).toEqual(["en", "x-default"]);
    expect(
      robotsForPublicPath("en", STATIONARY_BIKE_CALORIE_PATH),
    ).toMatchObject({ index: true, follow: true });
    expect(
      robotsForPublicPath("zh", STATIONARY_BIKE_CALORIE_PATH),
    ).toMatchObject({ index: false, follow: true });
    expect(
      llmFreeToolPages.some((p) => p.path === STATIONARY_BIKE_CALORIE_PATH),
    ).toBe(true);

    for (const nonEn of ["zh", "ja", "de"]) {
      await expect(
        generateMetadata({ params: Promise.resolve({ lang: nonEn }) }),
      ).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      await expect(
        StationaryBikeCalorieCalculatorPage({
          params: Promise.resolve({ lang: nonEn }),
        }),
      ).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    }

    const meta = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(meta.alternates?.canonical).toBe(
      "https://www.trainingload.ai/stationary-bike-calorie-calculator",
    );
    expect(Object.keys(meta.alternates?.languages ?? {})).toEqual([
      "en",
      "x-default",
    ]);
  });

  it("renders SSR HTML with single H1, prefilled 402/343/536 default output, 15-row 30/45/60-min table, 5 FAQs, and single @graph JSON-LD", async () => {
    const element = await StationaryBikeCalorieCalculatorPage({
      params: Promise.resolve({ lang: "en" }),
    });
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {element}
      </NextIntlClientProvider>,
    );

    expect(html.match(/<h1\b/g)?.length).toBe(1);
    expect(html).toContain(copy.page.title);
    expect(html).toContain("402 kcal");
    expect(html).toContain("343 kcal");
    expect(html).toContain("536 kcal/hr");
    expect(html).toContain("8.9 kcal/min");
    expect(html.match(/href="\/swimming-calorie-calculator"/g)).toHaveLength(1);

    // Complete 15-row SSR 30/45/60-min chart across 60/70/80/95 kg
    const chartRows = buildStationaryBikeChartRows();
    for (const row of chartRows) {
      expect(html).toContain(`data-row-id="${row.id}"`);
    }

    // 5 FAQs synced 1:1 with FAQPage JSON-LD inside single @graph
    expect(copy.page.faq.items).toHaveLength(5);
    const scriptMatches = [
      ...html.matchAll(
        /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
      ),
    ];
    expect(scriptMatches).toHaveLength(1);
    const parsedLd = JSON.parse(scriptMatches[0][1]) as {
      "@graph": Array<{
        "@type": string;
        mainEntity?: Array<{ name: string; acceptedAnswer: { text: string } }>;
      }>;
    };
    const types = parsedLd["@graph"].map((node) => node["@type"]);
    expect(types).toEqual(
      expect.arrayContaining([
        "WebPage",
        "WebApplication",
        "BreadcrumbList",
        "FAQPage",
      ]),
    );
    const faqNode = parsedLd["@graph"].find(
      (node) => node["@type"] === "FAQPage",
    );
    expect(faqNode?.mainEntity).toHaveLength(5);
    expect(faqNode?.mainEntity?.map((item) => item.name)).toEqual(
      copy.page.faq.items.map((item) => item.question),
    );
  });

  it("keeps wide tabs from expanding the related links on narrow screens", () => {
    expect(cssSource).toMatch(/\.calculatorTop\s*\{[^}]*min-inline-size:\s*0;/);
    expect(cssSource).toMatch(/\.tablist\s*\{[^}]*overflow-x:\s*auto;/);
    const mobileStyles = cssSource.split("@media (max-width: 600px)")[1];
    expect(mobileStyles).toMatch(/\.tabButton\s*\{[^}]*flex-wrap:\s*wrap;/);
    expect(mobileStyles).toMatch(/\.tabButton\s*\{[^}]*white-space:\s*normal;/);
  });

  it("keeps math engine prose-free, verifies static assets, borderless CSS guardrails, and bidirectional cross-links", () => {
    const engineWithoutComments = engineSource
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(engineWithoutComments).not.toMatch(
      /Upright \/ Spin|Recumbent Bike|Assault Bike|Very Light|Gross Calories|Peloton|Zwift/,
    );

    expect(
      existsSync(
        path.join(docsRoot, "public", STATIONARY_BIKE_CHART_IMAGE.slice(1)),
      ),
    ).toBe(true);
    expect(
      existsSync(
        path.join(docsRoot, "public", STATIONARY_BIKE_OG_IMAGE.slice(1)),
      ),
    ).toBe(true);

    // Borderless tonal CSS, tabular-nums, :not(...) highlight exclusions, URL hydration gate
    expect(cssSource).toContain(':not([data-highlight="true"])');
    expect(cssSource).toContain("tabular-nums");
    expect(clientSource).toContain("useLayoutEffect");
    expect(clientSource).toContain("urlReady");
    expect(clientSource).toContain("window.history.state");
    expect(pageSource).not.toContain('from "next/script"');

    // Outbound internal links all exist on disk
    const hrefs = new Set<string>(copy.page.related.items.map((i) => i.href));
    for (const match of `${pageSource}\n${clientSource}`.matchAll(
      /href="(\/[a-z0-9/-]+)"/g,
    )) {
      hrefs.add(match[1]);
    }
    for (const required of [
      "/cycling-calorie-calculator",
      "/treadmill-calorie-calculator",
      "/swimming-calorie-calculator",
      "/watts-per-kg-calculator",
      "/ftp-calculator",
      "/power-zones-calculator",
      "/zone-2-heart-rate-calculator",
      "/tss-calculator",
      "/cycling-training-plan",
      "/tools",
    ]) {
      expect(hrefs.has(required)).toBe(true);
    }
    for (const href of hrefs) {
      expect(
        routeExistsOnDisk(href),
        `Expected route ${href} to exist on disk`,
      ).toBe(true);
    }

    // Bidirectional links from sibling EN-only routes
    expect(
      en.cyclingCalorieCalculator.page.related.items.some(
        (item) => item.href === STATIONARY_BIKE_CALORIE_PATH,
      ),
    ).toBe(true);
    expect(
      TREADMILL_CALORIE_RELATED_HREFS.some(
        (item) => item.href === STATIONARY_BIKE_CALORIE_PATH,
      ),
    ).toBe(true);
    expect(
      en.wattsPerKgCalculator.page.related.items.some(
        (item) => item.href === STATIONARY_BIKE_CALORIE_PATH,
      ),
    ).toBe(true);
  });

  it("emits /stationary-bike-calorie-calculator on EN /tools and NEVER leaks it on /zh/tools or /ja/tools", async () => {
    const enToolsHtml = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {await ToolsPage({ params: Promise.resolve({ lang: "en" }) })}
      </NextIntlClientProvider>,
    );
    expect(enToolsHtml).toContain('href="/stationary-bike-calorie-calculator"');

    for (const [locale, messages] of [
      ["zh", zh],
      ["ja", ja],
    ] as const) {
      const nonEnToolsHtml = renderToStaticMarkup(
        <NextIntlClientProvider
          locale={locale}
          messages={messages}
          timeZone="UTC"
        >
          {await ToolsPage({ params: Promise.resolve({ lang: locale }) })}
        </NextIntlClientProvider>,
      );
      expect(nonEnToolsHtml).not.toContain(
        `/${locale}/stationary-bike-calorie-calculator`,
      );
      expect(nonEnToolsHtml).not.toContain("stationary-bike-calorie-calculator");
    }
  });
});

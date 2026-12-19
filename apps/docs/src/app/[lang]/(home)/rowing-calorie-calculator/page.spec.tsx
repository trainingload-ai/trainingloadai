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
  ENGLISH_ONLY_ROUTES,
  alternatesLanguagesForPath,
  isEnglishOnlyIndexedPath,
  robotsForPublicPath,
  seoIndexedLanguagesForPath,
} from "@/lib/locale-url";
import {
  ROWING_CALORIE_OG_IMAGE,
  ROWING_CALORIE_PATH,
  buildRowingReferenceRows,
} from "@/lib/rowing-calories";
import {
  SEO_METADATA_LIMITS,
  optimizeSeoText,
  seoDisplayUnits,
} from "@/lib/seo-metadata";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

import RowingCalorieCalculatorPage, { generateMetadata } from "./page";
import ToolsPage from "../tools/page";

const here = path.dirname(fileURLToPath(import.meta.url));
const docsRoot = path.resolve(here, "../../../../..");
const homeRoot = path.resolve(here, "..");

function routeExistsOnDisk(href: string): boolean {
  const cleanHref = href.split("?")[0];
  if (cleanHref === "/") return true;
  return existsSync(path.join(homeRoot, cleanHref.slice(1), "page.tsx"));
}

describe("/rowing-calorie-calculator page, SEO, i18n, and guardrails", () => {
  const copy = en.rowingCalorieCalculator;
  const pageSource = readFileSync(path.join(here, "page.tsx"), "utf8");
  const clientSource = readFileSync(path.join(here, "client.tsx"), "utf8");
  const engineSource = readFileSync(
    path.join(docsRoot, "src/lib/rowing-calories.ts"),
    "utf8",
  );

  it("matches exact brief SEO metadata with zero optimizeSeoText mutation", () => {
    expect(copy.metadata.title).toBe(
      "Rowing Calorie Calculator — 500m Split, Watts & Cal/hr",
    );
    expect(copy.metadata.description).toBe(
      "Estimate indoor rowing calories from your 500m split, average watts, or monitor Cal/hr. Compare the Concept2 machine readout with body-weight adjustment.",
    );
    expect(copy.page.h1).toBe("Rowing Calorie Calculator");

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

  it("enforces strict English-only routing, llms-catalog listing, and non-EN 404", async () => {
    expect(ENGLISH_ONLY_ROUTES).toContain(ROWING_CALORIE_PATH);
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(ROWING_CALORIE_PATH);
    expect(isEnglishOnlyIndexedPath(ROWING_CALORIE_PATH)).toBe(true);
    expect(seoIndexedLanguagesForPath(ROWING_CALORIE_PATH)).toEqual(["en"]);
    expect(Object.keys(alternatesLanguagesForPath(ROWING_CALORIE_PATH))).toEqual(
      ["en", "x-default"],
    );
    expect(robotsForPublicPath("en", ROWING_CALORIE_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("zh", ROWING_CALORIE_PATH)).toMatchObject({
      index: false,
      follow: true,
    });
    expect(
      llmFreeToolPages.some((entry) => entry.path === ROWING_CALORIE_PATH),
    ).toBe(true);

    for (const nonEn of ["zh", "ja", "de"]) {
      await expect(
        generateMetadata({ params: Promise.resolve({ lang: nonEn }) }),
      ).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      await expect(
        RowingCalorieCalculatorPage({
          params: Promise.resolve({ lang: nonEn }),
        }),
      ).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    }

    const meta = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(meta.title).toBe(copy.metadata.title);
    expect(meta.description).toBe(copy.metadata.description);
    expect(meta.alternates?.canonical).toBe(
      "https://www.trainingload.ai/rowing-calorie-calculator",
    );
  });

  it("renders SSR HTML with single H1, 441 / 458 default output, 7-row split table, 5 FAQs, and single @graph JSON-LD", async () => {
    const element = await RowingCalorieCalculatorPage({
      params: Promise.resolve({ lang: "en" }),
    });
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {element}
      </NextIntlClientProvider>,
    );

    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain(">Rowing Calorie Calculator</h1>");
    expect(html).toContain("441");
    expect(html).toContain("458");
    expect(html).toContain("179 W");
    expect(html).toContain("-17 kcal vs 175 lb monitor");
    expect(html).not.toContain("<select");

    for (const row of buildRowingReferenceRows()) {
      expect(html).toContain(`data-split-row="${row.splitShort}"`);
    }

    const scriptMatches = [
      ...html.matchAll(
        /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
      ),
    ];
    expect(scriptMatches).toHaveLength(1);
    const graph = JSON.parse(scriptMatches[0][1])["@graph"] as Array<{
      "@type": string | string[];
      mainEntity?: Array<{ name: string }>;
    }>;
    const flatTypes = graph.flatMap((node) =>
      Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]],
    );
    expect(flatTypes).toEqual(
      expect.arrayContaining([
        "WebPage",
        "SoftwareApplication",
        "BreadcrumbList",
        "FAQPage",
      ]),
    );
    const faqNode = graph.find((node) => node["@type"] === "FAQPage");
    expect(faqNode?.mainEntity).toHaveLength(5);
  });

  it("keeps lib pure math, verifies OG asset and internal links, and guards /tools by English", async () => {
    const engineNoComments = engineSource
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(engineNoComments).not.toMatch(
      /Rowing Calorie Calculator|Weight-Adjusted Estimate|Standard Monitor Estimate|Concept2 Performance/,
    );
    expect(pageSource).not.toContain("<select");
    expect(clientSource).not.toContain("<select");

    expect(
      existsSync(path.join(docsRoot, "public", ROWING_CALORIE_OG_IMAGE.slice(1))),
    ).toBe(true);

    const hrefs = new Set<string>(copy.page.related.items.map((i) => i.href));
    hrefs.add("/rpe-scale");
    hrefs.add("/training-load-calculator");
    hrefs.add("/tools");
    for (const href of hrefs) {
      expect(routeExistsOnDisk(href), `Expected ${href} to exist`).toBe(true);
    }

    const enToolsHtml = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {await ToolsPage({ params: Promise.resolve({ lang: "en" }) })}
      </NextIntlClientProvider>,
    );
    expect(enToolsHtml).toContain('href="/rowing-calorie-calculator"');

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
      expect(nonEnToolsHtml).not.toContain("rowing-calorie-calculator");
    }
  });
});

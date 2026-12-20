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
  HIKING_CALORIE_OG_IMAGE,
  HIKING_CALORIE_PATH,
  buildHikingReferenceRows,
} from "@/lib/hiking-calories";
import {
  SEO_METADATA_LIMITS,
  optimizeSeoText,
  seoDisplayUnits,
} from "@/lib/seo-metadata";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

import HikingCalorieCalculatorPage, { generateMetadata } from "./page";
import ToolsPage from "../tools/page";

const here = path.dirname(fileURLToPath(import.meta.url));
const docsRoot = path.resolve(here, "../../../../..");
const homeRoot = path.resolve(here, "..");

function routeExistsOnDisk(href: string): boolean {
  const cleanHref = href.split("?")[0];
  if (cleanHref === "/") return true;
  return existsSync(path.join(homeRoot, cleanHref.slice(1), "page.tsx"));
}

describe("/hiking-calorie-calculator page, SEO, i18n, and guardrails", () => {
  const copy = en.hikingCalorieCalculator;
  const pageSource = readFileSync(path.join(here, "page.tsx"), "utf8");
  const clientSource = readFileSync(path.join(here, "client.tsx"), "utf8");
  const engineSource = readFileSync(
    path.join(docsRoot, "src/lib/hiking-calories.ts"),
    "utf8",
  );

  it("matches exact brief SEO metadata with zero optimizeSeoText mutation", () => {
    expect(copy.metadata.title).toBe(
      "Hiking Calorie Calculator – Pack Weight, Elevation & Grade",
    );
    expect(copy.metadata.description).toBe(
      "Calculate calories burned hiking with body weight, pack weight, elevation gain, grade & trail terrain using the Pandolf equation. Instant kcal/hr & net burn.",
    );
    expect(copy.page.h1).toBe("Hiking Calorie Calculator");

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
    expect(ENGLISH_ONLY_ROUTES).toContain(HIKING_CALORIE_PATH);
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(HIKING_CALORIE_PATH);
    expect(isEnglishOnlyIndexedPath(HIKING_CALORIE_PATH)).toBe(true);
    expect(seoIndexedLanguagesForPath(HIKING_CALORIE_PATH)).toEqual(["en"]);
    expect(Object.keys(alternatesLanguagesForPath(HIKING_CALORIE_PATH))).toEqual(
      ["en", "x-default"],
    );
    expect(robotsForPublicPath("en", HIKING_CALORIE_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("zh", HIKING_CALORIE_PATH)).toMatchObject({
      index: false,
      follow: true,
    });
    expect(
      llmFreeToolPages.some((entry) => entry.path === HIKING_CALORIE_PATH),
    ).toBe(true);

    for (const nonEn of ["zh", "ja", "de"]) {
      await expect(
        generateMetadata({ params: Promise.resolve({ lang: nonEn }) }),
      ).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      await expect(
        HikingCalorieCalculatorPage({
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
      "https://www.trainingload.ai/hiking-calorie-calculator",
    );
  });

  it("renders SSR HTML with single H1, 825 / 644 / 412 default output, 0 native select, 5 FAQs, and single @graph JSON-LD", async () => {
    const element = await HikingCalorieCalculatorPage({
      params: Promise.resolve({ lang: "en" }),
    });
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {element}
      </NextIntlClientProvider>,
    );

    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain(">Hiking Calorie Calculator</h1>");
    expect(html).toContain("825");
    expect(html).toContain("644");
    expect(html).toContain("412 kcal/hr");
    expect(html).toContain("479.6 W");
    expect(html).not.toContain("<select");

    for (const row of buildHikingReferenceRows()) {
      expect(html).toContain(`data-scenario-row="${row.id}"`);
    }

    const scriptMatches = [
      ...html.matchAll(
        /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
      ),
    ];
    expect(scriptMatches).toHaveLength(1);
    const graph = JSON.parse(scriptMatches[0][1])["@graph"] as Array<{
      "@type": string | string[];
      mainEntity?: Array<{
        "@type"?: string;
        name?: string;
        acceptedAnswer?: { "@type"?: string; text?: string };
      }>;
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
    for (const item of faqNode?.mainEntity ?? []) {
      expect(item["@type"]).toBe("Question");
      expect(item.name).toBeTruthy();
      expect(item.acceptedAnswer?.["@type"]).toBe("Answer");
      expect(item.acceptedAnswer?.text).toBeTruthy();
    }
  });

  it("keeps lib pure math, verifies OG asset and internal links, and guards /tools by English", async () => {
    const engineNoComments = engineSource
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(engineNoComments).not.toMatch(
      /Hiking Calorie Calculator|Paved \/ Road|Dirt Trail|Rocky \/ Rooty/,
    );
    expect(pageSource).not.toContain("<select");
    expect(clientSource).not.toContain("<select");

    expect(
      existsSync(path.join(docsRoot, "public", HIKING_CALORIE_OG_IMAGE.slice(1))),
    ).toBe(true);

    const hrefs = new Set<string>(copy.page.related.items.map((i) => i.href));
    hrefs.add("/walking-calorie-calculator");
    hrefs.add("/running-calorie-calculator");
    hrefs.add("/grade-adjusted-pace-calculator");
    hrefs.add("/tools");
    for (const href of hrefs) {
      expect(routeExistsOnDisk(href), `Expected ${href} to exist`).toBe(true);
    }

    const enToolsHtml = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {await ToolsPage({ params: Promise.resolve({ lang: "en" }) })}
      </NextIntlClientProvider>,
    );
    expect(enToolsHtml).toContain('href="/hiking-calorie-calculator"');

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
      expect(nonEnToolsHtml).not.toContain("hiking-calorie-calculator");
    }
  });
});

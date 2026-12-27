import "@/i18n/mock-server-translations";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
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
  CARB_LOADING_OG_IMAGE,
  CARB_LOADING_PATH,
} from "@/lib/carb-loading";
import { optimizeSeoText } from "@/lib/seo-metadata";
import CarbLoadingCalculatorPage, { generateMetadata } from "./page";
import ToolsPage from "../tools/page";

const here = path.dirname(fileURLToPath(import.meta.url));
const docsRoot = path.resolve(here, "../../../../..");
const homeRoot = path.resolve(here, "..");

const NON_EN_LOCALES = [
  "zh",
  "zh-hant",
  "ja",
  "de",
  "es",
  "fr",
  "it",
  "ko",
  "pt-BR",
  "pt",
] as const;

function routeExistsOnDisk(href: string): boolean {
  const cleanHref = href.split("?")[0];
  if (cleanHref === "/") return true;
  if (cleanHref.startsWith("/blog/")) {
    return existsSync(
      path.join(docsRoot, "content/blog/en", `${cleanHref.slice(6)}.mdx`),
    );
  }
  if (cleanHref === "/pace-charts/marathon") {
    return existsSync(
      path.join(homeRoot, "pace-charts/[distance]/page.tsx"),
    );
  }
  return existsSync(path.join(homeRoot, cleanHref.slice(1), "page.tsx"));
}

describe("/carb-loading-calculator page, SEO, i18n, and guardrails", () => {
  const copy = en.carbLoadingCalculator;
  const pageSource = readFileSync(path.join(here, "page.tsx"), "utf8");
  const clientSource = readFileSync(path.join(here, "client.tsx"), "utf8");
  const engineSource = readFileSync(
    path.join(docsRoot, "src/lib/carb-loading.ts"),
    "utf8",
  );

  it("matches exact spec SEO metadata with zero optimizeSeoText mutation", () => {
    expect(copy.metadata.title).toBe(
      "Carb Loading Calculator — Pre-Race Marathon Carbs per Day",
    );
    expect(copy.metadata.description).toBe(
      "Free carb loading calculator for marathon, half marathon, and triathlon. Get exact daily grams of carbs (8–12 g/kg), meal splits, and low-fiber food ideas.",
    );
    expect(copy.page.h1).toBe("Carb Loading Calculator");

    const optimized = optimizeSeoText({
      locale: "en",
      context: "calculator",
      title: copy.metadata.title,
      description: copy.metadata.description,
    });
    expect(optimized.title).toBe(copy.metadata.title);
    expect(optimized.description).toBe(copy.metadata.description);
  });

  it("enforces strict English-only routing, llms-catalog listing, and 404 for all non-EN locales", async () => {
    expect(ENGLISH_ONLY_ROUTES).toContain(CARB_LOADING_PATH);
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(CARB_LOADING_PATH);
    expect(isEnglishOnlyIndexedPath(CARB_LOADING_PATH)).toBe(true);
    expect(seoIndexedLanguagesForPath(CARB_LOADING_PATH)).toEqual(["en"]);
    expect(Object.keys(alternatesLanguagesForPath(CARB_LOADING_PATH))).toEqual([
      "en",
      "x-default",
    ]);
    expect(robotsForPublicPath("en", CARB_LOADING_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(
      llmFreeToolPages.some((entry) => entry.path === CARB_LOADING_PATH),
    ).toBe(true);

    for (const nonEn of NON_EN_LOCALES) {
      await expect(
        generateMetadata({ params: Promise.resolve({ lang: nonEn }) }),
      ).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      await expect(
        CarbLoadingCalculatorPage({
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
      "https://www.trainingload.ai/carb-loading-calculator",
    );
  });

  it("renders SSR HTML with 700 g/day default, 0 select, 0 banned terms, and 4-node JSON-LD with 5 FAQs", async () => {
    const element = await CarbLoadingCalculatorPage({
      params: Promise.resolve({ lang: "en" }),
    });
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {element}
      </NextIntlClientProvider>,
    );

    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain(">Carb Loading Calculator</h1>");
    expect(html).toContain("700");
    expect(html).toContain("1,400");
    expect(html).toContain("2,800");
    expect(html).not.toContain("<select");
    expect(html).not.toContain('type="range"');
    expect(html.match(/<details\b/g)).toHaveLength(5);
    expect(html).not.toMatch(/\bHub\b/);
    expect(html).not.toMatch(/\bv4\b/i);
    expect(html).not.toMatch(/\bBeta\b/i);
    expect(html).not.toContain("Trainingload.ai");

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
        "WebApplication",
        "BreadcrumbList",
        "FAQPage",
      ]),
    );
    const faqNode = graph.find((node) => node["@type"] === "FAQPage");
    expect(faqNode?.mainEntity).toHaveLength(5);
    expect(faqNode?.mainEntity?.map((q) => q.name)).toEqual([
      "How many grams of carbs per kg do I need to carb load for a marathon?",
      "Is a 2-day or 3-day carb load better before a marathon?",
      "Why did I gain 2–4 pounds during carb loading—is that normal?",
      "What are the best low-fiber foods for carb loading without stomach issues?",
      "Do I need to carb load for a 10K or half marathon?",
    ]);
  });

  it("keeps lib pure math, verifies OG asset and internal links, and guards /tools by English", async () => {
    const engineNoComments = engineSource
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(engineNoComments).not.toMatch(
      /Carb Loading Calculator|Cooked White Rice|Plain Bagel|Mid-Morning Snack/,
    );
    expect(pageSource).not.toContain("<select");
    expect(clientSource).not.toContain("<select");
    expect(clientSource).not.toContain('type="range"');
    expect(pageSource).not.toContain("ctaKicker");
    expect(pageSource).toContain("TopographicPageHero");
    expect(pageSource).not.toContain("TopographicContourBackdrop");

    expect(
      existsSync(path.join(docsRoot, "public", CARB_LOADING_OG_IMAGE.slice(1))),
    ).toBe(true);

    for (const item of copy.page.related.items) {
      expect(routeExistsOnDisk(item.href), `Expected ${item.href} to exist`).toBe(
        true,
      );
    }

    const enToolsHtml = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {await ToolsPage({ params: Promise.resolve({ lang: "en" }) })}
      </NextIntlClientProvider>,
    );
    expect(enToolsHtml).toContain('href="/carb-loading-calculator"');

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
      expect(nonEnToolsHtml).not.toContain("carb-loading-calculator");
    }
  });
});

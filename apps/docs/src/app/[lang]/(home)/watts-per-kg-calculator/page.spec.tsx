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
import {
  COGGAN_TIER_IDS,
  WATTS_PER_KG_CHART_IMAGE,
  WATTS_PER_KG_OG_IMAGE,
  WATTS_PER_KG_PATH,
} from "@/lib/watts-per-kg";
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
vi.mock("../ftp-calculator/promo", () => ({
  FtpAppPromo: () => null,
  FtpFooterCta: () => null,
}));
vi.mock("../ftp-calculator/client", () => ({
  FtpCalculatorClient: ({ hero }: { hero: React.ReactNode }) => hero,
}));
vi.mock("../ftp-calculator/highlight", () => ({
  FtpTableHighlight: () => null,
}));
vi.mock("../power-zones-calculator/promo", () => ({
  PowerZonesAppPromo: () => null,
  PowerZonesFooterCta: () => null,
}));
vi.mock("../power-zones-calculator/client", () => ({
  PowerZonesCalculatorClient: ({
    hero,
    methods,
  }: {
    hero: React.ReactNode;
    methods: React.ReactNode;
  }) => (
    <>
      {hero}
      {methods}
    </>
  ),
}));
vi.mock("../critical-power-calculator/promo", () => ({
  CpAppPromo: () => null,
  CpFooterCta: () => null,
}));
vi.mock("../critical-power-calculator/client", () => ({
  CriticalPowerCalculatorClient: ({
    hero,
    methods,
  }: {
    hero: React.ReactNode;
    methods: React.ReactNode;
  }) => (
    <>
      {hero}
      {methods}
    </>
  ),
}));

import WattsPerKgCalculatorPage, { generateMetadata } from "./page";
import FtpCalculatorPage from "../ftp-calculator/page";
import PowerZonesCalculatorPage from "../power-zones-calculator/page";
import CriticalPowerCalculatorPage from "../critical-power-calculator/page";

const here = path.dirname(fileURLToPath(import.meta.url));
const docsRoot = path.resolve(here, "../../../../..");
const homeRoot = path.resolve(here, "..");

function routeExistsOnDisk(href: string): boolean {
  const cleanHref = href.split("?")[0];
  if (cleanHref === "/") return true;
  return existsSync(path.join(homeRoot, cleanHref.slice(1), "page.tsx"));
}

describe("/watts-per-kg-calculator page, SEO, i18n, style, and ecosystem guardrails", () => {
  const copy = en.wattsPerKgCalculator;
  const pageSource = readFileSync(path.join(here, "page.tsx"), "utf8");
  const clientSource = readFileSync(path.join(here, "client.tsx"), "utf8");
  const cssSource = readFileSync(
    path.join(here, "watts-per-kg-calculator.module.css"),
    "utf8",
  );
  const engineSource = readFileSync(
    path.join(docsRoot, "src/lib/watts-per-kg.ts"),
    "utf8",
  );

  it("keeps title, description, H1, and chart alt locked within SEO_METADATA_LIMITS with zero optimizeSeoText mutation", () => {
    expect(copy.metadata.title).toBe(
      "Watts per Kg Calculator (W/kg) & Coggan Cycling Power Chart",
    );
    expect(copy.page.h1).toBe(
      "Watts per Kg (W/kg) Calculator & Cycling Power-to-Weight Chart",
    );
    expect(copy.page.cogganChart.chartAlt).toBe(
      "Cycling watts per kg (W/kg) Coggan power profile chart for men and women",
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
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(WATTS_PER_KG_PATH);
    expect(isEnglishOnlyIndexedPath(WATTS_PER_KG_PATH)).toBe(true);
    expect(seoIndexedLanguagesForPath(WATTS_PER_KG_PATH)).toEqual(["en"]);
    expect(Object.keys(alternatesLanguagesForPath(WATTS_PER_KG_PATH))).toEqual(
      ["en", "x-default"],
    );
    expect(robotsForPublicPath("en", WATTS_PER_KG_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("zh", WATTS_PER_KG_PATH)).toMatchObject({
      index: false,
      follow: true,
    });

    for (const nonEn of ["zh", "ja", "de"]) {
      await expect(
        generateMetadata({ params: Promise.resolve({ lang: nonEn }) }),
      ).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      await expect(
        WattsPerKgCalculatorPage({ params: Promise.resolve({ lang: nonEn }) }),
      ).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    }

    const meta = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(meta.alternates?.canonical).toBe(
      "https://www.trainingload.ai/watts-per-kg-calculator",
    );
    expect(Object.keys(meta.alternates?.languages ?? {})).toEqual([
      "en",
      "x-default",
    ]);
  });

  it("renders SSR HTML with single H1, complete 8-tier Male & Female 4-column Coggan tables, Zwift table, 5 FAQs, and single @graph JSON-LD", async () => {
    const element = await WattsPerKgCalculatorPage({
      params: Promise.resolve({ lang: "en" }),
    });
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {element}
      </NextIntlClientProvider>,
    );

    expect(html.match(/<h1\b/g)?.length).toBe(1);
    expect(html).toContain(copy.page.h1);
    expect(html).toContain("3.57 W/kg");
    expect(html).toContain("Moderate (Cat 4)");
    expect(html).toContain("Zwift Cat B");

    // Both Male and Female Coggan tables render all 8 tiers
    expect(html).toContain('data-coggan-table="male"');
    expect(html).toContain('data-coggan-table="female"');
    for (const tier of COGGAN_TIER_IDS) {
      expect(html.match(new RegExp(`data-coggan-tier="${tier}"`, "g"))?.length).toBe(2);
    }

    // Zwift Cat A–D table rows
    for (const cat of ["A", "B", "C", "D"]) {
      expect(html).toContain(`data-zwift-cat="${cat}"`);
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

  it("keeps engine prose-free, verifies static assets, borderless CSS guardrails, and valid link targets", () => {
    // Pure calculation engine has zero hardcoded English display prose in code
    const engineWithoutComments = engineSource
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(engineWithoutComments).not.toMatch(
      /World Class|Moderate \(Cat 4\)|Zwift Cat|Sprinter|Puncheur|All-Rounder|Climber/,
    );

    // Static assets exist on disk
    expect(
      existsSync(path.join(docsRoot, "public", WATTS_PER_KG_CHART_IMAGE.slice(1))),
    ).toBe(true);
    expect(
      existsSync(path.join(docsRoot, "public", WATTS_PER_KG_OG_IMAGE.slice(1))),
    ).toBe(true);

    // Table highlight contrast guardrail and URL sync safety
    expect(cssSource).toContain(':not([data-highlight="true"])');
    expect(cssSource).toContain("tabular-nums");
    expect(clientSource).toContain("useLayoutEffect");
    expect(clientSource).toContain("urlReady");
    expect(clientSource).toContain("window.history.state");

    // Verify every internal link target exists on disk and /ironman-training-plan is deferred
    const hrefs = new Set<string>(copy.page.related.items.map((i) => i.href));
    for (const match of `${pageSource}\n${clientSource}`.matchAll(
      /href="(\/[a-z0-9/-]+)"/g,
    )) {
      hrefs.add(match[1]);
    }
    expect(hrefs.has("/ironman-training-plan")).toBe(false);
    expect(hrefs.has("/ftp-calculator")).toBe(true);
    expect(hrefs.has("/power-zones-calculator")).toBe(true);
    expect(hrefs.has("/critical-power-calculator")).toBe(true);
    expect(hrefs.has("/cycling-calorie-calculator")).toBe(true);
    for (const href of hrefs) {
      expect(
        routeExistsOnDisk(href),
        `Expected route ${href} to exist on disk`,
      ).toBe(true);
    }
  });

  it("emits reciprocal /watts-per-kg-calculator links on EN multilingual sibling pages and NEVER emits them on non-EN renders", async () => {
    // English renders include canonical /watts-per-kg-calculator link
    const enFtpHtml = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {await FtpCalculatorPage({ params: Promise.resolve({ lang: "en" }) })}
      </NextIntlClientProvider>,
    );
    expect(enFtpHtml).toContain('href="/watts-per-kg-calculator"');

    const enZonesHtml = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {await PowerZonesCalculatorPage({
          params: Promise.resolve({ lang: "en" }),
          searchParams: Promise.resolve({}),
        })}
      </NextIntlClientProvider>,
    );
    expect(enZonesHtml).toContain('href="/watts-per-kg-calculator"');

    const enCpHtml = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {await CriticalPowerCalculatorPage({
          params: Promise.resolve({ lang: "en" }),
        })}
      </NextIntlClientProvider>,
    );
    expect(enCpHtml).toContain('href="/watts-per-kg-calculator"');

    // Non-EN renders (zh, ja) MUST NOT emit any /watts-per-kg-calculator or localized /zh/watts-per-kg-calculator URLs
    for (const [locale, messages] of [
      ["zh", zh],
      ["ja", ja],
    ] as const) {
      const ftpHtml = renderToStaticMarkup(
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
          {await FtpCalculatorPage({
            params: Promise.resolve({ lang: locale }),
          })}
        </NextIntlClientProvider>,
      );
      expect(ftpHtml).not.toContain("watts-per-kg-calculator");

      const zonesHtml = renderToStaticMarkup(
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
          {await PowerZonesCalculatorPage({
            params: Promise.resolve({ lang: locale }),
            searchParams: Promise.resolve({}),
          })}
        </NextIntlClientProvider>,
      );
      expect(zonesHtml).not.toContain("watts-per-kg-calculator");

      const cpHtml = renderToStaticMarkup(
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
          {await CriticalPowerCalculatorPage({
            params: Promise.resolve({ lang: locale }),
          })}
        </NextIntlClientProvider>,
      );
      expect(cpHtml).not.toContain("watts-per-kg-calculator");
    }
  });
});

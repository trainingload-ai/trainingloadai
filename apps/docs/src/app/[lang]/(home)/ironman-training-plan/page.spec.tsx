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
import de from "@trainingloadai/messages/docs/de.json";
import {
  IRONMAN_PHASE_IDS,
  IRONMAN_PLAN_CHART_IMAGE,
  IRONMAN_PLAN_OG_IMAGE,
  IRONMAN_PLAN_PATH,
  IRONMAN_TIER_IDS,
  PEAK_WEEK_DAY_IDS,
} from "@/lib/ironman-plan";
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

import IronmanTrainingPlanPage, { generateMetadata } from "./page";
import Ironman703TrainingPlanPage from "../ironman-70-3-training-plan/page";
import OlympicTriathlonTrainingPlanPage from "../olympic-triathlon-training-plan/page";

const here = path.dirname(fileURLToPath(import.meta.url));
const docsRoot = path.resolve(here, "../../../../..");
const homeRoot = path.resolve(here, "..");

function routeExistsOnDisk(href: string): boolean {
  const cleanHref = href.split("?")[0];
  if (cleanHref === "/") return true;
  if (cleanHref.startsWith("/blog/")) {
    const slug = cleanHref.slice("/blog/".length);
    return existsSync(path.join(docsRoot, "content/blog/en", `${slug}.mdx`));
  }
  if (cleanHref.startsWith("/pace-charts/")) {
    const slug = cleanHref.slice("/pace-charts/".length);
    if (isPaceChartSlug(slug)) {
      return existsSync(path.join(homeRoot, "pace-charts/[distance]/page.tsx"));
    }
  }
  return existsSync(path.join(homeRoot, cleanHref.slice(1), "page.tsx"));
}

describe("/ironman-training-plan page, SEO, i18n, style, and ecosystem guardrails", () => {
  const copy = en.ironmanTrainingPlan;
  const pageSource = readFileSync(path.join(here, "page.tsx"), "utf8");
  const clientSource = readFileSync(path.join(here, "client.tsx"), "utf8");
  const cssSource = readFileSync(
    path.join(here, "ironman-training-plan.module.css"),
    "utf8",
  );
  const engineSource = readFileSync(
    path.join(docsRoot, "src/lib/ironman-plan.ts"),
    "utf8",
  );

  it("keeps title, description, and H1 locked within SEO_METADATA_LIMITS with zero optimizeSeoText mutation", () => {
    expect(copy.metadata.title).toBe(
      "Free 24-Week Ironman Training Plan (140.6 Schedule & CTL)",
    );
    expect(copy.page.h1).toBe(
      "24-Week Ironman Training Plan (Full 140.6 Schedule & Weekly Hours)",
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
      context: "plan",
      title: copy.metadata.title,
      description: copy.metadata.description,
    });
    expect(optimized.title).toBe(copy.metadata.title);
    expect(optimized.description).toBe(copy.metadata.description);
  });

  it("enforces strict English-only indexing and throws notFound() for non-EN locales", async () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(IRONMAN_PLAN_PATH);
    expect(isEnglishOnlyIndexedPath(IRONMAN_PLAN_PATH)).toBe(true);
    expect(seoIndexedLanguagesForPath(IRONMAN_PLAN_PATH)).toEqual(["en"]);
    expect(Object.keys(alternatesLanguagesForPath(IRONMAN_PLAN_PATH))).toEqual([
      "en",
      "x-default",
    ]);
    expect(robotsForPublicPath("en", IRONMAN_PLAN_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("zh", IRONMAN_PLAN_PATH)).toMatchObject({
      index: false,
      follow: true,
    });

    for (const nonEn of ["zh", "ja", "de"]) {
      await expect(
        generateMetadata({ params: Promise.resolve({ lang: nonEn }) }),
      ).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      await expect(
        IronmanTrainingPlanPage({ params: Promise.resolve({ lang: nonEn }) }),
      ).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    }

    const meta = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(meta.alternates?.canonical).toBe(
      "https://www.trainingload.ai/ironman-training-plan",
    );
    expect(Object.keys(meta.alternates?.languages ?? {})).toEqual([
      "en",
      "x-default",
    ]);
  });

  it("renders SSR HTML with single H1, prefilled 24-week Finisher schedule, 3 volume tiers, 4-phase roadmap, 7-day peak week, pacing targets, 5 FAQs, and single @graph JSON-LD", async () => {
    const element = await IronmanTrainingPlanPage({
      params: Promise.resolve({ lang: "en" }),
    });
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {element}
      </NextIntlClientProvider>,
    );

    expect(html.match(/<h1\b/g)?.length).toBe(1);
    expect(html).toContain(copy.page.h1);
    expect(html).toContain("2.4 mi / 3.8 km");
    expect(html).toContain("112 mi / 180 km");
    expect(html).toContain("26.2 mi / 42.2 km");

    // Prefilled default Finisher 24-week countdown
    expect(html).toContain("Dec 14, 2026");
    expect(html).toContain("May 30, 2027");
    expect(html).toContain("12–16 hrs/wk");
    expect(html).toContain("CTL 80–95");
    expect(html).toContain("TSB +5 to +15");

    // 3 volume tiers, 4 roadmap phases, and 7 peak week days rendered in SSR
    for (const tier of IRONMAN_TIER_IDS) {
      expect(html).toContain(`data-ironman-tier="${tier}"`);
    }
    for (const phase of IRONMAN_PHASE_IDS) {
      expect(html).toContain(`data-roadmap-phase="${phase}"`);
      expect(html).toContain(`data-schedule-phase="${phase}"`);
    }
    for (const day of PEAK_WEEK_DAY_IDS) {
      expect(html).toContain(`data-peak-day="${day}"`);
    }

    // Race pacing & nutrition anchors
    expect(html).toContain("IF 0.65–0.72");
    expect(html).toContain("0.72–0.76");
    expect(html).toContain("60–90 g/hr");
    expect(html).toContain("45–70 g/hr");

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

  it("keeps engine prose-free, verifies static assets, borderless CSS guardrails, and valid link targets with zero 404s", () => {
    const engineWithoutComments = engineSource
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(engineWithoutComments).not.toMatch(
      /["'`](?:[^"'`\n]*(?:Time-Crunched|Finisher|Competitive|Aerobic Foundation|Race Simulation|Monday|Saturday|Swim 2\.5)[^"'`\n]*)["'`]/,
    );

    expect(
      existsSync(
        path.join(docsRoot, "public", IRONMAN_PLAN_CHART_IMAGE.slice(1)),
      ),
    ).toBe(true);
    expect(
      existsSync(
        path.join(docsRoot, "public", IRONMAN_PLAN_OG_IMAGE.slice(1)),
      ),
    ).toBe(true);

    expect(cssSource).toContain(':not([data-highlight="true"])');
    expect(cssSource).toContain("tabular-nums");
    expect(clientSource).toContain("useLayoutEffect");
    expect(clientSource).toContain("urlReady");
    expect(clientSource).toContain("window.history.state");

    const hrefs = new Set<string>(copy.page.related.items.map((i) => i.href));
    for (const match of `${pageSource}\n${clientSource}`.matchAll(
      /href="(\/[a-z0-9/-]+)"/g,
    )) {
      hrefs.add(match[1]);
    }

    // Verified reciprocal hub & hydration blog links
    expect(hrefs.has("/triathlon-training-plan")).toBe(true);
    expect(hrefs.has("/blog/running-electrolytes")).toBe(true);

    // Verified required outbound targets
    expect(hrefs.has("/ironman-70-3-training-plan")).toBe(true);
    expect(hrefs.has("/olympic-triathlon-training-plan")).toBe(true);
    expect(hrefs.has("/watts-per-kg-calculator")).toBe(true);
    expect(hrefs.has("/ftp-calculator")).toBe(true);
    expect(hrefs.has("/features/pmc-fitness-chart")).toBe(true);
    expect(hrefs.has("/tss-calculator")).toBe(true);
    expect(hrefs.has("/pace-charts/marathon")).toBe(true);
    expect(hrefs.has("/brick-workout")).toBe(true);

    for (const href of hrefs) {
      expect(
        routeExistsOnDisk(href),
        `Expected route ${href} to exist on disk`,
      ).toBe(true);
    }
  });

  it("emits reciprocal /ironman-training-plan links on EN sibling triathlon pages and NEVER emits them on non-EN renders", async () => {
    const en703Html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {await Ironman703TrainingPlanPage({
          params: Promise.resolve({ lang: "en" }),
        })}
      </NextIntlClientProvider>,
    );
    expect(en703Html).toContain('href="/ironman-training-plan"');

    const enOlympicHtml = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {await OlympicTriathlonTrainingPlanPage({
          params: Promise.resolve({ lang: "en" }),
        })}
      </NextIntlClientProvider>,
    );
    expect(enOlympicHtml).toContain('href="/ironman-training-plan"');

    // Non-EN renders (zh, ja, de) MUST NEVER emit /zh/ironman-training-plan or /ironman-training-plan
    for (const [locale, messages] of [
      ["zh", zh],
      ["ja", ja],
      ["de", de],
    ] as const) {
      const html703 = renderToStaticMarkup(
        <NextIntlClientProvider
          locale={locale}
          messages={messages}
          timeZone="UTC"
        >
          {await Ironman703TrainingPlanPage({
            params: Promise.resolve({ lang: locale }),
          })}
        </NextIntlClientProvider>,
      );
      expect(html703).not.toContain("ironman-training-plan");

      const htmlOlympic = renderToStaticMarkup(
        <NextIntlClientProvider
          locale={locale}
          messages={messages}
          timeZone="UTC"
        >
          {await OlympicTriathlonTrainingPlanPage({
            params: Promise.resolve({ lang: locale }),
          })}
        </NextIntlClientProvider>,
      );
      expect(htmlOlympic).not.toContain("ironman-training-plan");
    }
  });
});

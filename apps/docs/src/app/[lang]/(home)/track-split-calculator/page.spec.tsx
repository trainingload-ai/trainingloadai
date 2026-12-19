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
  SEO_METADATA_LIMITS,
  optimizeSeoText,
  seoDisplayUnits,
} from "@/lib/seo-metadata";
import {
  TRACK_SPLIT_OG_IMAGE,
  TRACK_SPLIT_PATH,
  buildTrackLaneReferenceRows,
  buildTrackPaceReferenceRows,
} from "@/lib/track-splits";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

import TrackSplitCalculatorPage, { generateMetadata } from "./page";
import ToolsPage from "../tools/page";

const here = path.dirname(fileURLToPath(import.meta.url));
const docsRoot = path.resolve(here, "../../../../..");
const homeRoot = path.resolve(here, "..");

function routeExistsOnDisk(href: string): boolean {
  const cleanHref = href.split("?")[0];
  if (cleanHref === "/") return true;
  return existsSync(path.join(homeRoot, cleanHref.slice(1), "page.tsx"));
}

describe("/track-split-calculator page, SEO, i18n, and guardrails", () => {
  const copy = en.trackSplitCalculator;
  const pageSource = readFileSync(path.join(here, "page.tsx"), "utf8");
  const clientSource = readFileSync(path.join(here, "client.tsx"), "utf8");
  const engineSource = readFileSync(
    path.join(docsRoot, "src/lib/track-splits.ts"),
    "utf8",
  );

  it("matches exact brief SEO metadata with zero optimizeSeoText mutation", () => {
    expect(copy.metadata.title).toBe(
      "Track Split Calculator — 400m Lap Splits & Lane 1–8 Times",
    );
    expect(copy.metadata.description).toBe(
      "Convert any running distance and target time or pace into exact 400m track lap splits, 200m checkpoints, and World Athletics Lane 1–8 equivalent lap times.",
    );
    expect(copy.page.h1).toBe("Track Split Calculator");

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
    expect(ENGLISH_ONLY_ROUTES).toContain(TRACK_SPLIT_PATH);
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(TRACK_SPLIT_PATH);
    expect(isEnglishOnlyIndexedPath(TRACK_SPLIT_PATH)).toBe(true);
    expect(seoIndexedLanguagesForPath(TRACK_SPLIT_PATH)).toEqual(["en"]);
    expect(Object.keys(alternatesLanguagesForPath(TRACK_SPLIT_PATH))).toEqual([
      "en",
      "x-default",
    ]);
    expect(robotsForPublicPath("en", TRACK_SPLIT_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("zh", TRACK_SPLIT_PATH)).toMatchObject({
      index: false,
      follow: true,
    });
    expect(
      llmFreeToolPages.some((entry) => entry.path === TRACK_SPLIT_PATH),
    ).toBe(true);

    for (const nonEn of ["zh", "ja", "de"]) {
      await expect(
        generateMetadata({ params: Promise.resolve({ lang: nonEn }) }),
      ).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      await expect(
        TrackSplitCalculatorPage({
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
      "https://www.trainingload.ai/track-split-calculator",
    );
  });

  it("renders SSR HTML with single H1, 5000m/20:00 default outputs, both SSR charts, 5 FAQs, and single @graph JSON-LD", async () => {
    const element = await TrackSplitCalculatorPage({
      params: Promise.resolve({ lang: "en" }),
    });
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {element}
      </NextIntlClientProvider>,
    );

    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain(">Track Split Calculator</h1>");
    expect(html).toContain("1:36.0");
    expect(html).toContain("48.0s");
    expect(html).toContain("24.0s");
    expect(html).toContain("12.50");
    expect(html).toContain("4:00/km");
    expect(html).toContain("6:26/mi");
    expect(html).not.toContain("<select");

    for (const row of buildTrackPaceReferenceRows()) {
      expect(html).toContain(`data-pace-row="${row.paceKmText}"`);
    }
    for (const row of buildTrackLaneReferenceRows()) {
      expect(html).toContain(`data-lane-row="${row.lane}"`);
      expect(html).toContain(`${row.lapMeters.toFixed(2)} m`);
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

  it("keeps lib pure geometry/math, verifies OG asset and internal links, and guards /tools by English", async () => {
    const engineNoComments = engineSource
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(engineNoComments).not.toMatch(
      /Track Split Calculator|World Athletics|Common 400m Track|Workout Editor/,
    );
    expect(pageSource).not.toContain("<select");
    expect(clientSource).not.toContain("<select");

    expect(
      existsSync(path.join(docsRoot, "public", TRACK_SPLIT_OG_IMAGE.slice(1))),
    ).toBe(true);

    const hrefs = new Set<string>(copy.page.related.items.map((i) => i.href));
    for (const required of [
      "/vdot-calculator",
      "/running-pace-calculator",
      "/pace-band-generator",
      "/workout-editor",
    ]) {
      expect(hrefs.has(required)).toBe(true);
    }
    hrefs.add("/tools");
    for (const href of hrefs) {
      expect(routeExistsOnDisk(href), `Expected ${href} to exist`).toBe(true);
    }

    const enToolsHtml = renderToStaticMarkup(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {await ToolsPage({ params: Promise.resolve({ lang: "en" }) })}
      </NextIntlClientProvider>,
    );
    expect(enToolsHtml).toContain('href="/track-split-calculator"');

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
      expect(nonEnToolsHtml).not.toContain("track-split-calculator");
    }
  });
});

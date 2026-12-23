import "@/i18n/mock-server-translations";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  ENGLISH_ONLY_ROUTES,
  isLocaleAllowedForPath,
  seoIndexedLanguagesForPath,
} from "@/lib/locale-url";
import { getDistanceConfig } from "@/lib/running-standards";
import { normalizeSchemaFaqItems } from "@/lib/seo-schema";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

import DynamicRunningTimesPage, {
  generateMetadata,
  generateStaticParams,
  type DynamicRunningTimesDistance,
} from "./page";

const NON_ENGLISH_LOCALES = [
  "zh",
  "zh-hant",
  "ja",
  "de",
  "es",
  "fr",
  "it",
  "ko",
  "pt-BR",
] as const;

const EXPECTED_SPECS: Record<
  DynamicRunningTimesDistance,
  {
    meters: number;
    title: string;
    description: string;
    h1: string;
    requiredLinks: string[];
  }
> = {
  "2-mile": {
    meters: 3218.688,
    title: "Average 2 Mile Run Time by Age & Gender | TrainingLoad.ai",
    description:
      "Check average and good 2 mile run times by age and gender from beginner to elite. Enter your 2-mile finish time to get your exact pace and fitness percentile.",
    h1: "Average 2 Mile Run Time by Age & Gender",
    requiredLinks: [
      "/running-times/1-mile",
      "/running-times/1-5-mile",
      "/running-times/3k",
      "/running-times/5k",
      "/race-time-predictor",
      "/running-pace-calculator",
    ],
  },
  "5-mile": {
    meters: 8046.72,
    title: "Average 5 Mile Run Time by Age & Gender | TrainingLoad.ai",
    description:
      "See average and good 5 mile run times by age and gender from beginner to elite. Enter your finish time to check your per-mile pace, percentile, and next goal.",
    h1: "Average 5 Mile Run Time by Age & Gender",
    requiredLinks: [
      "/running-times/5k",
      "/running-times/10k",
      "/running-times/10-mile",
      "/race-time-predictor",
      "/running-pace-calculator",
    ],
  },
  "10-mile": {
    meters: 16093.44,
    title: "Average 10 Mile Run Time by Age & Gender | TrainingLoad.ai",
    description:
      "Compare average and good 10 mile run times by age and gender across five fitness tiers. Calculate your exact pace, percentile, and half-marathon equivalent.",
    h1: "Average 10 Mile Run Time by Age & Gender",
    requiredLinks: [
      "/running-times/5-mile",
      "/running-times/10k",
      "/running-times/half-marathon",
      "/race-time-predictor",
      "/running-pace-calculator",
    ],
  },
  "1-5-mile": {
    meters: 2414.016,
    title: "Average 1.5 Mile Run Time by Age & Gender | TrainingLoad.ai",
    description:
      "Check average and good 1.5 mile run times by age and gender—including military and fitness test benchmarks. Enter your time for instant pace and tier grading.",
    h1: "Average 1.5 Mile Run Time by Age & Gender",
    requiredLinks: [
      "/running-times/1-mile",
      "/running-times/2-mile",
      "/running-times/3k",
      "/race-time-predictor",
      "/running-pace-calculator",
    ],
  },
  "1k": {
    meters: 1000,
    title: "Average 1K Run Time by Age & Gender | TrainingLoad.ai",
    description:
      "Find average and good 1K (1000m) run times by age and gender from beginner to elite. Enter your 1K time to check pace, age-graded tier, and 5K projection.",
    h1: "Average 1K Run Time by Age & Gender",
    requiredLinks: [
      "/running-times/1-mile",
      "/running-times/1-5-mile",
      "/running-times/2-mile",
      "/running-times/5k",
      "/race-time-predictor",
      "/running-pace-calculator",
    ],
  },
};

const EXPECTED_DISTANCES = Object.keys(
  EXPECTED_SPECS,
) as DynamicRunningTimesDistance[];

describe("/running-times/[distance] Batch 7 English-only pages", () => {
  it("generates static params only for the 5 Batch 7 EN distances", () => {
    expect(generateStaticParams()).toEqual(
      EXPECTED_DISTANCES.map((distance) => ({
        lang: "en",
        distance,
      })),
    );
  });

  it("rejects unknown slugs and all 9 non-EN locales with 404", async () => {
    for (const distance of EXPECTED_DISTANCES) {
      for (const locale of NON_ENGLISH_LOCALES) {
        const props = { params: Promise.resolve({ lang: locale, distance }) };
        await expect(generateMetadata(props)).rejects.toThrow(
          "NEXT_HTTP_ERROR_FALLBACK;404",
        );
        await expect(DynamicRunningTimesPage(props)).rejects.toThrow(
          "NEXT_HTTP_ERROR_FALLBACK;404",
        );
      }
    }

    for (const invalid of ["unknown", "4k", "__proto__"]) {
      const props = {
        params: Promise.resolve({ lang: "en", distance: invalid }),
      };
      await expect(generateMetadata(props)).rejects.toThrow(
        "NEXT_HTTP_ERROR_FALLBACK;404",
      );
      await expect(DynamicRunningTimesPage(props)).rejects.toThrow(
        "NEXT_HTTP_ERROR_FALLBACK;404",
      );
    }
  });

  it.each(EXPECTED_DISTANCES)(
    "renders /running-times/%s with verbatim TDK/H1, exact math distance, EN-only hreflang, 5-question FAQPage JSON-LD, cross-links, and PNG assets",
    async (distance) => {
      const expected = EXPECTED_SPECS[distance];
      const config = getDistanceConfig(distance);
      const routePath = `/running-times/${distance}`;
      const canonical = `https://www.trainingload.ai${routePath}`;
      const copy = en.runningStandards.distances[distance];

      expect(config.distanceMeters).toBeCloseTo(expected.meters, 3);
      expect(ENGLISH_ONLY_ROUTES).toContain(routePath);
      expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(routePath);
      expect(isLocaleAllowedForPath("en", routePath)).toBe(true);
      expect(seoIndexedLanguagesForPath(routePath)).toEqual(["en"]);
      for (const locale of NON_ENGLISH_LOCALES) {
        expect(isLocaleAllowedForPath(locale, routePath)).toBe(false);
      }

      const meta = await generateMetadata({
        params: Promise.resolve({ lang: "en", distance }),
      });
      expect(meta.title).toBe(expected.title);
      expect(meta.description).toBe(expected.description);
      expect(meta.alternates?.canonical).toBe(canonical);
      expect(meta.alternates?.languages).toEqual({
        en: canonical,
        "x-default": canonical,
      });
      expect(meta.robots).toMatchObject({ index: true, follow: true });

      const element = await DynamicRunningTimesPage({
        params: Promise.resolve({ lang: "en", distance }),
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
        expected.h1.replace(/&/g, "&amp;"),
      );
      expect(html).not.toMatch(/<select\b/);
      expect(html).not.toMatch(/\bHub\b|\bMCP v4\b|\bv4\b|\bBeta\b|Trainingload\.ai/);

      for (const href of expected.requiredLinks) {
        expect(html).toContain(`href="${href}"`);
      }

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

      const breadcrumb = graph[2].itemListElement as Array<{ item: string }>;
      expect(breadcrumb.map((item) => item.item)).toEqual([
        "https://www.trainingload.ai/",
        "https://www.trainingload.ai/tools",
        canonical,
      ]);

      const faqNode = graph[3];
      expect(faqNode.mainEntity).toEqual(
        normalizeSchemaFaqItems(copy.faq.items),
      );
      expect(faqNode.mainEntity).toHaveLength(5);

      const chartPath = resolve(
        process.cwd(),
        `public${config.chartImagePath}`,
      );
      expect(existsSync(chartPath)).toBe(true);
      const chartHeader = readFileSync(chartPath).subarray(16, 24);
      expect(chartHeader.readUInt32BE(0)).toBe(1200);
      expect(chartHeader.readUInt32BE(4)).toBe(900);

      const ogPath = resolve(process.cwd(), `public${config.ogImagePath}`);
      expect(existsSync(ogPath)).toBe(true);
      const ogHeader = readFileSync(ogPath).subarray(16, 24);
      expect(ogHeader.readUInt32BE(0)).toBe(1200);
      expect(ogHeader.readUInt32BE(4)).toBe(630);
    },
  );
});

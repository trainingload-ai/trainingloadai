import "@/i18n/mock-server-translations";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PACE_CHART_CONFIGS } from "@/lib/pace-charts";
import {
  SEO_METADATA_LIMITS,
  optimizeSeoText,
  seoDisplayUnits,
} from "@/lib/seo-metadata";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

import Page, { generateMetadata } from "./page";

describe("pace chart route validation", () => {
  it.each(["unknown", "constructor", "toString", "__proto__"])(
    "returns not found without failing metadata for %s",
    async (distance) => {
      const props = { params: Promise.resolve({ lang: "en", distance }) };
      await expect(Page(props)).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      await expect(generateMetadata(props)).resolves.toEqual({});
    },
  );

  it("links the 2:00:00 half marathon row back to /pace-charts/half-marathon/2-00", async () => {
    const element = await Page({
      params: Promise.resolve({ lang: "en", distance: "half-marathon" }),
    });
    const html = renderToStaticMarkup(element);
    expect(html).toContain('href="/pace-charts/half-marathon/2-00"');
    expect(html).toContain(">2:00:00</a>");
  });

  it("links the 1:45:00 half marathon row on English only and returns 404 for non-EN half-marathon", async () => {
    const enElement = await Page({
      params: Promise.resolve({ lang: "en", distance: "half-marathon" }),
    });
    const enHtml = renderToStaticMarkup(enElement);
    expect(enHtml).toContain('href="/pace-charts/half-marathon/1-45"');
    expect(enHtml).toContain(">1:45:00</a>");

    for (const blocked of ["zh", "ja", "de"]) {
      const props = {
        params: Promise.resolve({ lang: blocked, distance: "half-marathon" }),
      };
      await expect(Page(props)).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      await expect(generateMetadata(props)).resolves.toEqual({});
    }
  });

  it("renders a reciprocal link to /running-times/5k on English /pace-charts/5k and returns 404 for non-EN 5k", async () => {
    const enElement = await Page({
      params: Promise.resolve({ lang: "en", distance: "5k" }),
    });
    const enHtml = renderToStaticMarkup(enElement);
    expect(enHtml).toContain('href="/running-times/5k"');
    expect(enHtml).toContain("Average 5K Time by Age");

    for (const blocked of ["zh", "ja", "de"]) {
      const props = {
        params: Promise.resolve({ lang: blocked, distance: "5k" }),
      };
      await expect(Page(props)).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      await expect(generateMetadata(props)).resolves.toEqual({});
    }
  });

  it("renders a reciprocal link to /running-times/half-marathon on English /pace-charts/half-marathon", async () => {
    const enElement = await Page({
      params: Promise.resolve({ lang: "en", distance: "half-marathon" }),
    });
    const enHtml = renderToStaticMarkup(enElement);
    expect(enHtml).toContain('href="/running-times/half-marathon"');
    expect(enHtml).toContain("Average Half Marathon Time by Age");
  });

  it("renders a reciprocal link to /running-times/marathon on English /pace-charts/marathon and rejects all 8 non-EN/non-JA locales with 404", async () => {
    const enElement = await Page({
      params: Promise.resolve({ lang: "en", distance: "marathon" }),
    });
    const enHtml = renderToStaticMarkup(enElement);
    expect(enHtml).toContain('href="/running-times/marathon"');
    expect(enHtml).toContain("Average Marathon Time by Age");
    expect(enHtml).toContain('href="/pace-charts/marathon/2-55"');
    expect(enHtml).toContain('href="/pace-charts/marathon/3-15"');
    expect(enHtml).toContain('href="/pace-charts/marathon/3-25"');
    expect(enHtml).toContain(">3:25:00</a>");
    expect(enHtml).toContain('href="/pace-charts/marathon/3-45"');
    expect(enHtml).toContain('href="/pace-charts/marathon/4-30"');

    // EN /pace-charts/marathon keeps its original TDK untouched and emits 3-entry hreflang
    const enMeta = await generateMetadata({
      params: Promise.resolve({ lang: "en", distance: "marathon" }),
    });
    expect(enMeta.title).toBe(PACE_CHART_CONFIGS.marathon.metadata.title);
    expect(enMeta.description).toBe(
      PACE_CHART_CONFIGS.marathon.metadata.description,
    );
    expect(enMeta.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/pace-charts/marathon",
      ja: "https://www.trainingload.ai/ja/pace-charts/marathon",
      "x-default": "https://www.trainingload.ai/pace-charts/marathon",
    });

    for (const blocked of [
      "zh",
      "zh-hant",
      "de",
      "es",
      "fr",
      "it",
      "ko",
      "pt-BR",
    ]) {
      const props = {
        params: Promise.resolve({ lang: blocked, distance: "marathon" }),
      };
      await expect(Page(props)).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      await expect(generateMetadata(props)).resolves.toEqual({});
    }
  });

  it("renders /ja/pace-charts/marathon with exact JA TDK, anti-cannibalization guard, standard FAQPage JSON-LD, and zero 404 links", async () => {
    const meta = await generateMetadata({
      params: Promise.resolve({ lang: "ja", distance: "marathon" }),
    });
    const forbidden = /(?:計算機?|ラップ計算|タイム予測|予想タイム|換算)/;
    expect(meta.title).toBe(
      "フルマラソン ペース表・ラップ早見表｜サブ3〜サブ5の5km通過タイム",
    );
    expect(meta.description).toBe(
      "フルマラソン（42.195km）の目標タイム別ペース表・ラップ早見表。サブ3（4:15/km）、サブ3.5（4:58/km）、サブ4（5:41/km）からサブ5までの1kmペースと5km・ハーフ・30km通過タイムを一覧表示。",
    );
    expect(String(meta.title)).not.toMatch(forbidden);
    expect(meta.alternates?.canonical).toBe(
      "https://www.trainingload.ai/ja/pace-charts/marathon",
    );
    expect(meta.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/pace-charts/marathon",
      ja: "https://www.trainingload.ai/ja/pace-charts/marathon",
      "x-default": "https://www.trainingload.ai/pace-charts/marathon",
    });
    expect(meta.robots).toMatchObject({ index: true, follow: true });

    const element = await Page({
      params: Promise.resolve({ lang: "ja", distance: "marathon" }),
    });
    const html = renderToStaticMarkup(element);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    const h1 = (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? "").replace(
      /<[^>]+>/g,
      "",
    );
    expect(h1).toBe("フルマラソン ペース表（目標タイム別・5km通過タイム早見表）");
    expect(h1).not.toMatch(forbidden);

    // Zero 404 links on JA page
    expect(html).not.toContain('href="/ja/pace-charts"');
    expect(html).not.toContain("https://www.trainingload.ai/ja/pace-charts\"");
    expect(html).not.toContain("/ja/pace-charts/marathon/2-55");
    expect(html).not.toContain("/ja/pace-charts/marathon/3-15");
    expect(html).not.toContain('href="/pace-charts/marathon/3-15"');
    expect(html).not.toContain("/ja/pace-charts/marathon/3-25");
    expect(html).not.toContain('href="/pace-charts/marathon/3-25"');
    expect(html).not.toContain("/ja/pace-charts/marathon/3-45");
    expect(html).not.toContain("/ja/pace-charts/marathon/4-30");
    expect(html).not.toContain('href="/pace-charts/marathon/4-30"');
    expect(html).not.toContain("/ja/running-times/marathon");
    expect(html).not.toContain("/ja/pace-band-generator");

    expect(html).not.toContain('aria-label="パンくずリスト"');

    // Live 200 OK JA links + explicit EN pace-band-generator
    expect(html).toContain('href="/ja/pace-charts/marathon/3-00"');
    expect(html).toContain('href="/ja/pace-charts/marathon/3-30"');
    expect(html).toContain('href="/ja/pace-charts/marathon/4-00"');
    expect(html).toContain('href="/ja/running-pace-calculator"');
    expect(html).toContain('href="/ja/race-time-predictor"');
    expect(html).toContain('href="/ja/marathon-training-plan"');
    expect(html).toContain('href="/pace-band-generator?distance=marathon&amp;unit=km"');

    // Standard Schema.org FAQPage + BreadcrumbList JSON-LD
    const jsonLdMatches = [
      ...html.matchAll(
        /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,
      ),
    ];
    expect(jsonLdMatches).toHaveLength(1);
    const graph = JSON.parse(jsonLdMatches[0][1])["@graph"] as Array<
      Record<string, unknown>
    >;
    const faqNode = graph.find((node) => node["@type"] === "FAQPage");
    const mainEntity = faqNode?.mainEntity as Array<Record<string, unknown>>;
    expect(mainEntity).toHaveLength(5);
    for (const q of mainEntity) {
      expect(q["@type"]).toBe("Question");
      expect(typeof q.name).toBe("string");
      expect(q).not.toHaveProperty("question");
      expect(q.acceptedAnswer).toMatchObject({ "@type": "Answer" });
      expect(
        typeof (q.acceptedAnswer as Record<string, unknown>).text,
      ).toBe("string");
    }
    const breadcrumbNode = graph.find(
      (node) => node["@type"] === "BreadcrumbList",
    );
    expect(breadcrumbNode?.itemListElement).toEqual([
      {
        "@type": "ListItem",
        position: 1,
        name: "ホーム",
        item: "https://www.trainingload.ai/ja",
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "ツール",
        item: "https://www.trainingload.ai/ja/tools",
      },
      {
        "@type": "ListItem",
        position: 3,
        name: "フルマラソン ペース表",
        item: "https://www.trainingload.ai/ja/pace-charts/marathon",
      },
    ]);
  });

  it.each([
    [
      "half-marathon",
      "1:45 (8:01/mi)",
      "2:00 (9:09/mi)",
      "2:15 (10:18/mi)",
    ],
    ["5k", "20:00 (6:26/mi)", "25:00 (8:03/mi)", "30:00 (9:39/mi)"],
    ["10k", "40:00 (6:26/mi)", "50:00 (8:03/mi)", "60:00 (9:39/mi)"],
  ] as const)(
    "serves upgraded CTR EN meta description for /pace-charts/%s within SEO_METADATA_LIMITS with zero optimizeSeoText mutation",
    async (distance, paceA, paceB, paceC) => {
      const cfg = PACE_CHART_CONFIGS[distance];
      const meta = await generateMetadata({
        params: Promise.resolve({ lang: "en", distance }),
      });

      expect(meta.description).toBe(cfg.metadata.description);
      expect(meta.description).toContain(paceA);
      expect(meta.description).toContain(paceB);
      expect(meta.description).toContain(paceC);

      const units = seoDisplayUnits(cfg.metadata.description);
      expect(units).toBeGreaterThanOrEqual(SEO_METADATA_LIMITS.description.min);
      expect(units).toBeLessThanOrEqual(SEO_METADATA_LIMITS.description.max);

      const optimized = optimizeSeoText({
        locale: "en",
        context: "calculator",
        title: cfg.metadata.title,
        description: cfg.metadata.description,
      });
      expect(optimized.description).toBe(cfg.metadata.description);
    },
  );
});

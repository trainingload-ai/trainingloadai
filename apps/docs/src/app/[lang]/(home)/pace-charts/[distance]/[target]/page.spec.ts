import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import enMessages from "@trainingloadai/messages/docs/en.json";
import jaMessages from "@trainingloadai/messages/docs/ja.json";
import {
  BILINGUAL_EN_JA_PATHS,
  ENGLISH_ONLY_INDEXED_PATHS,
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  MARATHON_TARGET_CONFIGS,
  MARATHON_TARGET_SLUGS,
} from "@/lib/marathon-target-paces";
import { buildRaceChartRows } from "@/lib/pace-charts";
import {
  SEO_METADATA_LIMITS,
  optimizeSeoText,
  seoDisplayUnits,
} from "@/lib/seo-metadata";

function lookup(root: unknown, dottedPath: string): unknown {
  return dottedPath.split(".").reduce<unknown>((current, key) => {
    if (current && typeof current === "object" && key in current) {
      return (current as Record<string, unknown>)[key];
    }
    return undefined;
  }, root);
}

vi.mock("next-intl/server", () => ({
  getTranslations: async ({
    locale,
    namespace,
  }: {
    locale: string;
    namespace: string;
  }) => {
    const root = locale === "ja" ? jaMessages : enMessages;
    const scope = lookup(root, namespace);
    const t = (key: string, values?: Record<string, string | number>) => {
      const value = lookup(scope, key);
      if (typeof value !== "string") {
        throw new Error(
          `Missing test translation (${locale}): ${namespace}.${key}`,
        );
      }
      if (!values) return value;
      return Object.entries(values).reduce(
        (acc, [k, v]) => acc.replaceAll(`{${k}}`, String(v)),
        value,
      );
    };
    t.raw = (key: string) => lookup(scope, key);
    return t;
  },
}));

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

import Page, { generateMetadata, generateStaticParams } from "./page";

describe("Marathon target pace route (/pace-charts/marathon/4-00)", () => {
  const pageSource = readFileSync(
    new URL("./page.tsx", import.meta.url),
    "utf8",
  );
  const clientSource = readFileSync(
    new URL("./client.tsx", import.meta.url),
    "utf8",
  );
  const libSource = readFileSync(
    new URL("../../../../../../lib/marathon-target-paces.ts", import.meta.url),
    "utf8",
  );
  const parentClientSource = readFileSync(
    new URL("../client.tsx", import.meta.url),
    "utf8",
  );

  it("registers 2-55, 3-15, 3-25, 3-45, and 4-30 in English-only paths and 3-00, 3-30, 4-00 in bilingual EN+JA paths", () => {
    expect(MARATHON_TARGET_SLUGS).toEqual([
      "2-55",
      "3-00",
      "3-15",
      "3-25",
      "3-30",
      "3-45",
      "4-00",
      "4-30",
    ]);
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain("/pace-charts/marathon/2-55");
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain("/pace-charts/marathon/3-15");
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain("/pace-charts/marathon/3-25");
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain("/pace-charts/marathon/3-45");
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain("/pace-charts/marathon/4-30");
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain("/pace-charts/half-marathon/1-30");
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain("/pace-charts/half-marathon/1-40");
    expect(BILINGUAL_EN_JA_PATHS).toContain("/pace-charts/marathon/3-00");
    expect(BILINGUAL_EN_JA_PATHS).toContain("/pace-charts/marathon/3-30");
    expect(BILINGUAL_EN_JA_PATHS).toContain("/pace-charts/marathon/4-00");
    expect(BILINGUAL_EN_JA_PATHS).not.toContain("/pace-charts/marathon/3-15");
    expect(BILINGUAL_EN_JA_PATHS).not.toContain("/pace-charts/marathon/3-25");
    expect(BILINGUAL_EN_JA_PATHS).not.toContain("/pace-charts/marathon/4-30");
  });

  it("keeps display copy in packages/messages/docs/en.json and lib strictly numeric/math", () => {
    expect(pageSource).toContain('namespace: "marathonTargetPace"');
    expect(pageSource).toContain("getTranslations");
    expect(clientSource).toContain("getMarathonTargetHalfwaySeconds");

    // Ensure marathon-target-paces.ts holds pure numeric/config/math data with zero display copy
    expect(libSource).not.toContain("roundingNoteBody");
    expect(libSource).not.toContain("benchmarks:");
    expect(libSource).not.toContain("trainingPaces:");
    expect(libSource).not.toContain("faqs:");
    expect(libSource).not.toContain("metadata:");
  });

  it("produces canonical English-only metadata within SEO length limits for 4-00", () => {
    const cfg = MARATHON_TARGET_CONFIGS["4-00"];
    const targetCopy = enMessages.marathonTargetPace.targets["4-00"];
    const routePath = `/pace-charts/marathon/${cfg.slug}`;
    const siteUrl = "https://www.trainingload.ai";
    const seo = optimizeSeoText({
      locale: "en",
      context: "calculator",
      title: targetCopy.metadata.title,
      description: targetCopy.metadata.description,
    });

    expect(seo.title).toBe(
      "4-Hour Marathon Pace Chart — 9:09/mi & 5:41/km Splits & Band",
    );
    expect(seoDisplayUnits(seo.title)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.title.min,
    );
    expect(seoDisplayUnits(seo.title)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.title.max,
    );
    expect(seoDisplayUnits(seo.description)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(seoDisplayUnits(seo.description)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.description.max,
    );

    expect(robotsForPublicPath("en", routePath)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("ja", routePath)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("zh", routePath)).toMatchObject({
      index: false,
      follow: true,
    });
    expect(absoluteAlternatesForPath(siteUrl, routePath)).toEqual({
      en: "https://www.trainingload.ai/pace-charts/marathon/4-00",
      ja: "https://www.trainingload.ai/ja/pace-charts/marathon/4-00",
      "x-default": "https://www.trainingload.ai/pace-charts/marathon/4-00",
    });
  });

  it("emits FAQPage + BreadcrumbList schema and links from the parent /pace-charts/marathon target rows", () => {
    expect(pageSource).toContain("faqPageSchema");
    expect(pageSource).toContain("breadcrumbSchema");
    expect(pageSource).toContain("webApplicationSchema");
    expect(pageSource).toContain('lang !== "en"');

    const marathonRows = buildRaceChartRows("marathon");
    const twoFiftyFiveRow = marathonRows.find((r) => r.timeSec === 175 * 60);
    expect(twoFiftyFiveRow?.finishTime).toBe("2:55:00");
    const threeFortyFiveRow = marathonRows.find((r) => r.timeSec === 225 * 60);
    expect(threeFortyFiveRow?.finishTime).toBe("3:45:00");
    const fourHourRow = marathonRows.find((r) => r.timeSec === 240 * 60);
    expect(fourHourRow?.finishTime).toBe("4:00:00");
    expect(parentClientSource).toContain("getTargetPageHrefForParentRow");
    expect(parentClientSource).toContain("isEnglishOnlyIndexedPath");
  });

  it("renders /pace-charts/marathon/2-55 with canonical EN-only metadata, full mile & km SSR splits, single @graph JSON-LD, and bidirectional links", async () => {
    const targetCopy = enMessages.marathonTargetPace.targets["2-55"];
    const seo = optimizeSeoText({
      locale: "en",
      context: "calculator",
      title: targetCopy.metadata.title,
      description: targetCopy.metadata.description,
    });

    expect(seo.title).toBe(
      "2:55 Marathon Pace Chart — 6:40/mi & 4:09/km Splits & BQ",
    );
    expect(seo.description).toBe(
      "Run a 2:55 marathon (BQ Men 18–34) at 6:40.5/mile or 4:08.8/km (4:08/km for a 36s buffer). Full mile & km splits, negative split strategy & printable band.",
    );
    expect(seoDisplayUnits(seo.title)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.title.min,
    );
    expect(seoDisplayUnits(seo.title)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.title.max,
    );
    expect(seoDisplayUnits(seo.description)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(seoDisplayUnits(seo.description)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.description.max,
    );

    const meta = await generateMetadata({
      params: Promise.resolve({
        lang: "en",
        distance: "marathon",
        target: "2-55",
      }),
    });
    expect(meta.title).toBe(targetCopy.metadata.title);
    expect(meta.description).toBe(targetCopy.metadata.description);
    expect(meta.alternates?.canonical).toBe(
      "https://www.trainingload.ai/pace-charts/marathon/2-55",
    );
    expect(meta.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/pace-charts/marathon/2-55",
      "x-default": "https://www.trainingload.ai/pace-charts/marathon/2-55",
    });
    expect(meta.robots).toMatchObject({ index: true, follow: true });

    for (const nonEn of ["zh", "ja", "de"]) {
      const props = {
        params: Promise.resolve({
          lang: nonEn,
          distance: "marathon",
          target: "2-55",
        }),
      };
      await expect(Page(props)).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      await expect(generateMetadata(props)).resolves.toEqual({});
    }

    const element = await Page({
      params: Promise.resolve({
        lang: "en",
        distance: "marathon",
        target: "2-55",
      }),
    });
    const html = renderToStaticMarkup(element);

    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain("2:55 Marathon Pace Chart (Mile &amp; KM Splits)");

    const jsonLdMatches = [
      ...html.matchAll(
        /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,
      ),
    ];
    expect(jsonLdMatches).toHaveLength(1);
    const graph = JSON.parse(jsonLdMatches[0][1])["@graph"] as Array<
      Record<string, unknown>
    >;
    expect(graph.map((node) => node["@type"])).toEqual([
      "WebPage",
      "BreadcrumbList",
      "WebApplication",
      "FAQPage",
    ]);

    // Full 26.22 mi & 42.20 km SSR splits + key checkpoints, negative split & buffer
    expect(html).toContain("26.22 mi (Finish)");
    expect(html).toContain("42.20 km (Finish)");
    expect(html).toContain("6:40.5");
    expect(html).toContain("4:08.8");
    expect(html).toContain("20:44");
    expect(html).toContain("41:28");
    expect(html).toContain("1:02:13");
    expect(html).toContain("1:27:30");
    expect(html).toContain("1:43:41");
    expect(html).toContain("2:04:25");
    expect(html).toContain("2:25:10");
    expect(html).toContain("2:45:54");
    expect(html).toContain("2:55:00");
    expect(html).toContain("1:28:15");
    expect(html).toContain("1:26:35");
    expect(html).toContain("2:54:50");
    expect(html).toContain("2:54:24");

    // Bidirectional & related links (zero deferred 404 links)
    expect(html).toContain('href="/pace-charts/marathon"');
    expect(html).toContain('href="/pace-charts/marathon/3-00"');
    expect(html).toContain('href="/running-times/marathon"');
    expect(html).toContain('href="/vdot-calculator"');
    expect(html).toContain('href="/marathon-training-plan"');
    expect(html).toContain('href="/blog/running-electrolytes"');
    expect(html).toContain('href="/pace-band-generator"');
  });

  it("renders /pace-charts/marathon/3-25 with exact SEO metadata, 1:42:30 halfway, 3:25:21 rounding note, non-EN 404, and required links", async () => {
    const targetCopy = enMessages.marathonTargetPace.targets["3-25"];
    const meta = await generateMetadata({
      params: Promise.resolve({
        lang: "en",
        distance: "marathon",
        target: "3-25",
      }),
    });

    expect(meta.title).toBe(
      "3:25 Marathon Pace Chart – Mile & KM Splits and Pace Band",
    );
    expect(meta.description).toBe(
      "Run 3:25 with exact mile and kilometer splits, a 1:42:30 halfway target and a printable pace band. See how a 30-second buffer changes each split.",
    );
    expect(meta.alternates?.canonical).toBe(
      "https://www.trainingload.ai/pace-charts/marathon/3-25",
    );
    expect(meta.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/pace-charts/marathon/3-25",
      "x-default": "https://www.trainingload.ai/pace-charts/marathon/3-25",
    });

    for (const nonEn of ["zh", "ja", "de"]) {
      const props = {
        params: Promise.resolve({
          lang: nonEn,
          distance: "marathon",
          target: "3-25",
        }),
      };
      await expect(Page(props)).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      await expect(generateMetadata(props)).resolves.toEqual({});
    }

    const html = renderToStaticMarkup(
      await Page({
        params: Promise.resolve({
          lang: "en",
          distance: "marathon",
          target: "3-25",
        }),
      }),
    );
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain(">3:25 Marathon Pace Chart</h1>");
    expect(html).toContain("4:51.5/km");
    expect(html).toContain("7:49.1/mi");
    expect(html).toContain("1:42:30");
    expect(html).toContain("3:25:21");
    expect(html).toContain(
      'href="/pace-band-generator?distance=marathon&amp;time=3%3A25%3A00',
    );
    expect(html).toContain('href="/race-time-predictor"');
    expect(html).toContain('href="/marathon-training-plan"');
    expect(html).toContain('href="/pace-charts/marathon/3-00"');
    expect(html).toContain('href="/pace-charts/marathon/3-30"');
    expect(html).toContain('href="/pace-charts/marathon/3-45"');
    expect(html).toContain('href="/pace-charts/marathon"');
    expect(targetCopy.faqs).toHaveLength(5);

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
    for (const [index, expectedFaq] of targetCopy.faqs.entries()) {
      const entry = mainEntity[index];
      expect(entry).toEqual({
        "@type": "Question",
        name: expectedFaq.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: expectedFaq.answer,
        },
      });
      expect(entry).not.toHaveProperty("question");
      expect(entry).not.toHaveProperty("answer");
    }
  });

  it("renders /pace-charts/marathon/3-45 with canonical EN-only metadata, full mile & km SSR splits, single @graph JSON-LD, and bidirectional links", async () => {
    const targetCopy = enMessages.marathonTargetPace.targets["3-45"];
    const seo = optimizeSeoText({
      locale: "en",
      context: "calculator",
      title: targetCopy.metadata.title,
      description: targetCopy.metadata.description,
    });

    expect(seo.title).toBe(
      "3:45 Marathon Pace Chart — 8:35/mi & 5:20/km Splits & Band",
    );
    expect(seo.description).toBe(
      "Run a 3:45 marathon at 8:35/mile or 5:20/km (5:19/km for a sub-3:45 cushion). View full mile & km splits, negative split strategy, VDOT paces & printable band.",
    );
    expect(seoDisplayUnits(seo.title)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.title.min,
    );
    expect(seoDisplayUnits(seo.title)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.title.max,
    );
    expect(seoDisplayUnits(seo.description)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(seoDisplayUnits(seo.description)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.description.max,
    );

    const meta = await generateMetadata({
      params: Promise.resolve({
        lang: "en",
        distance: "marathon",
        target: "3-45",
      }),
    });
    expect(meta.title).toBe(targetCopy.metadata.title);
    expect(meta.description).toBe(targetCopy.metadata.description);
    expect(meta.alternates?.canonical).toBe(
      "https://www.trainingload.ai/pace-charts/marathon/3-45",
    );
    expect(meta.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/pace-charts/marathon/3-45",
      "x-default": "https://www.trainingload.ai/pace-charts/marathon/3-45",
    });
    expect(meta.robots).toMatchObject({ index: true, follow: true });

    for (const nonEn of ["zh", "ja", "de"]) {
      const props = {
        params: Promise.resolve({
          lang: nonEn,
          distance: "marathon",
          target: "3-45",
        }),
      };
      await expect(Page(props)).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      await expect(generateMetadata(props)).resolves.toEqual({});
    }

    const element = await Page({
      params: Promise.resolve({
        lang: "en",
        distance: "marathon",
        target: "3-45",
      }),
    });
    const html = renderToStaticMarkup(element);

    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain("3:45 Marathon Pace Chart (Mile &amp; KM Splits)");

    const jsonLdMatches = [
      ...html.matchAll(
        /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,
      ),
    ];
    expect(jsonLdMatches).toHaveLength(1);
    const graph = JSON.parse(jsonLdMatches[0][1])["@graph"] as Array<
      Record<string, unknown>
    >;
    expect(graph.map((node) => node["@type"])).toEqual([
      "WebPage",
      "BreadcrumbList",
      "WebApplication",
      "FAQPage",
    ]);

    // Full 26.2 mi & 42.2 km SSR splits + key checkpoints
    expect(html).toContain("26.22 mi (Finish)");
    expect(html).toContain("42.20 km (Finish)");
    expect(html).toContain("26:40");
    expect(html).toContain("53:19");
    expect(html).toContain("1:19:59");
    expect(html).toContain("1:52:30");
    expect(html).toContain("2:39:58");
    expect(html).toContain("3:06:38");
    expect(html).toContain("3:33:18");
    expect(html).toContain("3:45:00");
    expect(html).toContain("1:53:30");
    expect(html).toContain("1:51:20");
    expect(html).toContain("3:44:20");

    // Bidirectional & related links (including live /blog/running-electrolytes hydration guide)
    expect(html).toContain('href="/pace-charts/marathon"');
    expect(html).toContain('href="/pace-charts/marathon/3-30"');
    expect(html).toContain('href="/pace-charts/marathon/4-00"');
    expect(html).toContain('href="/pace-charts/half-marathon/1-45"');
    expect(html).toContain('href="/running-times/marathon"');
    expect(html).toContain('href="/vdot-calculator"');
    expect(html).toContain('href="/marathon-training-plan"');
    expect(html).toContain('href="/blog/running-electrolytes"');
  });

  it("renders Batch 7 target pace pages (marathon 4-30 & 3-15, half-marathon 1-30 & 1-40) with verbatim TDK, exact checkpoints, 5-question FAQPage JSON-LD, and strict 404 on JA and all other non-EN locales", async () => {
    const cases = [
      {
        distance: "marathon",
        target: "4-30",
        title: "4:30 Marathon Pace Chart: 6:24/km & 10:18/mi | TrainingLoad.ai",
        description:
          "Run a 4:30 marathon at 6:24/km (10:18/mi). Full km & mile split chart, 5K checkpoints, negative-split strategy, and printable pace band—free.",
        tokens: ["6:24", "10:18", "32:00", "1:03:59", "2:15:00", "3:11:58", "4:30:00"],
      },
      {
        distance: "marathon",
        target: "3-15",
        title: "3:15 Marathon Pace Chart: 4:37/km & 7:26/mi | TrainingLoad.ai",
        description:
          "Hit a 3:15 marathon at 4:37/km (7:26/mi). Complete km & mile splits, halfway 1:37:30 checkpoint, even vs negative split options, and free pace band.",
        tokens: ["4:37", "7:26", "23:06", "46:13", "1:37:30", "2:18:39", "3:15:00"],
      },
      {
        distance: "half-marathon",
        target: "1-30",
        title: "1:30 Half Marathon Pace: 4:16/km & 6:52/mi | TrainingLoad.ai",
        description:
          "Break 1:30 in the half marathon at 4:16/km (6:52/mi). Full km & mile split table, 5K/10K/15K checkpoints, negative-split pacing, and printable pace band.",
        tokens: ["4:16", "6:52", "21:20", "42:40", "1:03:59", "1:30:00"],
      },
      {
        distance: "half-marathon",
        target: "1-40",
        title: "1:40 Half Marathon Pace: 4:44/km & 7:38/mi | TrainingLoad.ai",
        description:
          "Run a 1:40 half marathon at 4:44/km (7:38/mi). Exact km & mile splits, 5K/10K/15K checkpoints, even & negative split options, and free printable pace band.",
        tokens: ["4:44", "7:38", "23:42", "47:24", "1:11:06", "1:40:00"],
      },
    ] as const;

    for (const c of cases) {
      const canonical = `https://www.trainingload.ai/pace-charts/${c.distance}/${c.target}`;
      const meta = await generateMetadata({
        params: Promise.resolve({
          lang: "en",
          distance: c.distance,
          target: c.target,
        }),
      });
      expect(meta.title).toBe(c.title);
      expect(meta.description).toBe(c.description);
      expect(meta.alternates?.canonical).toBe(canonical);
      expect(meta.alternates?.languages).toEqual({
        en: canonical,
        "x-default": canonical,
      });

      for (const blocked of ["ja", "zh", "zh-hant", "de", "es", "fr", "it", "ko", "pt-BR"]) {
        const props = {
          params: Promise.resolve({
            lang: blocked,
            distance: c.distance,
            target: c.target,
          }),
        };
        await expect(Page(props)).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
        await expect(generateMetadata(props)).resolves.toEqual({});
      }

      const html = renderToStaticMarkup(
        await Page({
          params: Promise.resolve({
            lang: "en",
            distance: c.distance,
            target: c.target,
          }),
        }),
      );
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      for (const token of c.tokens) {
        expect(html).toContain(token);
      }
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
      expect(faqNode?.mainEntity).toHaveLength(5);
    }
  });

  it("renders /pace-charts/marathon/4-00 with reciprocal cross-link to /pace-charts/half-marathon/2-00", async () => {
    const element = await Page({
      params: Promise.resolve({
        lang: "en",
        distance: "marathon",
        target: "4-00",
      }),
    });
    const html = renderToStaticMarkup(element);

    expect(html).toContain(enMessages.marathonTargetPace.targets["4-00"].h1);
    expect(html).toContain('href="/pace-charts/marathon/3-45"');
    expect(html).toContain('href="/pace-charts/half-marathon/2-00"');
    expect(html).toContain('href="/running-times/marathon"');
  });
});

describe("pace-charts/[distance]/[target] route (/pace-charts/half-marathon/2-00)", () => {
  it("exports static params for marathon (2-55, 3-00, 3-30, 3-45, 4-00) and half-marathon (1-45, 2-00) targets", () => {
    const params = generateStaticParams();
    expect(params).toContainEqual({
      distance: "half-marathon",
      target: "1-45",
    });
    expect(params).toContainEqual({
      distance: "half-marathon",
      target: "2-00",
    });
    expect(params).toContainEqual({ distance: "marathon", target: "2-55" });
    expect(params).toContainEqual({ distance: "marathon", target: "3-00" });
    expect(params).toContainEqual({ distance: "marathon", target: "3-30" });
    expect(params).toContainEqual({ distance: "marathon", target: "3-45" });
    expect(params).toContainEqual({ distance: "marathon", target: "4-00" });
  });

  it("generates English-only canonical metadata from packages/messages/docs/en.json", async () => {
    const meta = await generateMetadata({
      params: Promise.resolve({
        lang: "en",
        distance: "half-marathon",
        target: "2-00",
      }),
    });

    expect(meta.title).toBe(enMessages.paceChartHalfMarathon200.metadata.title);
    expect(meta.description).toBe(
      enMessages.paceChartHalfMarathon200.metadata.description,
    );
    expect(meta.openGraph?.title).toBe(
      enMessages.paceChartHalfMarathon200.metadata.openGraph.title,
    );
    expect(meta.openGraph?.description).toBe(
      enMessages.paceChartHalfMarathon200.metadata.openGraph.description,
    );
    expect(meta.alternates?.canonical).toBe(
      "https://www.trainingload.ai/pace-charts/half-marathon/2-00",
    );
    expect(Object.keys(meta.alternates?.languages ?? {})).toEqual([
      "en",
      "x-default",
    ]);
    expect(meta.robots).toMatchObject({
      index: true,
      follow: true,
      googleBot: { index: true, follow: true },
    });
  });

  it.each([
    { lang: "zh", distance: "half-marathon", target: "1-45" },
    { lang: "ja", distance: "half-marathon", target: "1-45" },
    { lang: "de", distance: "half-marathon", target: "1-45" },
    { lang: "zh", distance: "half-marathon", target: "2-00" },
    { lang: "de", distance: "half-marathon", target: "2-00" },
    { lang: "en", distance: "half-marathon", target: "unknown" },
    { lang: "en", distance: "half-marathon", target: "constructor" },
    { lang: "en", distance: "half-marathon", target: "__proto__" },
    { lang: "en", distance: "5k", target: "20-00" },
    { lang: "en", distance: "toString", target: "2-00" },
  ])(
    "returns not found and empty metadata for invalid params %o",
    async (params) => {
      const props = { params: Promise.resolve(params) };
      await expect(Page(props)).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      await expect(generateMetadata(props)).resolves.toEqual({});
    },
  );

  it("renders SSR splits, a single schema graph with BreadcrumbList, and verified cross-links for half-marathon/2-00", async () => {
    const element = await Page({
      params: Promise.resolve({
        lang: "en",
        distance: "half-marathon",
        target: "2-00",
      }),
    });
    const html = renderToStaticMarkup(element);

    // Single H1 matching en.json and zero uninterpolated placeholders
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain(enMessages.paceChartHalfMarathon200.page.title);
    expect(html).not.toMatch(
      /\{(shortLabel|bandLabel|unitName|strategyLabel|finishTime|avgPaceLabel|speedMph|speedKph|vdot|step|pace|time|first|second|distance)\}/,
    );

    // Single JSON-LD script with BreadcrumbList + FAQPage
    const jsonLdMatches = html.match(
      /<script type="application\/ld\+json">[\s\S]*?<\/script>/g,
    );
    expect(jsonLdMatches).toHaveLength(1);
    expect(html).toContain('"@type":"BreadcrumbList"');
    expect(html).toContain('"@type":"FAQPage"');
    expect(html).toContain("What pace is a 2 hour half marathon?");
    expect(html).toContain("What pace is a sub-2 hour half marathon?");

    // Verified cross-links (including live /pace-charts/marathon/4-00 & sibling 1-45)
    expect(html).toContain('href="/pace-charts/half-marathon"');
    expect(html).toContain('href="/pace-charts/half-marathon/1-45"');
    expect(html).toContain("2:00 Half Marathon");
    expect(html).toContain('href="/pace-charts/marathon/4-00"');
    expect(html).toContain('href="/half-marathon-training-plan"');
    expect(html).toContain('href="/vdot-calculator"');
    expect(html).toContain('href="/running-pace-calculator"');
    expect(html).toContain('href="/race-time-predictor"');
    expect(html).toContain('href="/pace-charts/marathon"');
    expect(html).toContain('href="/running-times/half-marathon"');
    expect(html).toContain('href="/blog/what-to-eat-before-running"');

    // SSR full 13.1 mi & 21.1 km splits + key checkpoints + Sub-2 Half pace band
    expect(html).toContain("13.11 mi (Finish)");
    expect(html).toContain("21.10 km (Finish)");
    expect(html).toContain("28:26");
    expect(html).toContain("56:53");
    expect(html).toContain("1:25:19");
    expect(html).toContain("1:53:45");
    expect(html).toContain("57:30");
    expect(html).toContain("1:59:59");
    expect(html).toContain("1:59:33");
    expect(html).toContain("Sub-2 Half");
  });

  it("renders /pace-charts/half-marathon/1-45 with EN-only metadata, full mile & km SSR splits, single @graph JSON-LD, and bidirectional links", async () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(
      "/pace-charts/half-marathon/1-45",
    );

    const meta = await generateMetadata({
      params: Promise.resolve({
        lang: "en",
        distance: "half-marathon",
        target: "1-45",
      }),
    });

    expect(meta.title).toBe(enMessages.paceChartHalfMarathon145.metadata.title);
    expect(meta.description).toBe(
      enMessages.paceChartHalfMarathon145.metadata.description,
    );
    expect(meta.openGraph?.title).toBe(
      enMessages.paceChartHalfMarathon145.metadata.openGraph.title,
    );
    expect(meta.openGraph?.description).toBe(
      enMessages.paceChartHalfMarathon145.metadata.openGraph.description,
    );
    expect(meta.alternates?.canonical).toBe(
      "https://www.trainingload.ai/pace-charts/half-marathon/1-45",
    );
    expect(meta.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/pace-charts/half-marathon/1-45",
      "x-default": "https://www.trainingload.ai/pace-charts/half-marathon/1-45",
    });
    expect(meta.robots).toMatchObject({
      index: true,
      follow: true,
      googleBot: { index: true, follow: true },
    });

    const element = await Page({
      params: Promise.resolve({
        lang: "en",
        distance: "half-marathon",
        target: "1-45",
      }),
    });
    const html = renderToStaticMarkup(element);

    // Single H1 matching en.json and zero uninterpolated placeholders
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain("1:45 Half Marathon Pace Chart (Mile &amp; KM Splits)");
    expect(html).not.toMatch(
      /\{(shortLabel|bandLabel|unitName|strategyLabel|finishTime|avgPaceLabel|speedMph|speedKph|vdot|step|pace|time|first|second|distance)\}/,
    );

    // Single @graph JSON-LD with WebPage, BreadcrumbList, WebApplication, FAQPage (5 Q&As)
    const jsonLdMatches = [
      ...html.matchAll(
        /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,
      ),
    ];
    expect(jsonLdMatches).toHaveLength(1);
    const graph = JSON.parse(jsonLdMatches[0][1])["@graph"] as Array<
      Record<string, unknown>
    >;
    expect(graph.map((node) => node["@type"])).toEqual([
      "WebPage",
      "BreadcrumbList",
      "WebApplication",
      "FAQPage",
    ]);
    const faqNode = graph.find((node) => node["@type"] === "FAQPage");
    expect(faqNode?.mainEntity).toHaveLength(5);
    for (const entry of faqNode?.mainEntity as Array<Record<string, unknown>>) {
      expect(entry["@type"]).toBe("Question");
      expect(typeof entry.name).toBe("string");
      expect(entry.acceptedAnswer).toMatchObject({ "@type": "Answer" });
      expect(entry).not.toHaveProperty("question");
      expect(entry).not.toHaveProperty("answer");
    }

    // Full 13.11 mi & 21.10 km splits, checkpoints, negative split, GPS buffer, and 1:45 Half pace band
    expect(html).toContain("13.11 mi (Finish)");
    expect(html).toContain("21.10 km (Finish)");
    expect(html).toContain("8:00.6");
    expect(html).toContain("4:58.6");
    expect(html).toContain("24:53");
    expect(html).toContain("49:46");
    expect(html).toContain("1:14:39");
    expect(html).toContain("1:39:32");
    expect(html).toContain("1:45:00");
    expect(html).toContain("50:15");
    expect(html).toContain("54:35");
    expect(html).toContain("1:44:50");
    expect(html).toContain("1:44:47");
    expect(html).toContain("1:45 Half");

    // Bidirectional & related links
    expect(html).toContain('href="/pace-charts/half-marathon"');
    expect(html).toContain('href="/pace-charts/half-marathon/2-00"');
    expect(html).toContain('href="/running-times/half-marathon"');
    expect(html).toContain('href="/pace-charts/marathon/3-45"');
    expect(html).toContain('href="/half-marathon-training-plan"');
    expect(html).toContain('href="/vdot-calculator"');
    expect(html).toContain('href="/running-pace-calculator"');
    expect(html).toContain('href="/race-time-predictor"');
    expect(html).toContain('href="/pace-charts/marathon"');
    expect(html).toContain('href="/blog/what-to-eat-before-running"');
  });

  it("continues rendering existing marathon/3-00 page without regression", async () => {
    const element = await Page({
      params: Promise.resolve({
        lang: "en",
        distance: "marathon",
        target: "3-00",
      }),
    });
    const html = renderToStaticMarkup(element);

    expect(html).toContain("Sub-3 Hour Marathon Pace Chart (2:59:59)");
    expect(html).toContain("26.22 mi (Finish)");
    expect(html).toContain('href="/pace-charts/marathon/2-55"');
    expect(html).toContain('href="/pace-charts/marathon/3-30"');
  });

  it.each([
    {
      slug: "4-00" as const,
      expectedTitle:
        "サブ4（4時間切り）ペース表｜キロ5分41秒の5km通過タイム・配分",
      expectedDesc:
        "フルマラソンでサブ4（4時間切り）を達成するための1km・5km通過タイム早見表。正確な必要ペースは5:41.3/km。5:42/kmで走ると31秒オーバーする落とし穴や、30秒マージン（3:59:30）のラップ配分・保存用ペース表を収録。",
      expectedH1: "サブ4 ペース表（4時間切り・5km＆1km通過タイム）",
      expectedBreadcrumb: "サブ4（4時間切り）",
      expectedNumbers: [
        "5:41.3",
        "5:40.6",
        "28:26",
        "28:23",
        "2:00:00",
        "1:59:45",
        "2:50:38",
        "2:50:17",
        "4:00:00",
        "3:59:30",
        "4:00:31",
      ],
    },
    {
      slug: "3-30" as const,
      expectedTitle:
        "サブ3.5 ペース表｜キロ4分58秒の5km通過タイム・ペース配分",
      expectedDesc:
        "フルマラソンでサブ3.5（3時間30分切り）を狙うための1km・5km通過タイム早見表。キロ5分ちょうどでは3:30:59と59秒オーバーするため、正確な4:58.6/kmと30秒マージン（3:29:30）のラップ配分・印刷用ペース表を確認できます。",
      expectedH1: "サブ3.5 ペース表（3時間30分切り・5km＆1km通過タイム）",
      expectedBreadcrumb: "サブ3.5",
      expectedNumbers: [
        "4:58.6",
        "4:57.9",
        "24:53",
        "24:50",
        "1:45:00",
        "1:44:45",
        "2:29:18",
        "2:28:57",
        "3:30:00",
        "3:29:30",
        "3:30:59",
        "3:30:16",
      ],
    },
    {
      slug: "3-00" as const,
      expectedTitle:
        "サブ3（サブスリー）ペース表｜キロ4分15秒の5km通過タイム・配分",
      expectedDesc:
        "フルマラソンでサブ3（3時間切り）を達成するための1km・5km通過タイム早見表。正確な平均ペースは4:16.0/km（4:16/km固定では2秒オーバー）。4:15/km基準・30秒マージン（2:59:30）のラップ表とペース配分を収録。",
      expectedH1: "サブ3 ペース表（3時間切り・5km＆1km通過タイム）",
      expectedBreadcrumb: "サブ3",
      expectedNumbers: [
        "4:16.0",
        "4:15.2",
        "21:20",
        "21:16",
        "1:30:00",
        "1:29:45",
        "2:07:59",
        "2:07:37",
        "3:00:00",
        "2:59:30",
        "3:00:02",
      ],
    },
  ])(
    "renders /ja/pace-charts/marathon/$slug with strict bilingual isolation, exact JA TDK, anti-cannibalization guard, standard FAQPage JSON-LD, math truth table, and zero 404 links",
    async ({
      slug,
      expectedTitle,
      expectedDesc,
      expectedH1,
      expectedBreadcrumb,
      expectedNumbers,
    }) => {
      const forbidden = /(?:計算機?|ラップ計算|タイム予測|予想タイム|換算)/;
      const meta = await generateMetadata({
        params: Promise.resolve({ lang: "ja", distance: "marathon", target: slug }),
      });

      expect(meta.title).toBe(expectedTitle);
      expect(meta.description).toBe(expectedDesc);
      expect(String(meta.title)).not.toMatch(forbidden);
      expect(meta.alternates?.canonical).toBe(
        `https://www.trainingload.ai/ja/pace-charts/marathon/${slug}`,
      );
      expect(meta.alternates?.languages).toEqual({
        en: `https://www.trainingload.ai/pace-charts/marathon/${slug}`,
        ja: `https://www.trainingload.ai/ja/pace-charts/marathon/${slug}`,
        "x-default": `https://www.trainingload.ai/pace-charts/marathon/${slug}`,
      });
      expect(meta.robots).toMatchObject({ index: true, follow: true });

      // All 8 other locales return 404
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
          params: Promise.resolve({
            lang: blocked,
            distance: "marathon",
            target: slug,
          }),
        };
        await expect(Page(props)).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
        await expect(generateMetadata(props)).resolves.toEqual({});
      }

      const element = await Page({
        params: Promise.resolve({ lang: "ja", distance: "marathon", target: slug }),
      });
      const html = renderToStaticMarkup(element);
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      const h1 = (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? "").replace(
        /<[^>]+>/g,
        "",
      );
      expect(h1).toBe(expectedH1.replace(/&/g, "&amp;"));
      expect(h1).not.toMatch(forbidden);
      expect(html).not.toContain("<select");

      for (const token of expectedNumbers) {
        expect(html).toContain(token);
      }

      // Zero 404 links
      expect(html).not.toContain('href="/ja/pace-charts"');
      expect(html).not.toContain("/ja/pace-charts/marathon/2-55");
      expect(html).not.toContain("/ja/pace-charts/marathon/3-25");
      expect(html).not.toContain("/ja/pace-charts/marathon/3-45");
      expect(html).not.toContain("/ja/pace-band-generator");

      expect(html).not.toContain('aria-label="パンくずリスト"');

      // Valid live links
      expect(html).toContain('href="/ja/pace-charts/marathon"');
      expect(html).toContain('href="/ja/running-pace-calculator"');
      expect(html).toContain('href="/ja/race-time-predictor"');
      expect(html).toContain('href="/ja/marathon-training-plan"');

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
          name: "フルマラソン ペース表",
          item: "https://www.trainingload.ai/ja/pace-charts/marathon",
        },
        {
          "@type": "ListItem",
          position: 3,
          name: expectedBreadcrumb,
          item: `https://www.trainingload.ai/ja/pace-charts/marathon/${slug}`,
        },
      ]);
    },
  );
});

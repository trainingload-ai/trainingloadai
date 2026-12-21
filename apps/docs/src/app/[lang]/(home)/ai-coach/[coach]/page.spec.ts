import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AI_COACH_SPORT_PLATFORMS,
  aiCoachSlugs,
  resolveCoachScreenshotLocale,
  type AiCoachPage,
  type AiCoachPageLabels,
} from "@/lib/ai-coach-pages";
import { robotsForPublicPath } from "@/lib/locale-url";
import {
  breadcrumbSchema,
  faqPageSchema,
  normalizeSchemaFaqItems,
  schemaGraph,
  schemaId,
  webApplicationSchema,
  webPageSchema,
} from "@/lib/seo-schema";

const DOCS_ROOT = path.resolve(process.cwd());
const MESSAGES_DIR = path.resolve(DOCS_ROOT, "../../packages/messages/docs");
const PUBLIC_DIR = path.join(DOCS_ROOT, "public");

const PAGE_SOURCE = fs.readFileSync(
  path.join(DOCS_ROOT, "src/app/[lang]/(home)/ai-coach/[coach]/page.tsx"),
  "utf8",
);
const HERO_CARD_SOURCE = fs.readFileSync(
  path.join(DOCS_ROOT, "src/components/ai-coach-sport/AiCoachHeroCard.tsx"),
  "utf8",
);
const SHOWCASE_SOURCE = fs.readFileSync(
  path.join(
    DOCS_ROOT,
    "src/components/ai-coach-sport/AiCoachProductShowcase.tsx",
  ),
  "utf8",
);

const ALL_LOCALES = [
  "en",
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

const INDEXED_LOCALES = ["en", "zh", "zh-hant", "ja"] as const;
const NOINDEX_LOCALES = ["de", "es", "fr", "it", "ko", "pt-BR"] as const;

function readAiCoachLocale(locale: string): {
  labels: AiCoachPageLabels;
  pages: Record<(typeof aiCoachSlugs)[number], AiCoachPage>;
} {
  const filePath = path.join(MESSAGES_DIR, `${locale}.json`);
  const json = JSON.parse(fs.readFileSync(filePath, "utf8")) as {
    aiCoachPages: {
      labels: AiCoachPageLabels;
      pages: Record<(typeof aiCoachSlugs)[number], AiCoachPage>;
    };
  };
  return json.aiCoachPages;
}

describe("/[lang]/ai-coach/[coach] 5-screen specialist contract", () => {
  it("matches exact Core-4 TDK and minimalist H1 specifications", () => {
    const en = readAiCoachLocale("en").pages;
    const zh = readAiCoachLocale("zh").pages;
    const zhHant = readAiCoachLocale("zh-hant").pages;
    const ja = readAiCoachLocale("ja").pages;

    // Running Coach
    expect(en["running-coach"].metaTitle).toBe(
      "AI Running Coach for Load, Pace & Plans | TrainingLoad.ai",
    );
    expect(en["running-coach"].metaDescription).toBe(
      "Train with an AI running coach that reads your real CTL/ATL/TSB load, pace, heart-rate drift, and calendar—proposing human-confirmed workouts to your watch.",
    );
    expect(en["running-coach"].title).toBe(
      "An AI running coach built on load",
    );
    expect(zh["running-coach"].metaTitle).toBe(
      "跑步智能教练：基于真实负荷与配速动态调表 | TrainingLoad.ai",
    );
    expect(zh["running-coach"].title).toBe("读懂真实负荷的跑步智能教练");
    expect(zhHant["running-coach"].title).toBe("讀懂真實負荷的跑步智能教練");
    expect(ja["running-coach"].metaTitle).toBe(
      "負荷とペースに基づく AI ランニングコーチ | TrainingLoad.ai",
    );
    expect(ja["running-coach"].title).toBe(
      "リアルな負荷を読む AI ランニングコーチ",
    );

    // Cycling Coach
    expect(en["cycling-coach"].metaTitle).toBe(
      "AI Cycling Coach for FTP, Power & Load | TrainingLoad.ai",
    );
    expect(en["cycling-coach"].metaDescription).toBe(
      "Train with an AI cycling coach that tracks FTP, power zones, TSS, and CTL/ATL/TSB fatigue—proposing confirmed structured workouts for Garmin, Wahoo & Intervals.icu.",
    );
    expect(en["cycling-coach"].title).toBe(
      "An AI cycling coach built on power",
    );
    expect(zh["cycling-coach"].metaTitle).toBe(
      "骑行智能教练：基于 FTP、功率区间与负荷调表 | TrainingLoad.ai",
    );
    expect(zh["cycling-coach"].title).toBe("读懂真实功率的骑行智能教练");
    expect(zhHant["cycling-coach"].title).toBe("讀懂真實功率的騎行智能教練");
    expect(ja["cycling-coach"].metaTitle).toBe(
      "FTP・パワー・負荷対応の AI サイクリングコーチ | TrainingLoad.ai",
    );
    expect(ja["cycling-coach"].title).toBe(
      "リアルなパワーを読む AI サイクリングコーチ",
    );
  });

  it("enforces brand casing, zero forbidden terms, 1:1 telemetry numbers, and 5-question FAQs across all 10 locales", () => {
    const forbidden =
      /\b(Hub|MCP\s*Hub|TrainingLoad\.ai\s*Hub|MCP\s*v4|v4|Beta)\b|中枢|中樞/i;

    for (const locale of ALL_LOCALES) {
      const { labels, pages } = readAiCoachLocale(locale);
      const serialized = JSON.stringify({ labels, pages });

      expect(serialized, `lowercase brand in ${locale}`).not.toContain(
        "Trainingload.ai",
      );
      expect(serialized, `forbidden token in ${locale}`).not.toMatch(forbidden);
      expect(serialized, `green-dot bullet in ${locale}`).not.toContain("●");

      for (const slug of aiCoachSlugs) {
        const page = pages[slug];
        expect(page.slug).toBe(slug);
        expect("platformsNote" in page).toBe(false);
        expect(page.bentoItems).toHaveLength(3);
        expect(page.heroCard.telemetry).toHaveLength(4);
        expect(page.faq).toHaveLength(5);
        expect(page.relatedLinks.length).toBeGreaterThanOrEqual(3);

        const { workout } = page.heroCard;
        if (slug === "running-coach") {
          expect(workout.endurance).toMatch(/Z2.*45/);
          expect(workout.intervals).toMatch(/4×8.*Z4/);
          expect(workout.longRun).toBe("26 km");
          expect(page.heroCard.coachReply).toContain("68");
          expect(page.heroCard.coachReply).toContain("74");
          expect(page.heroCard.coachReply).toContain("−6");
          expect(page.heroCard.coachReply).toContain("4:05/km");
          expect(page.heroCard.previewSummary).toContain("Garmin");
        } else {
          expect(workout.endurance).toMatch(/Z2.*60.*185 W/);
          expect(workout.intervals).toMatch(/3×20.*261 W/);
          expect(workout.longRun).toBeUndefined();
          expect(page.heroCard.coachReply).toContain("86");
          expect(page.heroCard.coachReply).toContain("74");
          expect(page.heroCard.coachReply).toContain("−12");
          expect(page.heroCard.coachReply).toContain("261 W");
          expect(page.heroCard.coachReply).toContain("185 W");
          expect(page.heroCard.previewSummary).toContain("Wahoo");
        }

        // Verify JSON-LD builds cleanly with 0 errors and 5 FAQ questions
        const pageUrl = `https://www.trainingload.ai/ai-coach/${slug}`;
        const faqItems = normalizeSchemaFaqItems(
          page.faq.map(([question, answer]) => ({ question, answer })),
        );
        expect(faqItems).toHaveLength(5);
        const graph = schemaGraph([
          webApplicationSchema({
            id: schemaId(pageUrl, "application"),
            url: `https://app.trainingload.ai/${locale}/ai-coach`,
            name: "TrainingLoad.ai",
            description: page.metaDescription,
            applicationCategory: "HealthApplication",
            featureList: page.bentoItems.map((item) => item.title),
          }),
          webPageSchema({
            id: schemaId(pageUrl, "webpage"),
            url: pageUrl,
            name: page.metaTitle.replace(/\s*\|\s*TrainingLoad\.ai$/, ""),
            description: page.metaDescription,
            lang: locale,
          }),
          breadcrumbSchema({
            id: schemaId(pageUrl, "breadcrumb"),
            items: [
              { name: labels.home, item: "https://www.trainingload.ai/" },
              {
                name: labels.aiCoach,
                item: "https://www.trainingload.ai/ai-coach",
              },
              { name: page.sport, item: pageUrl },
            ],
          }),
          faqPageSchema({
            id: schemaId(pageUrl, "faq"),
            mainEntity: faqItems,
          }),
        ]);
        expect(graph["@graph"]).toHaveLength(4);
      }
    }
  });

  it("preserves Core-4 index and 6-locale noindex policy", () => {
    for (const slug of aiCoachSlugs) {
      const routePath = `/ai-coach/${slug}`;
      for (const locale of INDEXED_LOCALES) {
        const robots = robotsForPublicPath(locale, routePath) as {
          index?: boolean;
        };
        expect(robots.index, `${locale} ${routePath}`).toBe(true);
      }
      for (const locale of NOINDEX_LOCALES) {
        const robots = robotsForPublicPath(locale, routePath) as {
          index?: boolean;
        };
        expect(robots.index, `${locale} ${routePath}`).toBe(false);
      }
    }
  });

  it("verifies real dark/light product screenshots exist on disk for all resolved locales", () => {
    const resolvedLocales = new Set(
      ALL_LOCALES.map((locale) => resolveCoachScreenshotLocale(locale)),
    );
    expect([...resolvedLocales].sort()).toEqual(["en", "ja", "zh", "zh-hant"]);

    for (const locale of resolvedLocales) {
      for (const asset of [
        `5k-training-plan/web-coach-v2-${locale}.png`,
        `5k-training-plan/web-coach-dark-v2-${locale}.png`,
        `5k-training-plan/web-calendar-v2-${locale}.png`,
        `5k-training-plan/web-calendar-dark-v2-${locale}.png`,
      ]) {
        expect(fs.existsSync(path.join(PUBLIC_DIR, asset)), asset).toBe(true);
      }
    }
  });

  it("enforces architectural and visual guardrails in page & component source", () => {
    expect((PAGE_SOURCE.match(/<h1\b/g) ?? []).length).toBe(1);
    expect(PAGE_SOURCE).toContain("robotsForPublicPath");
    expect(PAGE_SOURCE).toContain("setRequestLocale(lang)");
    expect(PAGE_SOURCE).toContain("generateStaticParams");
    expect(PAGE_SOURCE).toContain("normalizeSchemaFaqItems");
    expect(PAGE_SOURCE).toContain("breadcrumbSchema");
    expect(PAGE_SOURCE).toContain("faqPageSchema");
    expect(PAGE_SOURCE).not.toContain("Trainingload.ai");
    expect(PAGE_SOURCE).not.toContain("●");
    expect(PAGE_SOURCE).not.toMatch(/<select\b/);
    expect(PAGE_SOURCE).not.toMatch(/bg-emerald|rounded-full\s+bg-brand/);
    expect(PAGE_SOURCE).not.toMatch(
      /<summary[\s\S]*?<h[1-6]\b[\s\S]*?<\/summary>/,
    );

    expect(PAGE_SOURCE).not.toContain("platformsNote");
    expect(HERO_CARD_SOURCE).not.toContain("●");
    expect(HERO_CARD_SOURCE).not.toMatch(/<select\b/);
    expect(SHOWCASE_SOURCE).toContain('useState<SurfaceView>("calendar")');
    expect(SHOWCASE_SOURCE.indexOf('id: "calendar"')).toBeGreaterThan(-1);
    expect(SHOWCASE_SOURCE.indexOf('id: "coach"')).toBeGreaterThan(
      SHOWCASE_SOURCE.indexOf('id: "calendar"'),
    );
    expect(SHOWCASE_SOURCE).toContain("<Image");
    expect(SHOWCASE_SOURCE).toContain("dark:hidden");
    expect(SHOWCASE_SOURCE).toContain("hidden h-auto w-full dark:block");

    expect(AI_COACH_SPORT_PLATFORMS["running-coach"].map((p) => p.id)).toEqual([
      "garmin",
      "strava",
      "appleHealth",
      "coros",
      "intervals",
      "suunto",
      "polar",
    ]);
    expect(AI_COACH_SPORT_PLATFORMS["cycling-coach"].map((p) => p.id)).toEqual([
      "garmin",
      "wahoo",
      "intervals",
      "strava",
      "appleHealth",
      "coros",
      "suunto",
      "polar",
    ]);
  });
});

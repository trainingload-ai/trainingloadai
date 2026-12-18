import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  FEATURES_AI_COACH_PILLAR_IDS,
  FEATURES_ANCHORS,
  FEATURES_AUTO_PUSH_PLATFORMS,
  FEATURES_DEEP_ANALYTICS_PAGES,
  FEATURES_MCP_CLIENTS,
  FEATURES_MCP_FACTS,
  FEATURES_SCREENSHOT_CAPTURES,
  FEATURES_SPOTLIGHT_TOOLS,
} from "@/lib/features-overview";
import { resolveDocsScreenshot } from "@/lib/docs-screenshot";

const DOCS_ROOT = path.resolve(__dirname, "../../../../..");
const MESSAGES_DIR = path.resolve(DOCS_ROOT, "../../packages/messages/docs");
const PAGE_SOURCE_PATH = path.resolve(__dirname, "page.tsx");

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

type FeaturesLocaleData = {
  metadata: {
    title: string;
    description: string;
    keywords: string[];
    openGraph: { title: string; description: string };
    featureList: string[];
  };
  page: {
    hero: { h1: string; primaryCta: string; secondaryCta: string };
    planningPush: {
      pushPlatformsLabel: string;
      pushPlatformsNote: string;
      importSourcesLabel: string;
      importSourcesNote: string;
    };
    faq: { items: Array<{ question: string; answer: string }> };
    [key: string]: unknown;
  };
};

function loadFeaturesMessages(locale: string): FeaturesLocaleData {
  const filePath = path.join(MESSAGES_DIR, `${locale}.json`);
  const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as {
    features: FeaturesLocaleData;
  };
  return parsed.features;
}

function collectShapeKeys(value: unknown, prefix = ""): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((entry, idx) =>
      collectShapeKeys(entry, `${prefix}[${idx}]`),
    );
  }
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).flatMap(
      ([key, child]) =>
        collectShapeKeys(child, prefix ? `${prefix}.${key}` : key),
    );
  }
  return [prefix];
}

describe("/[lang]/features overview page contract", () => {
  it("contains zero stale copy and zero internal MCP v4 / v4 labels across all 10 locales", () => {
    const stalePattern =
      /\bBeta\b|Beta 阶段|Beta 階段|24 read-only|24 个只读|24 個唯讀|25 read-only|14 days|14 天|14日間/i;
    const versionLeakPattern = /\bMCP\s*v4\b|\bv4\b/i;
    const bareServerNamePattern = /["'`]trainingload["'`]/;

    for (const locale of ALL_LOCALES) {
      const features = loadFeaturesMessages(locale);
      const serialized = JSON.stringify({
        metadata: features.metadata,
        page: features.page,
      });

      expect(serialized, `${locale} must not contain stale copy`).not.toMatch(
        stalePattern,
      );
      expect(
        serialized,
        `${locale} must not expose internal MCP v4 / v4 version labels`,
      ).not.toMatch(versionLeakPattern);
      expect(
        serialized,
        `${locale} must use unified trainingloadai server identifier`,
      ).not.toMatch(bareServerNamePattern);
      expect(features.page.faq.items).toHaveLength(5);
    }

    for (const locale of ["zh", "zh-hant"] as const) {
      const features = loadFeaturesMessages(locale);
      const serialized = JSON.stringify(features);
      expect(
        serialized,
        `${locale} features copy must not contain 中枢 or 中樞`,
      ).not.toMatch(/中枢|中樞/);
    }

    const pageSource = fs.readFileSync(PAGE_SOURCE_PATH, "utf8");
    expect(pageSource).not.toMatch(versionLeakPattern);
  });

  it("maintains identical message key shape across all 10 locales", () => {
    const enFeatures = loadFeaturesMessages("en");
    const enShape = collectShapeKeys({
      metadata: enFeatures.metadata,
      page: enFeatures.page,
    });

    for (const locale of ALL_LOCALES) {
      const localeFeatures = loadFeaturesMessages(locale);
      const shape = collectShapeKeys({
        metadata: localeFeatures.metadata,
        page: localeFeatures.page,
      });
      expect(shape, `Key parity mismatch for ${locale}`).toEqual(enShape);
    }
  });

  it("preserves exact Core-4 Titles, H1s, and unambiguous bidirectional platform sync labels", () => {
    const expectedCore4 = {
      en: {
        title: "TrainingLoad.ai Features — Plans, Load, Recovery, AI Coach & MCP",
        h1: "One Endurance Training Hub for Plans, Load, Recovery & AI",
        pushLabel: /Bidirectional Activity Sync/i,
      },
      zh: {
        title: "TrainingLoad.ai 功能总览｜训练计划、负荷恢复、AI 教练与 MCP",
        h1: "把计划、负荷、恢复与 AI 放进同一个训练工作台",
        pushLabel: /双向活动同步/,
      },
      "zh-hant": {
        title: "TrainingLoad.ai 功能總覽｜訓練計畫、負荷恢復、AI 教練與 MCP",
        h1: "把計畫、負荷、恢復與 AI 放進同一個訓練工作台",
        pushLabel: /雙向活動同步/,
      },
      ja: {
        title: "TrainingLoad.ai の機能｜計画・負荷・リカバリー・AIコーチ・MCP",
        h1: "計画・負荷・リカバリー・AIをつなぐ統合エンデュランスハブ",
        pushLabel: /双方向アクティビティ同期/,
      },
    } as const;

    for (const [locale, expected] of Object.entries(expectedCore4)) {
      const features = loadFeaturesMessages(locale);
      expect(features.metadata.title).toBe(expected.title);
      expect(features.page.hero.h1).toBe(expected.h1);
      expect(features.page.planningPush.pushPlatformsLabel).toMatch(
        expected.pushLabel,
      );
    }
  });

  it("exposes verified MCP facts, 5 auto-push platforms, 10 AI clients, 4 AI Coach pillars, and all 8 /features/* subpages", () => {
    expect(FEATURES_ANCHORS.map((a) => a.id)).toEqual([
      "planning-push",
      "load-recovery",
      "ai-mcp",
      "analytics-ecosystem",
    ]);

    expect(FEATURES_AUTO_PUSH_PLATFORMS.map((p) => p.name)).toEqual([
      "Garmin",
      "Intervals.icu",
      "Wahoo",
      "COROS",
      "Suunto",
    ]);

    expect(FEATURES_MCP_CLIENTS.map((c) => c.name)).toEqual([
      "Gemini",
      "Grok",
      "Codex",
      "DSH",
      "WorkBuddy",
      "Claude",
      "ChatGPT",
      "Cursor",
      "VS Code",
      "OpenCode",
    ]);

    expect(FEATURES_MCP_FACTS).toMatchObject({
      toolsCount: 23,
      resourcesCount: 6,
      promptsCount: 5,
      oauthScopesCount: 11,
      serverName: "trainingloadai",
      endpointUrl: "https://api.trainingload.ai/mcp",
      setupGuideUrl: "https://api.trainingload.ai/mcp/setup.md",
    });

    expect(FEATURES_AI_COACH_PILLAR_IDS).toEqual([
      "dailyGuidance",
      "workoutReview",
      "confirmableEdits",
      "controllableMemory",
    ]);

    expect(FEATURES_DEEP_ANALYTICS_PAGES.map((p) => p.href)).toEqual([
      "/features/pmc-fitness-chart",
      "/features/fitness-fatigue-form",
      "/features/cp-ftp-lthr-estimator",
      "/features/custom-zones",
      "/features/power-curve",
      "/features/power-rankings",
      "/features/effective-vo2max-trend",
      "/features/best-efforts",
    ]);

    expect(FEATURES_SPOTLIGHT_TOOLS.map((t) => t.href)).toEqual([
      "/fit-file-viewer",
      "/tcx-to-fit",
      "/gpx-to-fit",
      "/running-pace-calculator",
      "/race-time-predictor",
      "/lactate-threshold-calculator",
    ]);
  });

  it("resolves ready light/dark desktop and mobile screenshots for AI Coach and Closing CTA", () => {
    for (const locale of ["en", "zh"] as const) {
      for (const captureId of Object.values(FEATURES_SCREENSHOT_CAPTURES)) {
        const resolved = resolveDocsScreenshot({ id: captureId, locale });
        expect(resolved.capture?.status).toBe("ready");
        expect(resolved.desktop?.imageSrc).toBeTruthy();
        expect(resolved.desktop?.darkImageSrc).toBeTruthy();
        expect(resolved.mobile?.imageSrc).toBeTruthy();
        expect(resolved.mobile?.darkImageSrc).toBeTruthy();
      }
    }
  });

  it("renders unique H1, SoftwareApplication + FAQPage JSON-LD, required internal links, and zero native <select>", () => {
    const source = fs.readFileSync(PAGE_SOURCE_PATH, "utf8");

    expect(source.match(/<h1\b/g)).toHaveLength(1);
    expect(source).not.toMatch(/<select\b/i);
    expect(source).not.toContain("features-hero-badge");
    expect(source).not.toMatch(/rounded-full bg-brand/);
    expect(source).not.toMatch(/bg-brand-soft/);
    expect(source).toContain('"@type": "SoftwareApplication"');
    expect(source).toContain("faqPageSchema(");
    expect(source).toContain("DocsScreenshotVisual");
    expect(source).toContain('withLocalePath(lang, "/ai-coach")');
    expect(source).toContain('withLocalePath(lang, "/free-ai-workout-review")');
    expect(source).toContain('withLocalePath(lang, "/features/mcp")');
    expect(source).toContain('withLocalePath(lang, "/tools")');
    expect(source).toContain('withLocalePath(lang, "/plan")');
    expect(source).toContain('withLocalePath(lang, "/pricing")');
    expect(source).toContain('withLocalePath(lang, "/docs/self-host")');
    expect(source).toContain('withLocalePath(lang, "/docs")');
    expect(source).toContain("publicDemoDestination(lang)");
  });
});

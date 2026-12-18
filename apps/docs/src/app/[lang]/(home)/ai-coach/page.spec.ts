import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AI_COACH_AUTO_PUSH_PLATFORMS,
  AI_COACH_IMPORT_SOURCES,
  AI_COACH_MCP_CLIENTS,
  AI_COACH_MCP_FACTS,
  type AiCoachHubCollectionCopy,
} from "@/lib/ai-coach-hub";

const HOME_DIR = fileURLToPath(new URL("..", import.meta.url));
const ALLOWED_DYNAMIC_HOME_PAGES = new Set([
  // Server-side shareable URL query parameter calculators
  "heart-rate-zones-calculator/page.tsx",
  "max-heart-rate-calculator/page.tsx",
  "power-zones-calculator/page.tsx",
  "race-time-predictor/page.tsx",
  "running-pace-calculator/page.tsx",
  "training-load-calculator/page.tsx",
  "tss-calculator/page.tsx",
  "vdot-calculator/page.tsx",
  "vo2-max-calculator/page.tsx",
  "workout-editor/page.tsx",
  "zone-2-heart-rate-calculator/page.tsx",
  // Redirect aliases and retired tombstone
  "estimate-cp/page.tsx",
  "fit-view/page.tsx",
  "fitness-chart/page.tsx",
  "gpx-converter/page.tsx",
  "vo2max-calculator/page.tsx",
  "vdot-training-plan-generator/page.tsx",
]);

function collectHomePageFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectHomePageFiles(fullPath));
    } else if (entry.name === "page.tsx") {
      results.push(fullPath);
    }
  }
  return results.sort();
}

const DOCS_ROOT = path.resolve(process.cwd());
const MESSAGES_DIR = path.resolve(DOCS_ROOT, "../../packages/messages/docs");
const PAGE_SOURCE = fs.readFileSync(
  path.join(DOCS_ROOT, "src/app/[lang]/(home)/ai-coach/page.tsx"),
  "utf8",
);
const PRIMITIVES_SOURCE = fs.readFileSync(
  path.join(DOCS_ROOT, "src/components/endurance-hub/EnduranceHubPrimitives.tsx"),
  "utf8",
);

const ALL_LOCALES = [
  "en",
  "zh",
  "zh-hant",
  "ja",
  "de",
  "fr",
  "es",
  "pt-BR",
  "it",
  "ko",
] as const;

function readCollectionCopy(locale: string): AiCoachHubCollectionCopy {
  const filePath = path.join(MESSAGES_DIR, `${locale}.json`);
  const json = JSON.parse(fs.readFileSync(filePath, "utf8")) as {
    aiCoachPages: { collection: AiCoachHubCollectionCopy };
  };
  return json.aiCoachPages.collection;
}

describe("/[lang]/ai-coach flagship hub contract", () => {
  it("enforces Core-4 TDK and H1 without duplicate brand suffixes", () => {
    const en = readCollectionCopy("en");
    const zh = readCollectionCopy("zh");
    const zhHant = readCollectionCopy("zh-hant");
    const ja = readCollectionCopy("ja");

    expect(en.metaTitle).toBe(
      "AI Endurance Coach App for Running, Cycling & Triathlon | TrainingLoad.ai",
    );
    expect(en.metaDescription).toContain("Garmin, COROS & Strava");
    expect(en.title).toBe(
      "An AI Endurance Coach That Reads Your Real Training Load",
    );

    expect(zh.metaTitle).toContain("耐力运动 AI 智能教练｜跑步、骑行与铁三自适应训练");
    expect(zh.title).toBe("真正读懂训练负荷与恢复的耐力 AI 智能教练");

    expect(zhHant.metaDescription).toContain("確認後才寫入日曆");
    expect(zhHant.metaDescription).toContain("Garmin");
    expect(ja.metaDescription).toContain("確認後に予定反映");
    expect(ja.metaDescription).toContain("Garmin");

    for (const copy of [en, zh, zhHant, ja]) {
      const brandMatches = copy.metaTitle.match(/Training[Ll]oad\.ai/g) ?? [];
      expect(brandMatches.length).toBeLessThanOrEqual(1);
    }
  });

  it("contains zero forbidden terms, stale copy, or internal SEO jargon across all 10 locales", () => {
    const forbidden =
      /\b(MCP\s*v4|v4|Beta|14\s*days|24\s*read-only|25\s*read-only|AI coaching pages|coach intent|these coach pages)\b|14\s*天|中枢|中樞/i;

    for (const locale of ALL_LOCALES) {
      const copy = readCollectionCopy(locale);
      const serialized = JSON.stringify(copy);
      expect(serialized, `forbidden token in ${locale}`).not.toMatch(forbidden);
      expect(copy.faq).toHaveLength(5);
      expect(copy.loop.steps).toHaveLength(4);
      expect(copy.scenarios.items).toHaveLength(3);
      expect(copy.primary).toMatch(/30/);
      expect(copy.primary).toMatch(/1[,. ]?000/);
      for (const eyebrow of [
        copy.loop.eyebrow,
        copy.scenarios.eyebrow,
        copy.memoryMcp.eyebrow,
        copy.faqEyebrow,
      ]) {
        expect(eyebrow, `fake numbered eyebrow in ${locale}`).not.toMatch(
          /^\d{2}\s*[·•-]/,
        );
      }
    }
  });

  it("answers the real GSC long-tail query in English FAQ", () => {
    const en = readCollectionCopy("en");
    const questions = en.faq.map(([question]) => question);
    expect(questions).toContain(
      "Is there an AI running coach that adapts to my training data?",
    );
  });

  it("uses verified MCP facts and unified trainingloadai server identifier", () => {
    expect(AI_COACH_MCP_FACTS).toEqual({
      serverId: "trainingloadai",
      endpoint: "https://api.trainingload.ai/mcp",
      setupGuide: "https://api.trainingload.ai/mcp/setup.md",
      tools: 23,
      resources: 6,
      prompts: 5,
      scopes: 11,
    });
    expect(AI_COACH_AUTO_PUSH_PLATFORMS.map((p) => p.id)).toEqual([
      "garmin",
      "intervals",
      "wahoo",
      "coros",
      "suunto",
    ]);
    expect(AI_COACH_IMPORT_SOURCES.map((s) => s.id)).toEqual([
      "strava",
      "appleHealth",
      "files",
    ]);
    expect(AI_COACH_MCP_CLIENTS).toHaveLength(10);
  });

  it("renders unique H1, SoftwareApplication + FAQPage JSON-LD, preserved internal links, and zero green-dot slop or native select", () => {
    const h1Count = (PAGE_SOURCE.match(/<h1\b/g) ?? []).length;
    expect(h1Count).toBe(1);
    expect(PAGE_SOURCE).toContain('"@type": "SoftwareApplication"');
    expect(PAGE_SOURCE).toContain("faqPageSchema(");
    expect(PAGE_SOURCE).toContain("breadcrumbSchema(");
    expect(PAGE_SOURCE).toContain("itemListSchema(");

    // Preserved & required internal links (specialist links come from localized scenario data)
    const en = readCollectionCopy("en");
    const specialistHrefs = en.scenarios.items
      .map((item) => item.specialistHref)
      .filter(Boolean);
    expect(specialistHrefs).toContain("/ai-coach/running-coach");
    expect(specialistHrefs).toContain("/ai-coach/cycling-coach");
    expect(PAGE_SOURCE).toContain("scenario.specialistHref");
    expect(PAGE_SOURCE).toContain("/free-ai-workout-review");
    expect(PAGE_SOURCE).toContain("/features/mcp");
    expect(PAGE_SOURCE).toContain("/training-load");
    expect(PAGE_SOURCE).toContain("/features");
    expect(PAGE_SOURCE).toContain("/pricing");

    // Zero green-dot slop badges, zero bg-brand primary buttons, zero native <select>
    expect(PAGE_SOURCE).not.toMatch(/rounded-full\s+bg-brand/);
    expect(PAGE_SOURCE).not.toMatch(/\bbg-brand\b/);
    expect(PAGE_SOURCE).toContain("hubPrimaryButtonClass");
    expect(PAGE_SOURCE).not.toContain("●");
    expect(PAGE_SOURCE).not.toMatch(/<select\b/);
    expect(PRIMITIVES_SOURCE).not.toMatch(
      /<summary[\s\S]*?<h[1-6]\b[\s\S]*?<\/summary>/,
    );
    expect(PAGE_SOURCE).toContain("export function generateStaticParams");
    expect(PAGE_SOURCE).toContain("setRequestLocale(lang)");
    expect(PRIMITIVES_SOURCE).toContain("preload={priority}");
    expect(PRIMITIVES_SOURCE).toContain('fetchPriority={priority ? "high" : undefined}');
  });
});

describe("Public (home) SEO & calculator SSG contract", () => {
  it("exports generateStaticParams on every non-dynamic public SEO landing and calculator route", () => {
    const pageFiles = collectHomePageFiles(HOME_DIR);
    const missingStaticParams: string[] = [];

    for (const filePath of pageFiles) {
      const rel = path.relative(HOME_DIR, filePath).replaceAll("\\", "/");
      if (ALLOWED_DYNAMIC_HOME_PAGES.has(rel)) continue;
      const source = fs.readFileSync(filePath, "utf8");
      if (!source.includes("generateStaticParams")) {
        missingStaticParams.push(rel);
      }
    }

    expect(missingStaticParams).toEqual([]);
  });
});

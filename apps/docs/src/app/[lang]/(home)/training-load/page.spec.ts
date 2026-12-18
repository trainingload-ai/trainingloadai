import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  TRAINING_LOAD_AUTO_PUSH_PLATFORMS,
  TRAINING_LOAD_DEEP_DIVES,
  TRAINING_LOAD_IMPORT_SOURCES,
  TRAINING_LOAD_MCP_CLIENTS,
  TRAINING_LOAD_MCP_FACTS,
  type TrainingLoadHubCopy,
} from "@/lib/training-load-hub";

const DOCS_ROOT = path.resolve(process.cwd());
const MESSAGES_DIR = path.resolve(DOCS_ROOT, "../../packages/messages/docs");
const PAGE_SOURCE = fs.readFileSync(
  path.join(DOCS_ROOT, "src/app/[lang]/(home)/training-load/page.tsx"),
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

function readTrainingLoadCopy(locale: string): TrainingLoadHubCopy {
  const filePath = path.join(MESSAGES_DIR, `${locale}.json`);
  const json = JSON.parse(fs.readFileSync(filePath, "utf8")) as {
    trainingLoadPage: TrainingLoadHubCopy;
  };
  return json.trainingLoadPage;
}

describe("/[lang]/training-load software & recovery tracker contract", () => {
  it("enforces Core-4 TDK/H1 and strict anti-cannibalization (zero calculator in Title/H1)", () => {
    const en = readTrainingLoadCopy("en");
    const zh = readTrainingLoadCopy("zh");
    const zhHant = readTrainingLoadCopy("zh-hant");
    const ja = readTrainingLoadCopy("ja");

    expect(en.metadata.title).toBe(
      "Training Load App & Recovery Tracker (CTL, ATL, TSB) | TrainingLoad.ai",
    );
    expect(en.metadata.description).toContain("Training load software");
    expect(en.ui.title).toBe(
      "Track Training Load & Recovery—Then Turn Numbers Into Better Plans",
    );
    expect(en.definition.toLowerCase()).toContain("training load");

    expect(zh.metadata.title).toContain(
      "训练负荷管理与恢复分析软件（CTL/ATL/TSB & PMC）",
    );
    expect(zh.ui.title).toBe(
      "把训练负荷与 24×7 恢复信号，直接变成下一堂课的决策",
    );

    expect(ja.metadata.title).toContain("トレーニング負荷管理アプリ");
    expect(zhHant.metadata.title).toContain("訓練負荷管理與恢復分析軟體");

    for (const locale of ALL_LOCALES) {
      const copy = readTrainingLoadCopy(locale);
      const titleAndH1 = `${copy.metadata.title} ${copy.ui.title}`;
      expect(titleAndH1, `${locale} leaked calculator into Title/H1`).not.toMatch(
        /calculator|计算器|計算機|計算ツール/i,
      );
      const brandMatches = copy.metadata.title.match(/Training[Ll]oad\.ai/g) ?? [];
      expect(brandMatches.length).toBeLessThanOrEqual(1);
    }
  });

  it("contains zero forbidden terms or stale copy across all 10 locales", () => {
    const forbidden =
      /\b(MCP\s*v4|v4|Beta|14\s*days|24\s*read-only|25\s*read-only|AI coaching pages|coach intent|these coach pages)\b|14\s*天|中枢|中樞/i;

    for (const locale of ALL_LOCALES) {
      const copy = readTrainingLoadCopy(locale);
      const serialized = JSON.stringify(copy);
      expect(serialized, `forbidden token in ${locale}`).not.toMatch(forbidden);
      expect(copy.faq).toHaveLength(5);
      expect(copy.loadModel.metrics.map((m) => m.code)).toEqual([
        "CTL",
        "ATL",
        "TSB",
      ]);
      expect(copy.recoveryMatrix.states.map((s) => s.id)).toEqual([
        "build",
        "hold",
        "recover",
      ]);
      expect(copy.ui.primary).toMatch(/30/);
      expect(copy.ui.primary).toMatch(/1[,. ]?000/);
      for (const label of [
        copy.loadModel.eyebrow,
        copy.unifiedSources.eyebrow,
        copy.recoveryMatrix.eyebrow,
        copy.faqEyebrow,
        ...copy.recoveryMatrix.states.map((s) => s.badge),
      ]) {
        expect(label, `fake numbered eyebrow/badge in ${locale}`).not.toMatch(
          /^\d{2}\s*[·•-]/,
        );
      }
    }
  });

  it("uses verified MCP facts, 5 auto-push platforms, and all 6 analytics deep-dive links", () => {
    expect(TRAINING_LOAD_MCP_FACTS).toEqual({
      serverId: "trainingloadai",
      endpoint: "https://api.trainingload.ai/mcp",
      setupGuide: "https://api.trainingload.ai/mcp/setup.md",
      tools: 23,
      resources: 6,
      prompts: 5,
      scopes: 11,
    });
    expect(TRAINING_LOAD_AUTO_PUSH_PLATFORMS.map((p) => p.id)).toEqual([
      "garmin",
      "intervals",
      "wahoo",
      "coros",
      "suunto",
    ]);
    expect(TRAINING_LOAD_IMPORT_SOURCES.map((s) => s.id)).toEqual([
      "strava",
      "appleHealth",
      "files",
    ]);
    expect(TRAINING_LOAD_MCP_CLIENTS).toHaveLength(10);
    expect(TRAINING_LOAD_DEEP_DIVES.map((item) => item.href)).toEqual([
      "/features/pmc-fitness-chart",
      "/features/fitness-fatigue-form",
      "/features/cp-ftp-lthr-estimator",
      "/features/custom-zones",
      "/features/effective-vo2max-trend",
      "/features/best-efforts",
    ]);
  });

  it("renders unique H1, SoftwareApplication + FAQPage JSON-LD, ContentFreshness, internal links, and zero green-dot slop or native select", () => {
    const h1Count = (PAGE_SOURCE.match(/<h1\b/g) ?? []).length;
    expect(h1Count).toBe(1);
    expect(PAGE_SOURCE).toContain('"@type": "SoftwareApplication"');
    expect(PAGE_SOURCE).toContain("faqPageSchema(");
    expect(PAGE_SOURCE).toContain("breadcrumbSchema(");
    expect(PAGE_SOURCE).toContain("<ContentFreshness");

    // Required internal links
    expect(PAGE_SOURCE).toContain("/training-load-calculator");
    expect(PAGE_SOURCE).toContain("/blog/what-is-training-load");
    expect(PAGE_SOURCE).toContain("/ai-coach");
    expect(PAGE_SOURCE).toContain("/features/mcp");
    expect(PAGE_SOURCE).toContain("/features");
    expect(PAGE_SOURCE).toContain(
      "/docs/metrics/training-load/training-stress-score",
    );
    expect(PAGE_SOURCE).toContain("/tools");
    expect(PAGE_SOURCE).toContain("/pricing");

    // Zero green-dot slop badges, zero bg-brand primary buttons, zero native <select>
    expect(PAGE_SOURCE).not.toMatch(/rounded-full\s+bg-brand/);
    expect(PAGE_SOURCE).not.toMatch(/\bbg-brand\b/);
    expect(PAGE_SOURCE).toContain("hubPrimaryButtonClass");
    expect(PAGE_SOURCE).not.toContain("●");
    expect(PAGE_SOURCE).not.toMatch(/<select\b/);
  });
});

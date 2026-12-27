// @vitest-environment jsdom

import fs from "node:fs";
import path from "node:path";
import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  TRAINING_LOAD_AUTO_PUSH_PLATFORMS,
  TRAINING_LOAD_DEEP_DIVES,
  TRAINING_LOAD_IMPORT_SOURCES,
  TRAINING_LOAD_MCP_CLIENTS,
  TRAINING_LOAD_MCP_FACTS,
  type TrainingLoadHubCopy,
} from "@/lib/training-load-hub";
import TrainingLoadPage, { generateMetadata } from "./page";

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async ({
    locale,
    namespace,
  }: {
    locale: string;
    namespace: string;
  }) => createTranslator({ locale, namespace, messages: readMessages(locale) }),
}));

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

function readMessages(locale: string) {
  const filePath = path.join(MESSAGES_DIR, `${locale}.json`);
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function readTrainingLoadCopy(locale: string): TrainingLoadHubCopy {
  return readMessages(locale).trainingLoadPage;
}

describe("/[lang]/training-load software & recovery tracker contract", () => {
  it.each(ALL_LOCALES)(
    "centers one hero CTA and preserves the calculator link and SEO in %s",
    async (lang) => {
      const params = Promise.resolve({ lang });
      const copy = readTrainingLoadCopy(lang);
      const html = renderToStaticMarkup(await TrainingLoadPage({ params }));
      const page = new DOMParser().parseFromString(html, "text/html");
      const hero = page.querySelector('[data-hub-section="hero"]')!;
      const home = lang === "en" ? "/" : `/${lang}`;
      expect(hero.querySelector(`nav a[href="${home}"]`)).toBeNull();
      const primary = hero.querySelector(
        `a[href="https://app.trainingload.ai/${lang}?from=docs-training-load"]`,
      );
      expect(primary?.textContent).toBe(copy.ui.primary);
      const actions = primary?.parentElement;
      expect(actions?.classList).toContain("justify-center");
      expect(actions?.querySelectorAll("a, button")).toHaveLength(1);
      const calculator = 'a[href$="/training-load-calculator"]';
      expect(hero.querySelector(calculator)).toBeNull();
      expect(page.querySelector(`#load-model ${calculator}`)?.textContent).toBe(
        copy.loadModel.calculatorLinkLabel,
      );

      const metadata = await generateMetadata({ params });
      expect(metadata).toMatchObject(copy.metadata);
      expect(page.querySelectorAll("h1")).toHaveLength(1);
      expect(hero.querySelector("h1")?.textContent).toBe(copy.ui.title);
      expect(
        hero.querySelector('[data-shared-hero="topographic"]'),
      ).not.toBeNull();
      expect(
        hero.querySelector('[data-hero-badge="true"]')?.textContent,
      ).toBe(readMessages(lang).nav.trainingLoad);
      const schema = JSON.parse(
        page.querySelector("#training-load-structured-data")!.textContent!,
      );
      expect(schema["@graph"]).toMatchObject([
        {
          "@type": "SoftwareApplication",
          description: copy.metadata.description,
        },
        { "@type": "WebPage", name: copy.ui.title },
        {
          "@type": "FAQPage",
          mainEntity: copy.faq.map(([name, text]) => ({
            name,
            acceptedAnswer: { text },
          })),
        },
        {
          "@type": "BreadcrumbList",
          itemListElement: [
            { position: 1, name: readMessages(lang).commonLinks.home },
            {
              position: 2,
              name: copy.ui.breadcrumbLabel,
              item: metadata.alternates?.canonical,
            },
          ],
        },
      ]);
    },
  );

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

  it("uses shared TopographicPageHero, SoftwareApplication + FAQPage JSON-LD, ContentFreshness, internal links, and zero inline h1 or native select", () => {
    expect(PAGE_SOURCE).toContain("<TopographicPageHero");
    expect(PAGE_SOURCE).toContain('tNav("trainingLoad")');
    expect(PAGE_SOURCE.match(/<h1\b/g) ?? []).toHaveLength(0);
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

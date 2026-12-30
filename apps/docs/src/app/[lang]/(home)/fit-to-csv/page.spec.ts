import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import ja from "@trainingloadai/messages/docs/ja.json";
import { llmFreeToolPages } from "@/lib/llms-catalog";
import {
  BILINGUAL_EN_JA_PATHS,
  isLocaleAllowedForPath,
} from "@/lib/locale-url";
import { SEO_METADATA_LIMITS, seoDisplayUnits } from "@/lib/seo-metadata";

function lookup(root: unknown, keyPath: string): unknown {
  return keyPath.split(".").reduce<unknown>((current, segment) => {
    if (current && typeof current === "object" && segment in current) {
      return (current as Record<string, unknown>)[segment];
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
    const messages = locale === "ja" ? ja : en;
    const scope = lookup(messages, namespace);
    const t = ((key: string) => String(lookup(scope, key))) as ((
      key: string,
    ) => string) & { raw: (key: string) => unknown };
    t.raw = (key: string) => lookup(scope, key);
    return t;
  },
  setRequestLocale: () => {},
}));

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

import FitToCsvPage, { generateMetadata } from "./page";

const homeDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

describe("/fit-to-csv page SEO, messages, schema, and link contracts", () => {
  const pageSource = readFileSync(
    new URL("./page.tsx", import.meta.url),
    "utf8",
  );
  const clientSource = readFileSync(
    new URL("./client.tsx", import.meta.url),
    "utf8",
  );
  const layoutSource = readFileSync(
    new URL("./layout.tsx", import.meta.url),
    "utf8",
  );

  it("keeps EN TDK/copy intact, enforces strict EN+JA whitelist with 8-locale 404, and renders localized JA HTML + WebApplication/FAQPage JSON-LD", async () => {
    expect(BILINGUAL_EN_JA_PATHS).toContain("/fit-to-csv");
    expect(isLocaleAllowedForPath("en", "/fit-to-csv")).toBe(true);
    expect(isLocaleAllowedForPath("ja", "/fit-to-csv")).toBe(true);
    expect(layoutSource).toContain('"fitToCsv"');
    expect(pageSource).toContain('namespace: "fitToCsv"');
    expect(clientSource).toContain('useTranslations("fitToCsv")');

    const titleUnits = seoDisplayUnits(en.fitToCsv.metadata.title);
    const descUnits = seoDisplayUnits(en.fitToCsv.metadata.description);
    expect(titleUnits).toBeGreaterThanOrEqual(SEO_METADATA_LIMITS.title.min);
    expect(titleUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.title.max);
    expect(descUnits).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(descUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.description.max);

    const enMeta = await generateMetadata({
      params: Promise.resolve({ lang: "en" }),
    });
    expect(enMeta.title).toBe(en.fitToCsv.metadata.title);
    expect(enMeta.description).toBe(en.fitToCsv.metadata.description);
    expect(enMeta.alternates?.canonical).toBe(
      "https://www.trainingload.ai/fit-to-csv",
    );
    expect(Object.keys(enMeta.alternates?.languages ?? {})).toEqual([
      "en",
      "ja",
      "x-default",
    ]);
    expect(enMeta.robots).toMatchObject({
      index: true,
      follow: true,
      googleBot: { index: true, follow: true },
    });

    const jaMeta = await generateMetadata({
      params: Promise.resolve({ lang: "ja" }),
    });
    expect(jaMeta.title).toBe(
      "FIT CSV 変換ツール【無料・登録不要】GarminデータをExcelへ",
    );
    expect(jaMeta.description).toBe(
      "Garmin・COROS・Wahooの.FITファイルをブラウザ上で安全にCSV（Excel対応）へ無料変換。心拍・ペース・パワー・ラップ・GPSデータをサーバー送信なしのローカル処理で即出力。",
    );
    expect(jaMeta.alternates?.canonical).toBe(
      "https://www.trainingload.ai/ja/fit-to-csv",
    );
    expect(jaMeta.alternates?.languages).toEqual({
      en: "https://www.trainingload.ai/fit-to-csv",
      ja: "https://www.trainingload.ai/ja/fit-to-csv",
      "x-default": "https://www.trainingload.ai/fit-to-csv",
    });
    expect(jaMeta.robots).toMatchObject({
      index: true,
      follow: true,
      googleBot: { index: true, follow: true },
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
      const props = { params: Promise.resolve({ lang: blocked }) };
      await expect(generateMetadata(props)).rejects.toThrow(
        "NEXT_HTTP_ERROR_FALLBACK;404",
      );
      await expect(FitToCsvPage(props)).rejects.toThrow(
        "NEXT_HTTP_ERROR_FALLBACK;404",
      );
    }

    const jaElement = await FitToCsvPage({
      params: Promise.resolve({ lang: "ja" }),
    });
    const IntlProvider = NextIntlClientProvider as ComponentType<{
      locale: string;
      timeZone: string;
      messages: Record<string, unknown>;
      children?: ReactNode;
    }>;
    const jaHtml = renderToStaticMarkup(
      createElement(
        IntlProvider,
        {
          locale: "ja",
          timeZone: "UTC",
          messages: { fitToCsv: ja.fitToCsv },
        },
        jaElement,
      ),
    );
    expect(jaHtml.match(/<h1\b/g)).toHaveLength(1);
    expect(jaHtml).toContain("FIT → CSV 無料変換ツール");
    expect(jaHtml).toContain("UTF-8 BOM");
    expect(jaHtml).toContain("時刻");
    expect(jaHtml).toContain("心拍数");
    expect(jaHtml).toContain("緯度・経度");
    expect(jaHtml).toContain('href="/ja/fit-file-viewer"');
    expect(jaHtml).toContain('href="/ja/fit-to-gpx"');
    expect(jaHtml).toContain('href="/ja/fit-to-tcx"');
    expect(jaHtml).toContain('href="/ja/converter"');
    expect(jaHtml).toContain('href="/ja/tools"');
    expect(jaHtml).not.toContain("/combine-fit-files");
    expect(jaHtml).not.toContain("/fit-file-repair");
    expect(jaHtml).not.toMatch(
      /計算機|変換機|Download CSV|Trainingload\.ai|\bHub\b|ハブ|\bv4\b|\bBeta\b/,
    );
    const jaLdMatches = [
      ...jaHtml.matchAll(
        /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
      ),
    ];
    expect(jaLdMatches).toHaveLength(1);
    const jaGraph = JSON.parse(jaLdMatches[0][1])["@graph"] as Array<
      Record<string, unknown>
    >;
    expect(jaGraph.map((node) => node["@type"])).toEqual([
      "WebPage",
      "WebApplication",
      "FAQPage",
      "BreadcrumbList",
    ]);
    const appNode = jaGraph.find((node) => node["@type"] === "WebApplication");
    expect(appNode?.isAccessibleForFree).toBe(true);
    expect((appNode?.offers as Record<string, unknown>)?.price).toBe("0");
    const jaFaqNode = jaGraph.find((node) => node["@type"] === "FAQPage");
    expect(jaFaqNode?.mainEntity).toHaveLength(5);
  });

  it("renders a single H1, required SSR sections, and synced JSON-LD schema types", () => {
    expect(pageSource).toContain("<TopographicPageHero");
    const h1Matches = `${pageSource}\n${clientSource}`.match(/<h1\b/g) ?? [];
    expect(h1Matches).toHaveLength(0);

    expect(pageSource).toContain("<JsonLd");
    expect(pageSource).toContain('"@type": "SoftwareApplication"');
    expect(pageSource).toContain("faqPageSchema");
    expect(pageSource).toContain("normalizeSchemaFaqItems(page.faq)");
    expect(pageSource).toContain("breadcrumbSchema");

    expect(en.fitToCsv.page.title).toBe("FIT to CSV Converter");
    expect(en.fitToCsv.page.exportedFields.title).toBe(
      "What Data Is Exported From a Garmin .FIT File?",
    );
    expect(en.fitToCsv.page.howTo.title).toBe(
      "How to Convert Garmin FIT to CSV for Excel, Google Sheets, or Python",
    );
    expect(en.fitToCsv.page.faqTitle).toBe("Frequently Asked Questions");
    expect(en.fitToCsv.page.faq).toHaveLength(5);

    const fieldNames = en.fitToCsv.page.exportedFields.items.map(
      (item) => item.field,
    );
    for (const required of [
      "timestamp",
      "heart_rate",
      "power",
      "cadence",
      "speed",
      "distance",
      "altitude",
      "position_lat / position_long",
      "temperature",
    ]) {
      expect(fieldNames).toContain(required);
    }
  });

  it("registers /fit-to-csv in llms-catalog and verifies every internal link target exists", () => {
    expect(llmFreeToolPages.some((item) => item.path === "/fit-to-csv")).toBe(
      true,
    );

    expect(
      en.fitToCsv.page.related.some(
        (link) => link.href === "/combine-fit-files",
      ),
    ).toBe(true);

    const internalTargets = new Set<string>([
      ...en.fitToCsv.page.related.map((link) => link.href),
      "/fit-file-viewer",
      "/free-ai-workout-review",
      "/tools",
    ]);

    for (const route of internalTargets) {
      const clean = route.replace(/^\/+/, "");
      const candidate = path.join(homeDir, clean, "page.tsx");
      expect(existsSync(candidate), `Missing route page for ${route}`).toBe(
        true,
      );
    }
  });
});

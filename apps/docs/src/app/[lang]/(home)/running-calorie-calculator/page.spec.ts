import "@/i18n/mock-server-translations";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isValidElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import ja from "@trainingloadai/messages/docs/ja.json";
import { TrackedLink } from "@/components/TrackedLink";
import { llmFreeToolPages } from "@/lib/llms-catalog";
import {
  BILINGUAL_EN_JA_PATHS,
  absoluteAlternatesForPath,
  isLocaleAllowedForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  RUNNING_CALORIE_CHART_IMAGE,
  RUNNING_CALORIE_OG_IMAGE,
  RUNNING_CALORIE_PATH,
  buildRunningCalorieReferenceTable,
} from "@/lib/running-calories";
import {
  SEO_METADATA_LIMITS,
  optimizeSeoText,
  seoDisplayUnits,
} from "@/lib/seo-metadata";
import RunningPaceCalculatorPage from "../running-pace-calculator/page";
import RacePaceChartPage from "../pace-charts/[distance]/page";

vi.mock("@/components/calculators/app-promo", () => ({
  CalculatorPromo: () => null,
}));

function collectTrackedLinkHrefs(
  node: ReactNode,
  out: string[] = [],
): string[] {
  if (Array.isArray(node)) {
    for (const child of node) collectTrackedLinkHrefs(child, out);
    return out;
  }
  if (!isValidElement(node)) return out;
  const props = node.props as {
    href?: unknown;
    children?: ReactNode;
  };
  if (node.type === TrackedLink && typeof props.href === "string") {
    out.push(props.href);
  }
  if (props.children !== undefined) {
    collectTrackedLinkHrefs(props.children, out);
  }
  return out;
}

const docsRoot = fileURLToPath(new URL("../../../../..", import.meta.url));
const routeDir = fileURLToPath(new URL(".", import.meta.url));

describe("/running-calorie-calculator SEO, i18n, asset, and link-guard contract", () => {
  it("stores TDK within SEO_METADATA_LIMITS in en.json with zero optimizeSeoText mutation", () => {
    const { title, description } = en.runningCalorieCalculator.metadata;
    expect(seoDisplayUnits(title)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.title.min,
    );
    expect(seoDisplayUnits(title)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.title.max,
    );
    expect(seoDisplayUnits(description)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(seoDisplayUnits(description)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.description.max,
    );

    const optimized = optimizeSeoText({
      locale: "en",
      context: "calculator",
      title,
      description,
      optimizeShortDescription: false,
    });
    expect(optimized.title).toBe(title);
    expect(optimized.description).toBe(description);

    expect(en.runningCalorieCalculator.page.h1).toBe(
      "Running Calorie Calculator (By Distance, Pace & Weight)",
    );
    expect(en.runningCalorieCalculator.page.faqSection.items).toHaveLength(5);

    const rows = buildRunningCalorieReferenceTable();
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      const label =
        en.runningCalorieCalculator.page.chartSection.rows[
          row.id as keyof typeof en.runningCalorieCalculator.page.chartSection.rows
        ];
      expect(label.trim().length).toBeGreaterThan(0);
    }
  });

  it("enforces EN+JA bilingual indexing, hreflang policy, Japanese TDK/FAQ, and llms-catalog registration", () => {
    expect(BILINGUAL_EN_JA_PATHS).toContain(RUNNING_CALORIE_PATH);
    expect(isLocaleAllowedForPath("en", RUNNING_CALORIE_PATH)).toBe(true);
    expect(isLocaleAllowedForPath("ja", RUNNING_CALORIE_PATH)).toBe(true);
    expect(isLocaleAllowedForPath("zh", RUNNING_CALORIE_PATH)).toBe(false);
    expect(
      absoluteAlternatesForPath(
        "https://www.trainingload.ai",
        RUNNING_CALORIE_PATH,
      ),
    ).toEqual({
      en: "https://www.trainingload.ai/running-calorie-calculator",
      ja: "https://www.trainingload.ai/ja/running-calorie-calculator",
      "x-default": "https://www.trainingload.ai/running-calorie-calculator",
    });
    expect(robotsForPublicPath("en", RUNNING_CALORIE_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("ja", RUNNING_CALORIE_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("zh", RUNNING_CALORIE_PATH)).toMatchObject({
      index: false,
      follow: true,
    });
    expect(
      llmFreeToolPages.some((tool) => tool.path === RUNNING_CALORIE_PATH),
    ).toBe(true);
    expect(ja.runningCalorieCalculator.metadata.title).toBe(
      "ランニング 消費カロリー計算【無料】距離・時間・体重・ペースから自動計算",
    );
    expect(ja.runningCalorieCalculator.metadata.ogTitle).toBe(
      "ランニング 消費カロリー計算【無料】距離・時間・体重・ペースから自動計算",
    );
    expect(ja.runningCalorieCalculator.metadata.description).toBe(
      "ランニング・ジョギングの消費カロリーを体重(kg)・距離(km)・ペース・傾斜から無料計算。5km・10km・フルマラソンの消費カロリー早見表と補給目安（糖質g）も確認可能。",
    );
    expect(ja.runningCalorieCalculator.page.h1).toBe(
      "ランニング消費カロリー計算ツール",
    );
    expect(ja.runningCalorieCalculator.page.chartSection.colWeight).toBe(
      "{kg} kg",
    );
    expect(ja.runningCalorieCalculator.page.faqSection.items).toHaveLength(5);
  });

  it("enforces locale whitelist notFound, loads copy from next-intl, and emits one JSON-LD @graph", () => {
    const pageSource = readFileSync(path.join(routeDir, "page.tsx"), "utf8");
    const clientSource = readFileSync(
      path.join(routeDir, "client.tsx"),
      "utf8",
    );

    expect(
      pageSource.match(
        /if \(!isLocaleAllowedForPath\(lang, RUNNING_CALORIE_PATH\)\) notFound\(\)/g,
      )?.length,
    ).toBe(2);
    expect(pageSource).toContain("<TopographicPageHero");
    expect(pageSource.match(/<h1\b/g)).toBeNull();
    expect(pageSource).toContain("getTranslations");
    expect(pageSource).toContain("<JsonLd");
    expect(pageSource).toContain("webPageSchema");
    expect(pageSource).toContain("webApplicationSchema");
    expect(pageSource).toContain("breadcrumbSchema");
    expect(pageSource).toContain("faqPageSchema");
    expect(pageSource).not.toContain('from "next/script"');
    expect(clientSource).toContain(
      'useTranslations("runningCalorieCalculator.client")',
    );
  });

  it("verifies every linked internal route, blog post, and static PNG/OG asset exists on disk", () => {
    const homeDir = path.join(docsRoot, "src/app/[lang]/(home)");
    const blogDir = path.join(docsRoot, "content/blog/en");

    const relatedHrefs = en.runningCalorieCalculator.page.relatedSection.links.map(
      (item) => item.href,
    );
    expect(relatedHrefs).toContain("/treadmill-calorie-calculator");
    expect(relatedHrefs).toContain("/walking-calorie-calculator");
    expect(relatedHrefs).toContain("/cycling-calorie-calculator");
    expect(relatedHrefs).toContain("/running-pace-calculator");
    expect(relatedHrefs).toContain("/pace-charts/marathon");
    expect(relatedHrefs).toContain("/blog/what-to-eat-before-running");

    for (const href of relatedHrefs) {
      if (href.startsWith("/blog/")) {
        const slug = href.slice("/blog/".length);
        expect(
          existsSync(path.join(blogDir, `${slug}.mdx`)),
          `Missing blog post for ${href}`,
        ).toBe(true);
      } else if (href === "/pace-charts/marathon") {
        expect(
          existsSync(path.join(homeDir, "pace-charts/[distance]/page.tsx")),
        ).toBe(true);
      } else {
        const routeSlug = href.replace(/^\/+/, "");
        expect(
          existsSync(path.join(homeDir, routeSlug, "page.tsx")),
          `Missing page route for ${href}`,
        ).toBe(true);
      }
    }

    expect(
      existsSync(
        path.join(docsRoot, "public", RUNNING_CALORIE_CHART_IMAGE.slice(1)),
      ),
    ).toBe(true);
    expect(
      existsSync(
        path.join(docsRoot, "public", RUNNING_CALORIE_OG_IMAGE.slice(1)),
      ),
    ).toBe(true);
  });

  it("guards reciprocal links on multilingual /running-pace-calculator and /pace-charts/marathon so non-EN never emits /zh/running-calorie-calculator", async () => {
    const enPaceTree = await RunningPaceCalculatorPage({
      params: Promise.resolve({ lang: "en" }),
      searchParams: Promise.resolve({}),
    });
    const enPaceHrefs = collectTrackedLinkHrefs(enPaceTree);
    expect(enPaceHrefs).toContain(RUNNING_CALORIE_PATH);

    const zhPaceTree = await RunningPaceCalculatorPage({
      params: Promise.resolve({ lang: "zh" }),
      searchParams: Promise.resolve({}),
    });
    const zhPaceHrefs = collectTrackedLinkHrefs(zhPaceTree);
    expect(zhPaceHrefs).not.toContain(`/zh${RUNNING_CALORIE_PATH}`);
    expect(zhPaceHrefs).not.toContain(RUNNING_CALORIE_PATH);

    const enMarathonChart = await RacePaceChartPage({
      params: Promise.resolve({ lang: "en", distance: "marathon" }),
    });
    const enMarathonHrefs = collectTrackedLinkHrefs(enMarathonChart);
    expect(enMarathonHrefs).toContain(RUNNING_CALORIE_PATH);

    await expect(
      RacePaceChartPage({
        params: Promise.resolve({ lang: "zh", distance: "marathon" }),
      }),
    ).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");

    const jaMarathonChart = await RacePaceChartPage({
      params: Promise.resolve({ lang: "ja", distance: "marathon" }),
    });
    const jaMarathonHrefs = collectTrackedLinkHrefs(jaMarathonChart);
    expect(jaMarathonHrefs).not.toContain(`/ja${RUNNING_CALORIE_PATH}`);
    expect(jaMarathonHrefs).not.toContain(RUNNING_CALORIE_PATH);
  });
});

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import yaml from "yaml";
import { i18n } from "@/lib/i18n";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  absoluteAlternatesForPath,
  isEnglishOnlyIndexedPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  SEO_METADATA_LIMITS,
  optimizeSeoText,
  seoDisplayUnits,
} from "@/lib/seo-metadata";
import { llmGuidePages } from "@/lib/llms-catalog";

const ROUTE_PATH = "/docs/guide/garmin-connect-alternative-for-training-load";
const SLUG = "garmin-connect-alternative-for-training-load";
const CONTENT_ROOT = resolve(process.cwd(), "content/docs");
const EN_MDX_PATH = resolve(CONTENT_ROOT, `en/guide/${SLUG}.mdx`);
const NON_EN_LOCALES = i18n.languages.filter(
  (lang) => lang !== i18n.defaultLanguage,
);

function parseMdx(raw: string) {
  const match = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) {
    throw new Error("Expected YAML frontmatter in MDX file");
  }
  const frontmatter = yaml.parse(match[1]) as {
    title: string;
    description: string;
    seoTitle: string;
    seoDescription: string;
    keywords: string[];
    faq: Array<{ question: string; answer: string }>;
  };
  return { frontmatter, body: match[2] };
}

function internalRouteExistsOnDisk(rawHref: string): boolean {
  const cleanHref = rawHref.split("#")[0]?.split("?")[0] ?? "";
  if (cleanHref.startsWith("/docs")) {
    const rel = cleanHref.replace(/^\/docs\/?/, "");
    if (!rel) return existsSync(resolve(CONTENT_ROOT, "en/index.mdx"));
    return (
      existsSync(resolve(CONTENT_ROOT, `en/${rel}.mdx`)) ||
      existsSync(resolve(CONTENT_ROOT, `en/${rel}/index.mdx`))
    );
  }
  return existsSync(
    resolve(process.cwd(), `src/app/[lang]/(home)${cleanHref}/page.tsx`),
  );
}

describe("/docs/guide/garmin-connect-alternative-for-training-load SEO, content & schema contract", () => {
  const rawMdx = readFileSync(EN_MDX_PATH, "utf8");
  const { frontmatter, body } = parseMdx(rawMdx);

  it("exists strictly in English and is excluded from all non-English locales and meta.json files", () => {
    expect(existsSync(EN_MDX_PATH)).toBe(true);
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(ROUTE_PATH);
    expect(isEnglishOnlyIndexedPath(ROUTE_PATH)).toBe(true);
    expect(robotsForPublicPath("en", ROUTE_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(
      absoluteAlternatesForPath("https://www.trainingload.ai", ROUTE_PATH),
    ).toEqual({
      en: `https://www.trainingload.ai${ROUTE_PATH}`,
      "x-default": `https://www.trainingload.ai${ROUTE_PATH}`,
    });

    const enMeta = JSON.parse(
      readFileSync(resolve(CONTENT_ROOT, "en/guide/meta.json"), "utf8"),
    ) as { pages: string[] };
    expect(enMeta.pages).toContain(SLUG);

    for (const locale of NON_EN_LOCALES) {
      expect(
        existsSync(resolve(CONTENT_ROOT, `${locale}/guide/${SLUG}.mdx`)),
      ).toBe(false);
      expect(robotsForPublicPath(locale, ROUTE_PATH)).toMatchObject({
        index: false,
        follow: true,
      });
      const localeMetaPath = resolve(CONTENT_ROOT, `${locale}/guide/meta.json`);
      if (existsSync(localeMetaPath)) {
        const localeMeta = readFileSync(localeMetaPath, "utf8");
        expect(localeMeta).not.toContain(SLUG);
      }
    }
  });

  it("matches brief TDK & H1 specs within SEO_METADATA_LIMITS", () => {
    expect(frontmatter.title).toBe(
      "Garmin Connect Alternative for Serious Training Load Analysis",
    );
    expect(frontmatter.seoTitle).toBe(
      "Garmin Connect Alternative for Training Load & AI Analysis",
    );
    expect(frontmatter.seoDescription).toBe(
      "Frustrated with Garmin Connect's black-box Training Status or Connect+ paywall? Compare Garmin Connect vs. TrainingLoad.ai on PMC, CP/eFTP, FIT tools & MCP.",
    );

    const titleUnits = seoDisplayUnits(frontmatter.seoTitle);
    const descUnits = seoDisplayUnits(frontmatter.seoDescription);
    expect(titleUnits).toBeGreaterThanOrEqual(SEO_METADATA_LIMITS.title.min);
    expect(titleUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.title.max);
    expect(descUnits).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(descUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.description.max);

    const optimized = optimizeSeoText({
      locale: "en",
      context: "docs",
      optimizeShortTitle: false,
      optimizeShortDescription: false,
      title: frontmatter.seoTitle,
      description: frontmatter.seoDescription,
    });
    expect(optimized.title).toBe(frontmatter.seoTitle);
    expect(optimized.description).toBe(frontmatter.seoDescription);
  });

  it("contains required H1-H3 headings, 10-row comparison table, and natural keyword coverage", () => {
    const h1Matches = body.match(/^# .+$/gm) ?? [];
    expect(h1Matches).toEqual([
      "# Garmin Connect Alternative for Serious Training Load Analysis",
    ]);

    for (const heading of [
      "## Garmin Connect vs. TrainingLoad.ai: Feature & Data Depth Comparison",
      "## 4 Reasons Endurance Athletes Add a Better Frontend Over Garmin Connect",
      '### Transparent PMC (CTL / ATL / TSB) Instead of "Unproductive" Black-Box Labels',
      "### True Multi-Device Analytics (Garmin + Wahoo + Zwift + COROS + Apple Watch)",
      "### Deep Power & Running Threshold Tracking (CP, W', eFTP, LTHR, Aerobic Decoupling)",
      "### Open Data Access: Native MCP + Browser-Based FIT Tools + Self-Hosting",
      "## How to Bring Your Garmin Data Into TrainingLoad.ai (Cloud, FIT Files or Self-Hosted API)",
      "## Frequently Asked Questions",
    ]) {
      expect(body).toContain(heading);
    }

    // Verify 10 data rows in the comparison table
    const tableLines = body
      .split("\n")
      .filter((line) => line.trim().startsWith("|"));
    // header + separator + 10 rows = 12 pipe-delimited lines
    expect(tableLines).toHaveLength(12);

    const lowerBody = body.toLowerCase();
    const first100Words = body
      .replace(/^# .+$/m, "")
      .trim()
      .split(/\s+/)
      .slice(0, 100)
      .join(" ")
      .toLowerCase();
    expect(first100Words).toContain("garmin connect alternative");
    expect(
      lowerBody.match(/garmin connect alternative\b/g)?.length ?? 0,
    ).toBeGreaterThanOrEqual(2);
    expect(
      lowerBody.match(/garmin connect alternatives\b/g)?.length ?? 0,
    ).toBeGreaterThanOrEqual(2);
    expect(lowerBody).toContain("better app than garmin connect for data");
    expect(lowerBody).toContain("garmin training status vs ctl atl tsb");
    expect(lowerBody).toContain("garmin connect plus alternative");
  });

  it("keeps all 5 visible FAQ questions and answers 100% synced with FAQPage JSON-LD frontmatter", () => {
    expect(frontmatter.faq).toHaveLength(5);

    const faqSection = body.split("## Frequently Asked Questions")[1] ?? "";
    const parsedVisibleFaqs = [...faqSection.matchAll(/^### (.+)\n\n(.+)$/gm)].map(
      ([, question, answer]) => ({
        question: question.trim(),
        answer: answer.trim(),
      }),
    );

    expect(parsedVisibleFaqs).toEqual(frontmatter.faq);
    expect(frontmatter.faq.map((item) => item.question)).toEqual([
      "Can I use TrainingLoad.ai without uninstalling Garmin Connect?",
      'Why does Garmin Connect say "Unproductive" when my fitness is improving?',
      "Is TrainingLoad.ai a good alternative to Garmin Connect+ AI insights?",
      "Can I combine or convert Garmin .FIT files for free before uploading?",
      "Can I connect my Garmin training history to Claude or ChatGPT via MCP?",
    ]);
  });

  it("verifies every internal outbound link exists on disk and reciprocal English links are wired", () => {
    const internalLinks = [
      ...new Set(
        [...body.matchAll(/\]\((\/[^)\s]+)\)/g)].map((match) => match[1]),
      ),
    ];

    for (const requiredOutbound of [
      "/features/pmc-fitness-chart",
      "/features/effective-vo2max-trend",
      "/docs/self-host/garmin-personal-api",
      "/docs/mcp",
      "/fit-to-csv",
      "/combine-fit-files",
      "/fit-file-viewer",
      "/tcx-to-fit",
      "/pricing",
    ]) {
      expect(internalLinks).toContain(requiredOutbound);
    }

    for (const href of internalLinks) {
      expect(internalRouteExistsOnDisk(href), `broken link: ${href}`).toBe(
        true,
      );
    }

    // Reciprocal link exists in English garmin-personal-api.mdx only
    const enGarminApi = readFileSync(
      resolve(CONTENT_ROOT, "en/self-host/garmin-personal-api.mdx"),
      "utf8",
    );
    expect(enGarminApi).toContain(ROUTE_PATH);

    for (const locale of NON_EN_LOCALES) {
      const localizedApiPath = resolve(
        CONTENT_ROOT,
        `${locale}/self-host/garmin-personal-api.mdx`,
      );
      if (existsSync(localizedApiPath)) {
        expect(readFileSync(localizedApiPath, "utf8")).not.toContain(SLUG);
      }
    }

    // Reciprocal cross-links exist in English sibling comparison guides only
    for (const guide of [
      "strava-alternative-for-training-load",
      "trainingpeaks-alternative-for-training-load",
      "intervals-icu-alternative-for-training-load",
    ]) {
      const enGuide = readFileSync(
        resolve(CONTENT_ROOT, `en/guide/${guide}.mdx`),
        "utf8",
      );
      expect(enGuide).toContain(ROUTE_PATH);

      for (const locale of NON_EN_LOCALES) {
        const localizedPath = resolve(
          CONTENT_ROOT,
          `${locale}/guide/${guide}.mdx`,
        );
        if (existsSync(localizedPath)) {
          expect(readFileSync(localizedPath, "utf8")).not.toContain(SLUG);
        }
      }
    }

    // Catalog registration
    expect(
      llmGuidePages.some(
        (page) => page.path === `/api/docs-markdown/en/guide/${SLUG}`,
      ),
    ).toBe(true);
  });

  it("enforces non-EN 404 guard, single @graph WebPage+TechArticle+BreadcrumbList+FAQPage JSON-LD, and sidebar filtering", () => {
    const docsPageSource = readFileSync(
      new URL("./page.tsx", import.meta.url),
      "utf8",
    );
    const docsLayoutSource = readFileSync(
      new URL("../layout.tsx", import.meta.url),
      "utf8",
    );

    expect(docsPageSource).toContain("isEnglishOnlyIndexedPath(docsPath)");
    expect(docsPageSource).toContain("webPageSchema");
    expect(docsPageSource).toContain('"@type": "TechArticle"');
    expect(docsPageSource).toContain('"@type": "BreadcrumbList"');
    expect(docsPageSource).toContain("faqPageSchema");
    expect(docsPageSource).toContain("normalizeSchemaFaqItems(page.data.faq)");
    expect(docsPageSource).toContain("getDocsPageTree(lang)");
    expect(docsLayoutSource).toContain("getDocsPageTree(lang)");

    const sourceLib = readFileSync(
      resolve(process.cwd(), "src/lib/source.ts"),
      "utf8",
    );
    expect(sourceLib).toContain("filterDocsPageTree");
    expect(sourceLib).toContain("tree.fallback");
  });
});

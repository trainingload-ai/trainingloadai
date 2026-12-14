import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import yaml from "yaml";
import { isAiCoachSlug } from "@/lib/ai-coach-pages";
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

const ROUTE_PATH =
  "/docs/guide/chatgpt-and-claude-alternative-for-training-load";
const SLUG = "chatgpt-and-claude-alternative-for-training-load";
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
  if (cleanHref.startsWith("/ai-coach/")) {
    const coachSlug = cleanHref.replace(/^\/ai-coach\//, "");
    return (
      isAiCoachSlug(coachSlug) &&
      existsSync(
        resolve(process.cwd(), "src/app/[lang]/(home)/ai-coach/[coach]/page.tsx"),
      )
    );
  }
  return existsSync(
    resolve(process.cwd(), `src/app/[lang]/(home)${cleanHref}/page.tsx`),
  );
}

describe("/docs/guide/chatgpt-and-claude-alternative-for-training-load SEO, content & schema contract", () => {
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
      "ChatGPT & Claude as a Running Coach vs. TrainingLoad.ai",
    );
    expect(frontmatter.seoTitle).toBe(
      "ChatGPT & Claude Running Coach vs. TrainingLoad.ai (+ MCP)",
    );
    expect(frontmatter.seoDescription).toBe(
      "Using ChatGPT or Claude as a running or cycling coach? See where raw LLMs hallucinate training load—and how TrainingLoad.ai pairs real PMC math with native MCP.",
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

  it("contains required H1-H3 headings, 9-row comparison table, and natural keyword coverage", () => {
    const h1Matches = body.match(/^# .+$/gm) ?? [];
    expect(h1Matches).toEqual([
      "# ChatGPT & Claude as a Running Coach vs. TrainingLoad.ai",
    ]);

    for (const heading of [
      "## Raw ChatGPT / Claude vs. TrainingLoad.ai: 9-Point Comparison Table",
      "## 4 Concrete Ways Raw ChatGPT & Claude Fail as an Endurance Coach",
      "### 1. LLM Math Hallucinations on TSS, CTL/ATL/TSB & VDOT Paces",
      "### 2. Copy-Paste Friction & Context Window Amnesia Across a 16-Week Block",
      "### 3. Blind to Second-by-Second Aerobic Decoupling, Cadence Drift & Power Curve",
      "### 4. Text-Only Plans That Never Sync to Garmin, Zwift, or Your Training Calendar",
      "## Best of Both Worlds: Connect Your Real Training Data to Claude & ChatGPT via MCP",
      "## Try Before Connecting: Export Clean CSVs or Get an Instant Free AI Workout Review",
      "## Frequently Asked Questions",
    ]) {
      expect(body).toContain(heading);
    }

    // Verify 9 data rows in the comparison table (header + separator + 9 rows = 11 lines)
    const tableLines = body
      .split("\n")
      .filter((line) => line.trim().startsWith("|"));
    expect(tableLines).toHaveLength(11);

    const lowerBody = body.toLowerCase();
    for (const keyword of [
      "chatgpt running coach",
      "claude running coach",
      "ai running coach",
      "connect garmin to chatgpt",
      "connect garmin to claude",
      "chatgpt marathon training plan vs ai coach",
    ]) {
      expect(lowerBody).toContain(keyword);
    }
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
      "Can ChatGPT or Claude accurately calculate my CTL, ATL, TSB, or running training load?",
      "How do I connect my Garmin or Strava data to Claude or ChatGPT without manual CSV uploads?",
      "Is a dedicated AI running coach better than asking ChatGPT for a marathon training plan?",
      "Can I still use Claude Desktop or ChatGPT alongside TrainingLoad.ai?",
      "What if I only want to upload one Garmin .FIT file to test AI workout analysis?",
    ]);
  });

  it("verifies every internal outbound link exists on disk and reciprocal English links are wired", () => {
    const internalLinks = [
      ...new Set(
        [...body.matchAll(/\]\((\/[^)\s]+)\)/g)].map((match) => match[1]),
      ),
    ];

    for (const requiredOutbound of [
      "/ai-coach",
      "/ai-coach/running-coach",
      "/ai-coach/cycling-coach",
      "/docs/mcp",
      "/docs/mcp/clients/chatgpt",
      "/docs/mcp/clients/claude-desktop",
      "/free-ai-workout-review",
      "/fit-to-csv",
      "/features/pmc-fitness-chart",
    ]) {
      expect(internalLinks).toContain(requiredOutbound);
    }

    for (const href of internalLinks) {
      expect(internalRouteExistsOnDisk(href), `broken link: ${href}`).toBe(
        true,
      );
    }

    // Reciprocal link exists in English MCP use-cases guide only
    const enMcpUseCases = readFileSync(
      resolve(CONTENT_ROOT, "en/mcp/use-cases.mdx"),
      "utf8",
    );
    expect(enMcpUseCases).toContain(ROUTE_PATH);

    for (const locale of NON_EN_LOCALES) {
      const localizedPath = resolve(
        CONTENT_ROOT,
        `${locale}/mcp/use-cases.mdx`,
      );
      if (existsSync(localizedPath)) {
        expect(readFileSync(localizedPath, "utf8")).not.toContain(SLUG);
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
    expect(docsPageSource).toContain("webPageSchema(");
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

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import yaml from "yaml";
import en from "@trainingloadai/messages/docs/en.json";
import { i18n } from "@/lib/i18n";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  ENGLISH_ONLY_ROUTES,
  absoluteAlternatesForPath,
  isEnglishOnlyIndexedPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import { llmGuidePages } from "@/lib/llms-catalog";
import { normalizeSchemaFaqItems } from "@/lib/seo-schema";

const ROUTE_PATH = "/docs/mcp/prompts";
const SLUG = "prompts";
const CONTENT_ROOT = resolve(process.cwd(), "content/docs");
const EN_MDX_PATH = resolve(CONTENT_ROOT, `en/mcp/${SLUG}.mdx`);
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
  if (cleanHref.startsWith("/blog/")) {
    const rel = cleanHref.replace(/^\/blog\//, "");
    return existsSync(resolve(process.cwd(), `content/blog/en/${rel}.mdx`));
  }
  if (cleanHref.startsWith("/features/mcp/")) {
    return existsSync(
      resolve(process.cwd(), "src/app/[lang]/(home)/features/mcp/[client]/page.tsx"),
    );
  }
  return existsSync(
    resolve(process.cwd(), `src/app/[lang]/(home)${cleanHref}/page.tsx`),
  );
}

describe("/docs/mcp/prompts English-only prompt library contract", () => {
  const rawMdx = readFileSync(EN_MDX_PATH, "utf8");
  const { frontmatter, body } = parseMdx(rawMdx);

  it("is strictly English-only in route allowlists, alternates, sidebar meta, and content directory", () => {
    expect(existsSync(EN_MDX_PATH)).toBe(true);
    expect(ENGLISH_ONLY_ROUTES).toContain(ROUTE_PATH);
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
      readFileSync(resolve(CONTENT_ROOT, "en/mcp/meta.json"), "utf8"),
    ) as { pages: string[] };
    expect(enMeta.pages).toContain(SLUG);

    for (const locale of NON_EN_LOCALES) {
      expect(
        existsSync(resolve(CONTENT_ROOT, `${locale}/mcp/${SLUG}.mdx`)),
      ).toBe(false);
      expect(robotsForPublicPath(locale, ROUTE_PATH)).toMatchObject({
        index: false,
        follow: true,
      });
      const localeMetaPath = resolve(CONTENT_ROOT, `${locale}/mcp/meta.json`);
      if (existsSync(localeMetaPath)) {
        const localeMeta = JSON.parse(readFileSync(localeMetaPath, "utf8")) as {
          pages: string[];
        };
        expect(localeMeta.pages).not.toContain(SLUG);
      }
    }
  });

  it("matches exact TDK, H1, 15 copy-paste prompts, OG asset, and clean 5-Q FAQ JSON-LD parity", () => {
    expect(frontmatter.title).toBe(
      "15 Copy-Paste MCP Prompts for Endurance Training (Garmin, COROS, Strava & Apple Health)",
    );
    expect(frontmatter.seoTitle).toBe(
      "Fitness & Garmin MCP Prompts — 15 Copy-Paste AI Recipes",
    );
    expect(frontmatter.seoDescription).toBe(
      "15 copy-paste prompts for Claude, ChatGPT, and Gemini connected to TrainingLoad.ai MCP: CTL/ATL/TSB reviews, marathon pacing, fatigue adjustments, and watch sync.",
    );
    expect(frontmatter.description).toBe(frontmatter.seoDescription);
    expect(
      existsSync(resolve(process.cwd(), "public/og/docs-mcp-prompts.png")),
    ).toBe(true);

    // Verify all 15 prompts are present as fenced code blocks
    const promptHeadings = body.match(/^### Prompt \d+:/gm) ?? [];
    expect(promptHeadings).toHaveLength(15);
    const fencedTextBlocks = body.match(/^```text$/gm) ?? [];
    expect(fencedTextBlocks.length).toBeGreaterThanOrEqual(16);

    expect(body).toContain("https://api.trainingload.ai/mcp");
    expect(body).toContain("trainingloadai");
    expect(body).toContain("health:read");

    const faqSection = body.split("## Frequently Asked Questions")[1] ?? "";
    const parsedVisibleFaqs = [...faqSection.matchAll(/^### (.+)\n\n(.+)$/gm)].map(
      ([, question, answer]) => ({
        question: question.trim(),
        answer: answer.trim(),
      }),
    );

    expect(frontmatter.faq).toHaveLength(5);
    expect(parsedVisibleFaqs).toEqual(frontmatter.faq);
    expect(frontmatter.faq.map((item) => item.question)).toEqual([
      "Do these prompts work with Claude, ChatGPT, Gemini, and Cursor?",
      "Will running a plan-adjustment prompt automatically overwrite my Garmin or COROS calendar?",
      "Why do some recovery prompts ask for health:read permission?",
      "How do I get the most accurate answers from my training data via MCP?",
      "Is TrainingLoad.ai MCP free to use with these prompts?",
    ]);

    const schemaFaqs = normalizeSchemaFaqItems(frontmatter.faq);
    expect(schemaFaqs).toHaveLength(5);
    expect(JSON.stringify(schemaFaqs)).not.toContain("\\");

    // Ensure zero unescaped currency $ or tilde ~ triggers KaTeX or GFM <del>
    expect(body).not.toMatch(/(?<!\\)\$\d/);
    expect(body).not.toContain("~");
  });

  it("verifies all internal links exist on disk, breadcrumb messages, catalog registration, and zero banned strings", () => {
    const internalLinks = [
      ...new Set(
        [...body.matchAll(/\]\((\/[^)\s]+)\)/g)].map((match) => match[1]!),
      ),
    ];

    for (const requiredOutbound of [
      "/features/mcp",
      "/features/mcp/garmin",
      "/features/mcp/claude",
      "/features/mcp/chatgpt",
      "/docs/mcp/connect",
      "/docs/mcp/resources-and-prompts",
      "/blog/best-fitness-mcp-servers",
      "/trust",
      "/carb-loading-calculator",
      "/sweat-rate-calculator",
      "/heat-adjusted-pace-calculator",
      "/altitude-pace-calculator",
      "/ftp-calculator",
      "/watts-per-kg-calculator",
    ]) {
      expect(internalLinks).toContain(requiredOutbound);
    }

    for (const href of internalLinks) {
      expect(internalRouteExistsOnDisk(href), `broken link: ${href}`).toBe(
        true,
      );
    }

    expect(en.docsMcpPrompts).toMatchObject({
      home: "Home",
      docs: "Docs",
      mcp: "MCP",
      breadcrumbTitle: "Coach Prompts",
      publisher: "TrainingLoad.ai",
    });

    expect(
      llmGuidePages.some(
        (page) => page.path === "/api/docs-markdown/en/mcp/prompts",
      ),
    ).toBe(true);

    const combined = `${rawMdx}\n${JSON.stringify(en.docsMcpPrompts)}`;
    expect(combined).not.toMatch(/\bSOC\s*2\b/i);
    expect(combined).not.toMatch(/\bISO\s*27001\b/i);
    expect(combined).not.toMatch(/\bHIPAA\b/i);
    expect(combined).not.toMatch(/\bCASA\b/i);
    expect(combined).not.toMatch(/\bMCP\s*v4\b|\bv4\b/i);
    expect(combined).not.toMatch(/\bBeta\b/i);
    expect(combined).not.toContain("Trainingload.ai");
    expect(combined.replace(/GitHub/g, "")).not.toMatch(/\bHub\b/i);
  });
});

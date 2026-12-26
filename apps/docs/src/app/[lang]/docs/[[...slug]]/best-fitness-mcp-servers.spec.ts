import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import yaml from "yaml";
import { i18n } from "@/lib/i18n";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  ENGLISH_ONLY_ROUTES,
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

const ROUTE_PATH = "/docs/guide/best-fitness-mcp-servers";
const SLUG = "best-fitness-mcp-servers";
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

describe("/docs/guide/best-fitness-mcp-servers SEO, content & schema contract", () => {
  const rawMdx = readFileSync(EN_MDX_PATH, "utf8");
  const { frontmatter, body } = parseMdx(rawMdx);

  it("exists strictly in English and is excluded from all 9 non-English locales and meta.json files", () => {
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

  it("matches exact TDK & H1 specs within SEO_METADATA_LIMITS", () => {
    expect(frontmatter.title).toBe(
      "Best Fitness & Garmin MCP Servers in 2026: Architecture, Privacy & Pricing Compared",
    );
    expect(frontmatter.seoTitle).toBe(
      "Best Fitness & Garmin MCP Servers (2026) — Honest Guide",
    );
    expect(frontmatter.seoDescription).toBe(
      "Compare the best fitness and Garmin MCP servers in 2026: open-source vs paid SaaS vs local DIY scripts, OAuth 2.1 security, training load math, and watch sync.",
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

  it("contains required comparison matrix, quick start command, truthful boundaries, and zero banned claims", () => {
    expect(body).toContain("https://api.trainingload.ai/mcp");
    expect(body).toContain(
      "claude mcp add --transport http trainingloadai https://api.trainingload.ai/mcp",
    );
    expect(body).toContain("AGPL-3.0");
    expect(body).toContain("AthleteData.health");
    expect(body).toContain("Freddy.coach");
    expect(body).toContain("training:read");
    expect(body).toContain("health:read");

    // Zero fabrication, brand casing & anti-slop guard
    expect(rawMdx).not.toMatch(/\bSOC\s*2\b/i);
    expect(rawMdx).not.toMatch(/\bISO\s*27001\b/i);
    expect(rawMdx).not.toMatch(/\bHIPAA\b/i);
    expect(rawMdx).not.toMatch(/\bCASA\b/i);
    expect(rawMdx).not.toMatch(/\bMCP\s*v4\b|\bv4\b/i);
    expect(rawMdx).not.toMatch(/\bBeta\b/i);
    expect(rawMdx).not.toContain("Trainingload.ai");
    expect(rawMdx.replace(/GitHub/g, "")).not.toMatch(/\bHub\b/i);
  });

  it("keeps all 5 visible FAQ questions and answers 100% synced with FAQPage JSON-LD frontmatter", () => {
    expect(frontmatter.faq).toHaveLength(5);

    const faqSection = body.split("## Frequently Asked Questions")[1] ?? "";
    const parsedVisibleFaqs = [...faqSection.matchAll(/^### (.+)\n\n(.+)$/gm)].map(
      ([, question, answer]) => ({
        question: question.trim().replace(/\\\$/g, "$"),
        answer: answer.trim().replace(/\\\$/g, "$"),
      }),
    );

    expect(parsedVisibleFaqs).toEqual(frontmatter.faq);
    // Ensure currency $ and approximation ~ in MDX body are escaped to prevent remark-math/KaTeX
    // and GFM single-tilde <del> strikethrough corruption, while YAML frontmatter stays clean.
    expect(body).not.toMatch(/(?<!\\)\$\d/);
    expect(body).not.toMatch(/(?<!\\)~\S/);
    expect(JSON.stringify(frontmatter.faq)).not.toContain("\\");
    expect(frontmatter.faq.map((item) => item.question)).toEqual([
      "What is the best free Garmin MCP server for Claude and ChatGPT?",
      "Is it safe to connect Garmin or Apple Health to an MCP server?",
      "Why use a remote OAuth 2.1 MCP server instead of a local Python Garmin script?",
      "Can a fitness MCP server push workouts back to my Garmin or COROS watch?",
      "Can I self-host a fitness MCP server or run my training data locally?",
    ]);
  });

  it("verifies every internal outbound link exists on disk and catalog & breadcrumb wiring exist", () => {
    const internalLinks = [
      ...new Set(
        [...body.matchAll(/\]\((\/[^)\s]+)\)/g)].map((match) => match[1]!),
      ),
    ];

    for (const requiredOutbound of [
      "/docs/self-host/garmin-personal-api",
      "/features/mcp",
      "/features/mcp/garmin",
      "/features/mcp/claude",
      "/features/mcp/chatgpt",
      "/docs/mcp/security",
      "/trust",
      "/blog/whoop-vs-garmin",
    ]) {
      expect(internalLinks).toContain(requiredOutbound);
    }

    for (const href of internalLinks) {
      expect(internalRouteExistsOnDisk(href), `broken link: ${href}`).toBe(
        true,
      );
    }

    expect(
      llmGuidePages.some(
        (page) => page.path === `/api/docs-markdown/en/guide/${SLUG}`,
      ),
    ).toBe(true);

    const docsPageSource = readFileSync(
      new URL("./page.tsx", import.meta.url),
      "utf8",
    );
    expect(docsPageSource).toContain("guide/best-fitness-mcp-servers");
    expect(docsPageSource).toContain("Best Fitness MCP Servers");
  });
});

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
  robotsForPublicPath,
} from "@/lib/locale-url";

const ROUTE_PATH = "/blog/whoop-vs-garmin";
const SLUG = "whoop-vs-garmin";
const EN_MDX_PATH = resolve(process.cwd(), `content/blog/en/${SLUG}.mdx`);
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
    seoTitle: string;
    description: string;
    author: string;
    authorType: string;
    date: string;
    socialImage: string;
    tags: string[];
  };
  return { frontmatter, body: match[2] };
}

function internalRouteExistsOnDisk(rawHref: string): boolean {
  const cleanHref = rawHref.split("#")[0]?.split("?")[0] ?? "";
  if (cleanHref.startsWith("/docs")) {
    const rel = cleanHref.replace(/^\/docs\/?/, "");
    if (!rel) return existsSync(resolve(process.cwd(), "content/docs/en/index.mdx"));
    return (
      existsSync(resolve(process.cwd(), `content/docs/en/${rel}.mdx`)) ||
      existsSync(resolve(process.cwd(), `content/docs/en/${rel}/index.mdx`))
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

describe("/blog/whoop-vs-garmin English-only article contract", () => {
  const rawMdx = readFileSync(EN_MDX_PATH, "utf8");
  const { frontmatter, body } = parseMdx(rawMdx);

  it("is strictly English-only in route allowlists, alternates, and content directory", () => {
    expect(existsSync(EN_MDX_PATH)).toBe(true);
    expect(ENGLISH_ONLY_ROUTES).toContain(ROUTE_PATH);
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(ROUTE_PATH);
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

    for (const locale of NON_EN_LOCALES) {
      expect(
        existsSync(resolve(process.cwd(), `content/blog/${locale}/${SLUG}.mdx`)),
      ).toBe(false);
      expect(robotsForPublicPath(locale, ROUTE_PATH)).toMatchObject({
        index: false,
        follow: true,
      });
    }
  });

  it("matches exact TDK, H1, OG image, and 5-Q FAQ parity with JSON-LD messages", () => {
    expect(frontmatter.title).toBe(
      "WHOOP vs Garmin for Runners & Cyclists: An Honest 2026 Comparison",
    );
    expect(frontmatter.seoTitle).toBe(
      "WHOOP vs Garmin (2026): Which Is Better for Endurance Data?",
    );
    expect(frontmatter.description).toBe(
      "Honest WHOOP vs Garmin comparison for runners, cyclists, and triathletes: GPS accuracy, HRV recovery, 3-year cost, and how to use your data with AI coaches.",
    );
    expect(frontmatter.author).toBe("TrainingLoad.ai Editorial Team");
    expect(frontmatter.socialImage).toBe("/og/blog-whoop-vs-garmin.png");
    expect(
      existsSync(resolve(process.cwd(), "public/og/blog-whoop-vs-garmin.png")),
    ).toBe(true);

    const faqSection = body.split("## Frequently Asked Questions")[1] ?? "";
    const parsedVisibleFaqs = [...faqSection.matchAll(/^### (.+)\n\n(.+)$/gm)].map(
      ([, question, answer]) => ({
        question: question.trim().replace(/\\\$/g, "$"),
        answer: answer.trim().replace(/\\\$/g, "$"),
      }),
    );

    expect(parsedVisibleFaqs).toHaveLength(5);
    expect(parsedVisibleFaqs).toEqual(en.blogWhoopVsGarmin.faq);
    // Ensure currency $ and approximation ~ in MDX body are escaped to prevent remark-math/KaTeX
    // and GFM single-tilde <del> strikethrough corruption, while JSON-LD FAQ copy stays clean.
    expect(body).not.toMatch(/(?<!\\)\$\d/);
    expect(body).not.toMatch(/(?<!\\)~\S/);
    expect(JSON.stringify(en.blogWhoopVsGarmin.faq)).not.toContain("\\");
    expect(parsedVisibleFaqs.map((item) => item.question)).toEqual([
      "Is WHOOP or Garmin better for marathon and triathlon training?",
      "Is Garmin HRV as accurate as WHOOP for recovery tracking?",
      "Why do some runners wear both a WHOOP band and a Garmin watch?",
      "How does the 3-year cost of WHOOP compare to a Garmin watch?",
      "Can I analyze my Garmin training load and recovery with Claude or ChatGPT?",
    ]);
  });

  it("verifies all internal links exist on disk and enforces zero banned claims or casing leaks", () => {
    const internalLinks = [
      ...new Set(
        [...body.matchAll(/\]\((\/[^)\s]+)\)/g)].map((match) => match[1]!),
      ),
    ];

    for (const requiredOutbound of [
      "/blog/hrv-numbers-by-age",
      "/features/mcp/garmin",
      "/blog/what-are-ctl-atl-tsb",
      "/docs/guide/garmin-connect-alternative-for-training-load",
      "/ai-coach",
      "/docs/guide/best-fitness-mcp-servers",
      "/trust",
    ]) {
      expect(internalLinks).toContain(requiredOutbound);
    }

    for (const href of internalLinks) {
      expect(internalRouteExistsOnDisk(href), `broken link: ${href}`).toBe(
        true,
      );
    }

    const combined = `${rawMdx}\n${JSON.stringify(en.blogWhoopVsGarmin)}`;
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

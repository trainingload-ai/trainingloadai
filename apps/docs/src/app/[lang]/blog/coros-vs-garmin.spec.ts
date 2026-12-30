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
import { llmFreeToolPages } from "@/lib/llms-catalog";
import { buildBlogRssFeed } from "@/lib/rss";
import { normalizeSchemaFaqItems } from "@/lib/seo-schema";

const ROUTE_PATH = "/blog/coros-vs-garmin";
const SLUG = "coros-vs-garmin";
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

describe("/blog/coros-vs-garmin English-only article contract", () => {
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

  it("matches exact TDK, H1, OG image, escaped currency/tilde hygiene, RSS feed, and 5-Q FAQ parity", () => {
    expect(frontmatter.title).toBe(
      "COROS vs Garmin in 2026: Battery, GPS, Training Load & Ecosystem Compared",
    );
    expect(frontmatter.seoTitle).toBe(
      "COROS vs Garmin (2026): Which Watch Wins for Runners?",
    );
    expect(frontmatter.description).toBe(
      "Honest COROS vs Garmin comparison for runners, trail athletes, and triathletes: battery life, GPS accuracy, training load metrics, price, and switching data.",
    );
    expect(frontmatter.author).toBe("TrainingLoad.ai Editorial Team");
    expect(frontmatter.socialImage).toBe("/og/blog-coros-vs-garmin.png");
    expect(
      existsSync(resolve(process.cwd(), "public/og/blog-coros-vs-garmin.png")),
    ).toBe(true);

    expect(body).not.toMatch(/^# /m);

    const faqSection = body.split("## Frequently Asked Questions")[1] ?? "";
    const parsedVisibleFaqs = [...faqSection.matchAll(/^### (.+)\n\n(.+)$/gm)].map(
      ([, question, answer]) => ({
        question: question.trim().replace(/\\\$/g, "$"),
        answer: answer.trim().replace(/\\\$/g, "$"),
      }),
    );

    expect(parsedVisibleFaqs).toHaveLength(5);
    expect(parsedVisibleFaqs).toEqual(en.blogCorosVsGarmin.faq);
    expect(body).not.toMatch(/(?<!\\)\$\d/);
    expect(body).not.toContain("~");

    const schemaFaqs = normalizeSchemaFaqItems(en.blogCorosVsGarmin.faq);
    expect(schemaFaqs).toHaveLength(5);
    expect(JSON.stringify(schemaFaqs)).not.toContain("\\");
    expect(parsedVisibleFaqs.map((item) => item.question)).toEqual([
      "Is COROS or Garmin more accurate for GPS and marathon pacing?",
      "Which is better value: COROS PACE 3 / PACE Pro or Garmin Forerunner 265?",
      "Can I move my historical workouts from Garmin to COROS without losing training load trends?",
      "Which is better for triathlon and cycling: COROS or Garmin?",
      "Can I connect both Garmin and COROS data to Claude or ChatGPT via MCP?",
    ]);

    const rssXml = buildBlogRssFeed([
      { path: `en/${SLUG}`, slugs: [SLUG], data: frontmatter },
    ]);
    expect(rssXml).toContain(`https://www.trainingload.ai${ROUTE_PATH}`);
  });

  it("verifies all internal links exist on disk, catalog wiring, and zero banned claims", () => {
    const internalLinks = [
      ...new Set(
        [...body.matchAll(/\]\((\/[^)\s]+)\)/g)].map((match) => match[1]!),
      ),
    ];

    for (const requiredOutbound of [
      "/features/mcp/coros",
      "/features/mcp/garmin",
      "/blog/whoop-vs-garmin",
      "/blog/best-fitness-mcp-servers",
      "/blog/what-are-ctl-atl-tsb",
      "/training-load",
      "/fit-file-viewer",
    ]) {
      expect(internalLinks).toContain(requiredOutbound);
    }

    for (const href of internalLinks) {
      expect(internalRouteExistsOnDisk(href), `broken link: ${href}`).toBe(
        true,
      );
    }

    expect(
      llmFreeToolPages.some((page) => page.path === ROUTE_PATH),
    ).toBe(true);

    const combined = `${rawMdx}\n${JSON.stringify(en.blogCorosVsGarmin)}`;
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

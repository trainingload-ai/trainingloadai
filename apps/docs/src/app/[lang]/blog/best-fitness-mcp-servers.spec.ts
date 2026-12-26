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

const ROUTE_PATH = "/blog/best-fitness-mcp-servers";
const OLD_DOCS_PATH = "/docs/guide/best-fitness-mcp-servers";
const SLUG = "best-fitness-mcp-servers";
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

describe("/blog/best-fitness-mcp-servers English-only article contract", () => {
  const rawMdx = readFileSync(EN_MDX_PATH, "utf8");
  const { frontmatter, body } = parseMdx(rawMdx);

  it("lives strictly under /blog in English and is removed from /docs/guide and all non-English locales", () => {
    expect(existsSync(EN_MDX_PATH)).toBe(true);
    expect(
      existsSync(resolve(process.cwd(), `content/docs/en/guide/${SLUG}.mdx`)),
    ).toBe(false);
    const enGuideMeta = readFileSync(
      resolve(process.cwd(), "content/docs/en/guide/meta.json"),
      "utf8",
    );
    expect(enGuideMeta).not.toContain(SLUG);

    expect(ENGLISH_ONLY_ROUTES).toContain(ROUTE_PATH);
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(ROUTE_PATH);
    expect(ENGLISH_ONLY_ROUTES).not.toContain(OLD_DOCS_PATH);
    expect(ENGLISH_ONLY_INDEXED_PATHS).not.toContain(OLD_DOCS_PATH);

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

  it("matches exact TDK, H1, OG image, escaped currency/tilde hygiene, and 5-Q FAQ parity", () => {
    expect(frontmatter.title).toBe(
      "Best Fitness & Garmin MCP Servers in 2026: Architecture, Privacy & Pricing Compared",
    );
    expect(frontmatter.seoTitle).toBe(
      "Best Fitness & Garmin MCP Servers (2026) — Honest Guide",
    );
    expect(frontmatter.description).toBe(
      "Compare the best fitness and Garmin MCP servers in 2026: open-source vs paid SaaS vs local DIY scripts, OAuth 2.1 security, training load math, and watch sync.",
    );
    expect(frontmatter.author).toBe("TrainingLoad.ai Editorial Team");
    expect(frontmatter.socialImage).toBe("/og/blog-best-fitness-mcp-servers.png");
    expect(
      existsSync(resolve(process.cwd(), "public/og/blog-best-fitness-mcp-servers.png")),
    ).toBe(true);

    expect(body).not.toMatch(/^# /m);
    expect(body).toContain("https://api.trainingload.ai/mcp");
    expect(body).toContain(
      "claude mcp add --transport http trainingloadai https://api.trainingload.ai/mcp",
    );
    expect(body).toContain("AGPL-3.0");
    expect(body).toContain("AthleteData.health");
    expect(body).toContain("Freddy.coach");
    expect(body).toContain("training:read");
    expect(body).toContain("health:read");

    const faqSection = body.split("## Frequently Asked Questions")[1] ?? "";
    const parsedVisibleFaqs = [...faqSection.matchAll(/^### (.+)\n\n(.+)$/gm)].map(
      ([, question, answer]) => ({
        question: question.trim().replace(/\\\$/g, "$"),
        answer: answer.trim().replace(/\\\$/g, "$"),
      }),
    );

    expect(parsedVisibleFaqs).toHaveLength(5);
    expect(parsedVisibleFaqs).toEqual(en.blogBestFitnessMcpServers.faq);
    expect(body).not.toMatch(/(?<!\\)\$\d/);
    expect(body).not.toMatch(/(?<!\\)~\S/);
    expect(JSON.stringify(en.blogBestFitnessMcpServers.faq)).not.toContain("\\");
    expect(parsedVisibleFaqs.map((item) => item.question)).toEqual([
      "What is the best free Garmin MCP server for Claude and ChatGPT?",
      "Is it safe to connect Garmin or Apple Health to an MCP server?",
      "Why use a remote OAuth 2.1 MCP server instead of a local Python Garmin script?",
      "Can a fitness MCP server push workouts back to my Garmin or COROS watch?",
      "Can I self-host a fitness MCP server or run my training data locally?",
    ]);
  });

  it("verifies all internal links exist on disk, catalog wiring, and zero banned claims", () => {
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
      llmFreeToolPages.some((page) => page.path === ROUTE_PATH),
    ).toBe(true);

    const combined = `${rawMdx}\n${JSON.stringify(en.blogBestFitnessMcpServers)}`;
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

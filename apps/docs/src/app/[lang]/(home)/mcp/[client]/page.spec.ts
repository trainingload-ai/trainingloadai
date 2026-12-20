import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  ENGLISH_ONLY_ROUTES,
  absoluteAlternatesForPath,
  isLocaleAllowedForPath,
  seoIndexedLanguagesForPath,
} from "@/lib/locale-url";
import {
  MCP_ENDPOINT_URL,
  MCP_SETUP_GUIDE_URL,
  MCP_VERIFIED_TOOL_NAMES,
} from "@/lib/mcp-landing";
import {
  collectClientPageSnippets,
  MCP_CLIENT_PAGE_CONFIGS,
  MCP_CLIENT_PAGE_PATHS,
  MCP_CLIENT_PAGE_SLUGS,
  type McpClientPageSlug,
} from "@/lib/mcp-client-pages";
import { normalizeSchemaFaqItems } from "@/lib/seo-schema";
import proxy from "@/proxy";

vi.mock("fumadocs-core/i18n/middleware", () => ({
  createI18nMiddleware: () => () => new Response(null, { status: 200 }),
}));

vi.mock("@/lib/source", () => ({
  source: {
    getPage: () => undefined,
    generateParams: () => [],
  },
}));

vi.mock("@/lib/blog-source", () => ({
  blogSource: { getPage: () => undefined },
  blogAlternatesForSlug: () => ({}),
  blogIndexAlternates: () => ({}),
  generateNativeBlogParams: () => [],
  getNativeBlogLanguages: () => [],
  getNativeBlogPages: () => [],
}));

const notFoundMock = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});

vi.mock("next/navigation", () => ({
  notFound: () => notFoundMock(),
}));

const enMessages = JSON.parse(
  fs.readFileSync(
    path.resolve(process.cwd(), "../../packages/messages/docs/en.json"),
    "utf8",
  ),
);

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: vi.fn(async ({ namespace }: { namespace?: string }) => {
    const base = namespace
      ? namespace.split(".").reduce<unknown>((acc, key) => {
          if (acc && typeof acc === "object") {
            return (acc as Record<string, unknown>)[key];
          }
          return undefined;
        }, enMessages)
      : enMessages;
    const fn = (key: string) => {
      const value = key.split(".").reduce<unknown>((acc, seg) => {
        if (acc && typeof acc === "object") {
          return (acc as Record<string, unknown>)[seg];
        }
        return undefined;
      }, base);
      return typeof value === "string" ? value : key;
    };
    fn.raw = (key: string) =>
      key.split(".").reduce<unknown>((acc, seg) => {
        if (acc && typeof acc === "object") {
          return (acc as Record<string, unknown>)[seg];
        }
        return undefined;
      }, base);
    return fn;
  }),
}));

import sitemap from "@/app/sitemap";
import { generateMetadata, generateStaticParams } from "./page";

const DOCS_ROOT = process.cwd();
const MESSAGES_DIR = path.resolve(DOCS_ROOT, "../../packages/messages/docs");

const NON_ENGLISH_LOCALES = [
  "zh",
  "zh-hant",
  "ja",
  "de",
  "es",
  "fr",
  "it",
  "ko",
  "pt-BR",
] as const;

const EXPECTED_SEO: Record<
  McpClientPageSlug,
  {
    canonical: string;
    title: string;
    description: string;
    h1: string;
    heroCommand: string;
  }
> = {
  "claude-code": {
    canonical: "https://www.trainingload.ai/mcp/claude-code",
    title: "Claude Code MCP Server for Garmin & Strava | TrainingLoad.ai",
    description:
      "Connect Claude Code to Garmin, COROS & Strava through the TrainingLoad.ai MCP hub. One CLI command, OAuth 2.1, 23 endurance tools, and confirmable plan edits.",
    h1: "Connect Claude Code to Your Endurance Training Hub via MCP",
    heroCommand:
      "claude mcp add --transport http --scope user trainingloadai https://api.trainingload.ai/mcp",
  },
  codex: {
    canonical: "https://www.trainingload.ai/mcp/codex",
    title: "Codex MCP Server for Garmin & Training Load | TrainingLoad.ai",
    description:
      "Add the TrainingLoad.ai MCP server to OpenAI Codex CLI. Sync Garmin, COROS & Strava once, query CTL/ATL/TSB with 23 tools, and approve workout edits safely.",
    h1: "Connect Codex CLI to Your Endurance Training Hub via MCP",
    heroCommand:
      "codex mcp add trainingloadai --url https://api.trainingload.ai/mcp",
  },
  gemini: {
    canonical: "https://www.trainingload.ai/mcp/gemini",
    title: "Gemini MCP Server for Garmin, COROS & Strava | TrainingLoad.ai",
    description:
      "Connect Gemini CLI or Gemini App to Garmin, COROS & Strava via TrainingLoad.ai MCP. Manage training load, plans & OAuth 2.1 permissions from one endurance hub.",
    h1: "Connect Gemini to Your Endurance Training Hub via MCP",
    heroCommand:
      "gemini mcp add --transport http trainingloadai https://api.trainingload.ai/mcp",
  },
};

function readLeafStrings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(readLeafStrings);
  if (value && typeof value === "object") {
    return Object.values(value).flatMap(readLeafStrings);
  }
  return [];
}

function routeExistsInDocs(href: string): boolean {
  if (href.startsWith("/docs/")) {
    const slug = href.slice("/docs/".length);
    const mdxPath = path.join(DOCS_ROOT, "content/docs/en", `${slug}.mdx`);
    const indexPath = path.join(
      DOCS_ROOT,
      "content/docs/en",
      slug,
      "index.mdx",
    );
    return fs.existsSync(mdxPath) || fs.existsSync(indexPath);
  }
  if (href.startsWith("/mcp/")) {
    const slug = href.slice("/mcp/".length);
    return (MCP_CLIENT_PAGE_SLUGS as readonly string[]).includes(slug);
  }
  const routeSegment = href.replace(/^\/+/, "");
  const pagePath = path.join(
    DOCS_ROOT,
    "src/app/[lang]/(home)",
    routeSegment,
    "page.tsx",
  );
  return fs.existsSync(pagePath);
}

describe("Batch 6 MCP client subpages (/mcp/claude-code, /mcp/codex, /mcp/gemini)", () => {
  it("enforces exact TDK, unique H1, zero forbidden labels, and zero bare trainingload server IDs in en.json", () => {
    const enJson = JSON.parse(
      fs.readFileSync(path.join(MESSAGES_DIR, "en.json"), "utf8"),
    );
    const mcpClientPages = enJson.mcpClientPages;
    expect(mcpClientPages).toBeDefined();

    const forbiddenPatterns = [
      /\bMCP[\s-]?v4\b/i,
      /\bv4\b/i,
      /\bBeta\b/i,
      /\btrainingload\b(?!\.ai)/i,
      /\bget_training_snapshot\b/,
      /\bcompare_training_periods\b/,
      /\blist_planned_workouts\b/,
    ];

    for (const text of readLeafStrings(mcpClientPages)) {
      expect(text.trim().length).toBeGreaterThan(0);
      for (const pattern of forbiddenPatterns) {
        expect(text, `Forbidden token matched in en.json: ${text}`).not.toMatch(
          pattern,
        );
      }
    }

    expect(mcpClientPages.common.catalogSummary).toBe(
      "23 MCP tools · 6 resources · 5 prompts · 11 OAuth 2.1 scopes",
    );

    const seenTitles = new Set<string>();
    const seenH1s = new Set<string>();

    for (const slug of MCP_CLIENT_PAGE_SLUGS) {
      const clientCopy = mcpClientPages.clients[slug];
      const expected = EXPECTED_SEO[slug];
      const config = MCP_CLIENT_PAGE_CONFIGS[slug];

      expect(clientCopy.metadata.title).toBe(expected.title);
      expect(clientCopy.metadata.description).toBe(expected.description);
      expect(clientCopy.hero.h1).toBe(expected.h1);
      expect(config.heroCommand).toBe(expected.heroCommand);
      expect(config.endpointUrl).toBe(MCP_ENDPOINT_URL);
      expect(config.setupGuideUrl).toBe(MCP_SETUP_GUIDE_URL);
      expect(config.serverId).toBe("trainingloadai");

      seenTitles.add(clientCopy.metadata.title);
      seenH1s.add(clientCopy.hero.h1);

      expect(clientCopy.comparison.rows).toHaveLength(3);
      expect(clientCopy.faq.items).toHaveLength(5);

      const schemaFaqs = normalizeSchemaFaqItems(clientCopy.faq.items);
      expect(schemaFaqs).toHaveLength(5);
      for (const item of schemaFaqs) {
        expect(item).toMatchObject({
          "@type": "Question",
          name: expect.any(String),
          acceptedAnswer: {
            "@type": "Answer",
            text: expect.any(String),
          },
        });
        expect(item).not.toHaveProperty("question");
        expect(item).not.toHaveProperty("answer");
      }
    }

    expect(seenTitles.size).toBe(3);
    expect(seenH1s.size).toBe(3);
  });

  it("returns exact rendered Metadata for EN and throws notFound() for all 9 non-English locales and unknown slugs", async () => {
    for (const slug of MCP_CLIENT_PAGE_SLUGS) {
      const expected = EXPECTED_SEO[slug];
      const metadata = await generateMetadata({
        params: Promise.resolve({ lang: "en", client: slug }),
      });

      expect(metadata.title).toBe(expected.title);
      expect(metadata.description).toBe(expected.description);
      expect(metadata.alternates).toEqual({
        canonical: expected.canonical,
        languages: {
          en: expected.canonical,
          "x-default": expected.canonical,
        },
      });
      expect(metadata.robots).toMatchObject({
        index: true,
        follow: true,
      });

      for (const locale of NON_ENGLISH_LOCALES) {
        await expect(
          generateMetadata({
            params: Promise.resolve({ lang: locale, client: slug }),
          }),
        ).rejects.toThrow("NEXT_NOT_FOUND");
      }
    }

    await expect(
      generateMetadata({
        params: Promise.resolve({ lang: "en", client: "nonexistent-client" }),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("verifies 100% of referenced MCP tool names against the live 23-tool registry and tools.mdx", () => {
    const toolsMdx = fs.readFileSync(
      path.join(DOCS_ROOT, "content/docs/en/mcp/tools.mdx"),
      "utf8",
    );
    const liveTools = new Set(
      [...toolsMdx.matchAll(/^## `([a-z0-9_]+)`$/gm)].map((match) => match[1]),
    );
    expect(liveTools.size).toBe(23);
    expect(liveTools).toEqual(new Set(MCP_VERIFIED_TOOL_NAMES));

    for (const slug of MCP_CLIENT_PAGE_SLUGS) {
      const config = MCP_CLIENT_PAGE_CONFIGS[slug];
      expect(config.prompts).toHaveLength(4);
      for (const prompt of config.prompts) {
        expect(prompt.tools.length).toBeGreaterThan(0);
        for (const tool of prompt.tools) {
          expect(
            liveTools.has(tool),
            `Unverified tool "${tool}" on /mcp/${slug}/${prompt.id}`,
          ).toBe(true);
        }
      }

      const snippets = collectClientPageSnippets(config);
      expect(snippets.length).toBeGreaterThanOrEqual(2);
      for (const snippet of snippets) {
        expect(snippet.code).toContain(MCP_ENDPOINT_URL);
        expect(snippet.code).not.toMatch(/\btrainingload\b(?!\.ai)/i);
        if (snippet.language !== "url") {
          expect(snippet.code).toContain("trainingloadai");
        }
      }
    }
  });

  it("registers all 3 routes as strictly English-only in routing, proxy, and sitemap (+3 EN URLs, 0 non-EN URLs)", async () => {
    expect(MCP_CLIENT_PAGE_PATHS).toEqual([
      "/mcp/claude-code",
      "/mcp/codex",
      "/mcp/gemini",
    ]);

    expect(generateStaticParams()).toEqual([
      { lang: "en", client: "claude-code" },
      { lang: "en", client: "codex" },
      { lang: "en", client: "gemini" },
    ]);

    const entries = await sitemap();
    const urls = entries.map((entry) => entry.url);
    const mcpSitemapEntries = entries.filter((entry) =>
      entry.url.includes("/mcp/"),
    );
    expect(mcpSitemapEntries.map((entry) => entry.url).sort()).toEqual([
      "https://www.trainingload.ai/mcp/claude-code",
      "https://www.trainingload.ai/mcp/codex",
      "https://www.trainingload.ai/mcp/gemini",
    ]);

    for (const slug of MCP_CLIENT_PAGE_SLUGS) {
      const routePath = `/mcp/${slug}`;
      const canonical = EXPECTED_SEO[slug].canonical;

      expect(ENGLISH_ONLY_ROUTES).toContain(routePath);
      expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(routePath);
      expect(isLocaleAllowedForPath("en", routePath)).toBe(true);
      expect(seoIndexedLanguagesForPath(routePath)).toEqual(["en"]);
      expect(
        absoluteAlternatesForPath("https://www.trainingload.ai", routePath),
      ).toEqual({
        en: canonical,
        "x-default": canonical,
      });

      const entry = entries.find((item) => item.url === canonical);
      expect(entry).toBeDefined();
      expect(entry?.alternates?.languages).toEqual({
        en: canonical,
        "x-default": canonical,
      });

      for (const locale of NON_ENGLISH_LOCALES) {
        expect(isLocaleAllowedForPath(locale, routePath)).toBe(false);
        expect(urls).not.toContain(
          `https://www.trainingload.ai/${locale}${routePath}`,
        );

        const response = proxy(
          new NextRequest(`https://www.trainingload.ai${routePath}`, {
            headers: { cookie: `NEXT_LOCALE=${locale}` },
          }),
          {} as never,
        ) as Response;
        expect(response.status).toBe(200);
        expect(response.headers.get("location")).toBeNull();
        expect(response.headers.get("x-middleware-rewrite")).toBe(
          `https://www.trainingload.ai/en${routePath}`,
        );
      }
    }
  });

  it("resolves 100% of internal links and enforces zero <select>, zero green-dot badges, and zero forbidden labels in source", () => {
    for (const slug of MCP_CLIENT_PAGE_SLUGS) {
      const config = MCP_CLIENT_PAGE_CONFIGS[slug];
      expect(routeExistsInDocs(config.docsGuideHref)).toBe(true);
      for (const link of config.relatedLinks) {
        expect(
          routeExistsInDocs(link.href),
          `Broken internal link ${link.href} on /mcp/${slug}`,
        ).toBe(true);
      }
    }

    const pageSource = fs.readFileSync(
      path.join(DOCS_ROOT, "src/app/[lang]/(home)/mcp/[client]/page.tsx"),
      "utf8",
    );
    const switcherSource = fs.readFileSync(
      path.join(DOCS_ROOT, "src/components/mcp/McpClientSetupSwitcher.tsx"),
      "utf8",
    );
    const configSource = fs.readFileSync(
      path.join(DOCS_ROOT, "src/lib/mcp-client-pages.ts"),
      "utf8",
    );

    expect(pageSource.match(/<h1\b/g)?.length).toBe(1);
    expect(pageSource).toContain("notFound()");
    expect(pageSource).toContain("JsonLd");
    expect(pageSource).toContain("webApplicationSchema");
    expect(pageSource).toContain("breadcrumbSchema");
    expect(pageSource).toContain("faqPageSchema");
    expect(pageSource).toContain("normalizeSchemaFaqItems");
    expect(pageSource).toContain("highlightMcpSnippetList");
    expect(pageSource).toContain("McpSourceBrandIcon");
    expect(pageSource).toContain("McpClientBrandBadge");

    expect(switcherSource).toContain("CodeBlock");
    expect(switcherSource).toContain("CodeBlockTabs");

    for (const source of [pageSource, switcherSource, configSource]) {
      expect(source).not.toMatch(/<select\b/);
      expect(source).not.toMatch(/animate-ping|bg-emerald|bg-green/);
      expect(source).not.toMatch(/\bMCP[\s-]?v4\b/i);
      expect(source).not.toMatch(/\bBeta\b/);
    }
  });
});

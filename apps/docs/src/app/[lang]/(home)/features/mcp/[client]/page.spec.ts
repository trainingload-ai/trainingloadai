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
  MCP_CLIENT_DEMO_SCENARIOS,
  MCP_CLIENT_OUTCOME_PILLAR_IDS,
  MCP_CLIENT_PAGE_CONFIGS,
  MCP_CLIENT_PAGE_PATHS,
  MCP_CLIENT_PAGE_SLUGS,
  MCP_CLIENT_PROMPTS,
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
    cliCommand: string;
  }
> = {
  "claude-code": {
    canonical: "https://www.trainingload.ai/features/mcp/claude-code",
    title: "Claude Code MCP for Garmin & Strava | TrainingLoad.ai MCP",
    description:
      "Connect Claude Code to Garmin, COROS & Strava with TrainingLoad.ai MCP. Paste one setup prompt for OAuth 2.1, 23 training tools, and confirmable plan edits.",
    h1: "Turn Claude Code Into Your Endurance Training Analyst",
    cliCommand:
      "claude mcp add --transport http --scope user trainingloadai https://api.trainingload.ai/mcp",
  },
  codex: {
    canonical: "https://www.trainingload.ai/features/mcp/codex",
    title: "Codex MCP for Garmin & Training Load | TrainingLoad.ai MCP",
    description:
      "Connect OpenAI Codex CLI to Garmin, COROS & Strava with TrainingLoad.ai MCP. Paste one setup prompt for OAuth 2.1, 23 load & plan tools, and safe edits.",
    h1: "Bring Real Training Load & Watch Data Into Codex CLI",
    cliCommand:
      "codex mcp add trainingloadai --url https://api.trainingload.ai/mcp",
  },
  gemini: {
    canonical: "https://www.trainingload.ai/features/mcp/gemini",
    title: "Gemini MCP for Garmin, COROS & Strava | TrainingLoad.ai MCP",
    description:
      "Connect Gemini CLI or Gemini App to Garmin, COROS & Strava with TrainingLoad.ai MCP. Paste one setup prompt for OAuth 2.1, 23 tools & confirmable plan edits.",
    h1: "Connect Garmin, COROS & Strava to Gemini With One Prompt",
    cliCommand:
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
  if (href.startsWith("/features/mcp/")) {
    const slug = href.slice("/features/mcp/".length);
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

describe("Batch 6 v3 MCP client landing pages (/features/mcp/{claude-code,codex,gemini})", () => {
  it("enforces exact TDK, unique H1, 3-act marketing copy, zero 'Hub', zero forbidden labels, and zero bare trainingload in en.json", () => {
    const enJson = JSON.parse(
      fs.readFileSync(path.join(MESSAGES_DIR, "en.json"), "utf8"),
    );
    const mcpClientPages = enJson.mcpClientPages;
    expect(mcpClientPages).toBeDefined();

    const forbiddenPatterns = [
      /\bHub\b/i,
      /MCP\s+Hub/i,
      /TrainingLoad\.ai\s+Hub/i,
      /\bMCP[\s-]?v4\b/i,
      /\bv4\b/i,
      /\bBeta\b/i,
      /24\s+bounded/i,
      /25\s+read-only/i,
      /\btrainingload\b(?!\.ai)/i,
      /\bget_training_snapshot\b/,
      /\bcompare_training_periods\b/,
      /\blist_planned_workouts\b/,
      /\bget_activity_splits\b/,
      /\bget_activity_zones\b/,
      /\bget_training_readiness\b/,
    ];

    for (const text of readLeafStrings(mcpClientPages)) {
      expect(text.trim().length).toBeGreaterThan(0);
      for (const pattern of forbiddenPatterns) {
        expect(text, `Forbidden token matched in en.json: ${text}`).not.toMatch(
          pattern,
        );
      }
    }

    expect(mcpClientPages.common.breadcrumbMcp).toBe("TrainingLoad.ai MCP");
    expect(mcpClientPages.common.quickSteps).toHaveLength(3);
    expect(mcpClientPages.common.catalogSummary).toBe(
      "23 MCP tools · 6 resources · 5 prompts · 11 OAuth 2.1 scopes",
    );
    expect(mcpClientPages.common.oneClick.prompt).toContain(MCP_SETUP_GUIDE_URL);
    expect(mcpClientPages.common.oneClick.prompt).toContain(MCP_ENDPOINT_URL);
    expect(mcpClientPages.common.oneClick.prompt).toContain("review_training");
    expect(mcpClientPages.common.act3.flowDiagram.centerTitle).toBe(
      "TrainingLoad.ai",
    );
    expect(mcpClientPages.common.act3.flowDiagram.capabilities).toEqual([
      "History",
      "Load",
      "Calendar",
      "Memory",
    ]);
    expect(mcpClientPages.common.act3.guarantees).toHaveLength(3);
    expect(mcpClientPages.common.trustSection.beforeItems).toHaveLength(4);
    expect(mcpClientPages.common.trustSection.afterItems).toHaveLength(4);
    expect(mcpClientPages.common.trustSection.promises).toHaveLength(4);

    const seenTitles = new Set<string>();
    const seenH1s = new Set<string>();

    for (const slug of MCP_CLIENT_PAGE_SLUGS) {
      const clientCopy = mcpClientPages.clients[slug];
      const expected = EXPECTED_SEO[slug];
      const config = MCP_CLIENT_PAGE_CONFIGS[slug];

      expect(clientCopy.metadata.title).toBe(expected.title);
      expect(clientCopy.metadata.description).toBe(expected.description);
      expect(clientCopy.hero.h1).toBe(expected.h1);
      expect(clientCopy.act2.demoScenarios).toHaveLength(4);
      expect(config.cliCommand).toBe(expected.cliCommand);
      expect(config.endpointUrl).toBe(MCP_ENDPOINT_URL);
      expect(config.setupGuideUrl).toBe(MCP_SETUP_GUIDE_URL);
      expect(config.serverId).toBe("trainingloadai");

      for (const pillarId of MCP_CLIENT_OUTCOME_PILLAR_IDS) {
        expect(clientCopy.act2.pillars[pillarId]).toBeDefined();
      }
      for (const prompt of MCP_CLIENT_PROMPTS) {
        expect(clientCopy.prompts.items[prompt.id]).toBeDefined();
      }

      seenTitles.add(clientCopy.metadata.title);
      seenH1s.add(clientCopy.hero.h1);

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

  it("returns exact Metadata for EN and throws notFound() for all 9 non-English locales and unknown slugs", async () => {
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

  it("verifies 100% of referenced MCP tool names across 4 outcome scenarios and 6 prompts against live 23-tool registry", () => {
    const toolsMdx = fs.readFileSync(
      path.join(DOCS_ROOT, "content/docs/en/mcp/tools.mdx"),
      "utf8",
    );
    const liveTools = new Set(
      [...toolsMdx.matchAll(/^## `([a-z0-9_]+)`$/gm)].map((match) => match[1]),
    );
    expect(liveTools.size).toBe(23);
    expect(liveTools).toEqual(new Set(MCP_VERIFIED_TOOL_NAMES));

    expect(MCP_CLIENT_DEMO_SCENARIOS).toHaveLength(4);
    for (const scenario of MCP_CLIENT_DEMO_SCENARIOS) {
      for (const tool of [...scenario.tools, ...(scenario.confirmTools ?? [])]) {
        expect(
          liveTools.has(tool),
          `Unverified demo tool "${tool}" in ${scenario.id}`,
        ).toBe(true);
      }
    }

    expect(MCP_CLIENT_PROMPTS).toHaveLength(6);
    for (const prompt of MCP_CLIENT_PROMPTS) {
      expect(prompt.tools.length).toBeGreaterThan(0);
      for (const tool of prompt.tools) {
        expect(
          liveTools.has(tool),
          `Unverified prompt tool "${tool}" in ${prompt.id}`,
        ).toBe(true);
      }
    }

    for (const slug of MCP_CLIENT_PAGE_SLUGS) {
      const config = MCP_CLIENT_PAGE_CONFIGS[slug];
      const snippets = collectClientPageSnippets(config);
      expect(snippets.length).toBeGreaterThanOrEqual(3);
      for (const snippet of snippets) {
        expect(snippet.code).toContain(MCP_ENDPOINT_URL);
        expect(snippet.code).not.toMatch(/\btrainingload\b(?!\.ai)/i);
        if (snippet.language !== "url") {
          expect(snippet.code).toContain("trainingloadai");
        }
      }
    }
  });

  it("registers /features/mcp/* as strictly English-only (+3 EN URLs, 0 old /mcp/* URLs, 0 non-EN URLs)", async () => {
    expect(MCP_CLIENT_PAGE_PATHS).toEqual([
      "/features/mcp/claude-code",
      "/features/mcp/codex",
      "/features/mcp/gemini",
    ]);

    expect(
      fs.existsSync(path.join(DOCS_ROOT, "src/app/[lang]/(home)/mcp")),
    ).toBe(false);

    for (const legacyPath of ["/mcp/claude-code", "/mcp/codex", "/mcp/gemini"]) {
      expect(ENGLISH_ONLY_ROUTES).not.toContain(legacyPath);
      expect(ENGLISH_ONLY_INDEXED_PATHS).not.toContain(legacyPath);
    }

    expect(generateStaticParams()).toEqual([
      { lang: "en", client: "claude-code" },
      { lang: "en", client: "codex" },
      { lang: "en", client: "gemini" },
    ]);

    const entries = await sitemap();
    const urls = entries.map((entry) => entry.url);

    const legacyMcpUrls = urls.filter((u) => {
      const pathname = new URL(u).pathname;
      return (
        !pathname.includes("/docs/") &&
        !pathname.includes("/features/") &&
        pathname.includes("/mcp/")
      );
    });
    expect(legacyMcpUrls).toEqual([]);

    const subpageUrls = urls
      .filter((u) => /\/features\/mcp\/[^/]+$/.test(new URL(u).pathname))
      .sort();
    expect(subpageUrls).toEqual([
      "https://www.trainingload.ai/features/mcp/claude-code",
      "https://www.trainingload.ai/features/mcp/codex",
      "https://www.trainingload.ai/features/mcp/gemini",
    ]);

    for (const slug of MCP_CLIENT_PAGE_SLUGS) {
      const routePath = `/features/mcp/${slug}`;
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

  it("verifies 3-act marketing layout, internal links, real screenshots, and zero terminal chrome / green stripes / 'Hub' in source", () => {
    for (const slug of MCP_CLIENT_PAGE_SLUGS) {
      const config = MCP_CLIENT_PAGE_CONFIGS[slug];
      expect(routeExistsInDocs(config.docsGuideHref)).toBe(true);
      for (const link of config.relatedLinks) {
        expect(
          routeExistsInDocs(link.href),
          `Broken internal link ${link.href} on /features/mcp/${slug}`,
        ).toBe(true);
      }
    }

    const sourceFiles = [
      path.join(
        DOCS_ROOT,
        "src/app/[lang]/(home)/features/mcp/[client]/page.tsx",
      ),
      path.join(DOCS_ROOT, "src/components/mcp/McpClientHeroSetup.tsx"),
      path.join(DOCS_ROOT, "src/components/mcp/McpClientLiveDemo.tsx"),
      path.join(DOCS_ROOT, "src/components/mcp/McpClientFlowDiagram.tsx"),
      path.join(DOCS_ROOT, "src/lib/mcp-client-pages.ts"),
    ];

    const pageSource = fs.readFileSync(sourceFiles[0], "utf8");
    expect(pageSource.match(/<h1\b/g)?.length).toBe(1);
    expect(pageSource).toContain("notFound()");
    expect(pageSource).toContain("JsonLd");
    expect(pageSource).toContain("webApplicationSchema");
    expect(pageSource).toContain("breadcrumbSchema");
    expect(pageSource).toContain("faqPageSchema");
    expect(pageSource).toContain("normalizeSchemaFaqItems");
    expect(pageSource).toContain("McpClientHeroSetup");
    expect(pageSource).toContain("McpClientLiveDemo");
    expect(pageSource).toContain("McpClientFlowDiagram");
    expect(pageSource).toContain("DocsScreenshotVisual");
    expect(pageSource).toContain("resolveDocsScreenshot");

    // Act 2 (capabilities + outcome showcase) must appear BEFORE Act 3 (data-ownership + flow diagram)
    expect(pageSource.indexOf('id="capabilities"')).toBeGreaterThan(-1);
    expect(pageSource.indexOf('id="data-ownership"')).toBeGreaterThan(
      pageSource.indexOf('id="capabilities"'),
    );

    // Editorial demo showcase must NOT use dark macOS browser/terminal chrome
    const liveDemoSource = fs.readFileSync(sourceFiles[2], "utf8");
    expect(liveDemoSource).not.toContain("ProductBrowserChrome");
    expect(liveDemoSource).not.toContain("bg-neutral-950");

    for (const filePath of sourceFiles) {
      const source = fs.readFileSync(filePath, "utf8");
      expect(source, `Found <select> in ${filePath}`).not.toMatch(/<select\b/);
      expect(source, `Found green-dot badge in ${filePath}`).not.toMatch(
        /animate-ping|bg-emerald|bg-green/,
      );
      expect(source, `Found green left border stripe in ${filePath}`).not.toMatch(
        /border-l-2\s+border-brand/,
      );
      expect(source, `Found 'Hub' branding in ${filePath}`).not.toMatch(
        /MCP\s+Hub|TrainingLoad\.ai\s+Hub/i,
      );
      expect(source, `Found MCP v4 / v4 in ${filePath}`).not.toMatch(
        /\bMCP[\s-]?v4\b|\bv4\b/i,
      );
      expect(source, `Found Beta in ${filePath}`).not.toMatch(/\bBeta\b/i);
    }
  });
});

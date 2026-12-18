import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  MCP_CAPABILITY_COUNTS,
  MCP_CLIENTS,
  MCP_CLUSTER_LINKS,
  MCP_DATA_SOURCES,
  MCP_ENDPOINT_URL,
  MCP_PROMPT_CARDS,
  MCP_VERIFIED_TOOL_NAMES,
} from "@/lib/mcp-landing";
import { getMcpTerminalCopy } from "../../_components/mcp-terminal-copy";

const DOCS_ROOT = process.cwd();
const MESSAGES_DIR = path.resolve(DOCS_ROOT, "../../packages/messages/docs");
const ALL_LOCALES = [
  "en",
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

function collectLeafPaths(value: unknown, prefix = ""): string[] {
  if (typeof value === "string") return [prefix];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      collectLeafPaths(item, `${prefix}[${index}]`),
    );
  }
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, child]) =>
      collectLeafPaths(child, prefix ? `${prefix}.${key}` : key),
    );
  }
  return [];
}

function readLeafStrings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(readLeafStrings);
  if (value && typeof value === "object") {
    return Object.values(value).flatMap(readLeafStrings);
  }
  return [];
}

function routeExistsInDocs(href: string, locale = "en"): boolean {
  if (href.startsWith("/docs/")) {
    const slug = href.slice("/docs/".length);
    const mdxPath = path.join(DOCS_ROOT, "content/docs", locale, `${slug}.mdx`);
    const indexPath = path.join(
      DOCS_ROOT,
      "content/docs",
      locale,
      slug,
      "index.mdx",
    );
    return fs.existsSync(mdxPath) || fs.existsSync(indexPath);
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

describe("features/mcp landing data & SEO contract", () => {
  it("matches the live origin/main MCP tool inventory in content/docs/en/mcp/tools.mdx", () => {
    const toolsMdx = fs.readFileSync(
      path.join(DOCS_ROOT, "content/docs/en/mcp/tools.mdx"),
      "utf8",
    );
    const headingTools = [...toolsMdx.matchAll(/^## `([a-z0-9_]+)`$/gm)].map(
      (match) => match[1],
    );
    expect(headingTools).toHaveLength(MCP_CAPABILITY_COUNTS.tools);
    expect([...MCP_VERIFIED_TOOL_NAMES]).toEqual(headingTools);
    expect(MCP_CAPABILITY_COUNTS).toEqual({
      tools: 25,
      resources: 3,
      prompts: 3,
    });
  });

  it("exposes all 10 priority AI clients with valid snippets pointing to the canonical endpoint", () => {
    expect(MCP_ENDPOINT_URL).toBe("https://api.trainingload.ai/mcp");
    expect(MCP_CLIENTS.map((c) => c.id)).toEqual([
      "gemini",
      "grok",
      "codex",
      "dsh",
      "workbuddy",
      "claude",
      "chatgpt",
      "cursor",
      "vscode",
      "opencode",
    ]);

    const gemini = MCP_CLIENTS.find((c) => c.id === "gemini");
    expect(gemini?.variants?.map((v) => v.id)).toEqual(["app", "cli"]);
    const claude = MCP_CLIENTS.find((c) => c.id === "claude");
    expect(claude?.variants?.map((v) => v.id)).toEqual(["desktop", "code"]);

    for (const client of MCP_CLIENTS) {
      const snippetGroups = client.variants
        ? client.variants.map((v) => v.snippets)
        : [client.snippets ?? []];
      for (const snippets of snippetGroups) {
        expect(snippets.length).toBeGreaterThan(0);
        expect(
          snippets.some((snippet) => snippet.code.includes(MCP_ENDPOINT_URL)),
        ).toBe(true);
      }
    }
  });

  it("only references verified registered tool names across prompts and hero demo scenarios", () => {
    const toolSet = new Set<string>(MCP_VERIFIED_TOOL_NAMES);
    expect(MCP_PROMPT_CARDS).toHaveLength(6);

    for (const card of MCP_PROMPT_CARDS) {
      expect(card.tools.length).toBeGreaterThan(0);
      for (const tool of card.tools) {
        expect(toolSet.has(tool)).toBe(true);
      }
    }

    const healthCard = MCP_PROMPT_CARDS.find(
      (card) => card.id === "healthReadiness",
    );
    expect(healthCard?.optInScope).toBe("health:read");
    expect(healthCard?.tools).toContain("get_health_summary");

    const demoCopy = getMcpTerminalCopy("en");
    for (const scenario of demoCopy.scenarios) {
      for (const [toolName] of scenario.calls) {
        expect(toolSet.has(toolName)).toBe(true);
      }
    }
  });

  it("resolves 100% of internal docs and tool routes across locales without 404s", () => {
    for (const client of MCP_CLIENTS) {
      const hrefs = client.variants
        ? client.variants.map((v) => v.guideHref)
        : [client.guideHref];
      for (const href of hrefs) {
        for (const locale of ALL_LOCALES) {
          expect(routeExistsInDocs(href, locale)).toBe(true);
        }
      }
    }

    for (const source of MCP_DATA_SOURCES) {
      if (source.guideHref) {
        for (const locale of ALL_LOCALES) {
          expect(routeExistsInDocs(source.guideHref, locale)).toBe(true);
        }
      }
      if (source.toolLinks) {
        for (const tool of source.toolLinks) {
          expect(routeExistsInDocs(tool.href)).toBe(true);
        }
      }
    }

    for (const link of MCP_CLUSTER_LINKS) {
      if (link.englishOnly) {
        expect(routeExistsInDocs(link.href, "en")).toBe(true);
      } else {
        for (const locale of ALL_LOCALES) {
          expect(routeExistsInDocs(link.href, locale)).toBe(true);
        }
      }
    }
  });

  it("maintains complete 10-locale message parity and EN SEO length bounds", () => {
    const enJson = JSON.parse(
      fs.readFileSync(path.join(MESSAGES_DIR, "en.json"), "utf8"),
    );
    const enLanding = enJson.features.mcp.landing;
    const referencePaths = collectLeafPaths(enLanding).sort();

    expect(enLanding.metadata.title.length).toBeLessThanOrEqual(65);
    expect(enLanding.metadata.description.length).toBeGreaterThanOrEqual(145);
    expect(enLanding.metadata.description.length).toBeLessThanOrEqual(165);
    expect(enLanding.hero.h1).toBe(
      "Fitness MCP Server: One Endurance Hub for Every AI Client",
    );
    expect(enLanding.faqSection.items).toHaveLength(6);

    for (const locale of ALL_LOCALES) {
      const localeJson = JSON.parse(
        fs.readFileSync(path.join(MESSAGES_DIR, `${locale}.json`), "utf8"),
      );
      const landing = localeJson.features?.mcp?.landing;
      expect(landing).toBeDefined();
      expect(collectLeafPaths(landing).sort()).toEqual(referencePaths);
      for (const text of readLeafStrings(landing)) {
        expect(text.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("renders unique H1, JSON-LD (FAQPage + WebApplication), and zero native <select> elements", () => {
    const pageSource = fs.readFileSync(
      path.join(DOCS_ROOT, "src/app/[lang]/(home)/features/mcp/page.tsx"),
      "utf8",
    );
    expect(pageSource.match(/<h1\b/g)?.length).toBe(1);
    expect(pageSource).toContain("JsonLd");
    expect(pageSource).toContain("schemaGraph");
    expect(pageSource).toContain("webApplicationSchema");
    expect(pageSource).toContain("faqPageSchema");
    expect(pageSource).not.toMatch(/<select\b/);

    const mcpComponentsDir = path.join(DOCS_ROOT, "src/components/mcp");
    for (const file of fs.readdirSync(mcpComponentsDir)) {
      if (!file.endsWith(".tsx")) continue;
      const source = fs.readFileSync(path.join(mcpComponentsDir, file), "utf8");
      expect(source).not.toMatch(/<select\b/);
    }
  });
});

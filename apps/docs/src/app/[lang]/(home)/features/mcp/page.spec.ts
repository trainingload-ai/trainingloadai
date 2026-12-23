// @vitest-environment jsdom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { McpPromptLibrary } from "@/components/mcp/McpPromptLibrary";
import { McpCapabilityGrid } from "@/components/mcp/McpCapabilityGrid";
import { McpHubDiagram } from "@/components/mcp/McpHubDiagram";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  MCP_CAPABILITY_COUNTS,
  MCP_CLIENTS,
  MCP_CLUSTER_LINKS,
  MCP_DATA_SOURCES,
  MCP_ENDPOINT_URL,
  MCP_HERO_DEMO_TOOL_CHAINS,
  MCP_PROMPT_CARDS,
  MCP_SETUP_GUIDE_URL,
  MCP_VERIFIED_TOOL_NAMES,
  MCP_WRITE_TOOL_NAMES,
} from "@/lib/mcp-landing";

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

describe("features/mcp landing data & MCP v4 SEO contract", () => {
  it("matches the live origin/main MCP v4 tool inventory in content/docs/en/mcp/tools.mdx", () => {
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
      tools: 23,
      resources: 6,
      prompts: 5,
      scopes: 11,
    });
  });

  it("exposes all 10 priority AI clients with valid snippets pointing to the canonical endpoint", () => {
    expect(MCP_ENDPOINT_URL).toBe("https://api.trainingload.ai/mcp");
    expect(MCP_CLIENTS.map((c) => c.id)).toEqual([
      "gemini",
      "grok",
      "codex",
      "claude",
      "chatgpt",
      "cursor",
      "vscode",
      "opencode",
      "dsh",
      "workbuddy",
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
        for (const snippet of snippets) {
          expect(
            snippet.code,
            `Bare "trainingload" MCP server identifier in ${client.id}/${snippet.id}`,
          ).not.toMatch(/\btrainingload\b(?!\.ai)/i);
          if (snippet.language !== "url") {
            expect(
              snippet.code,
              `Expected "trainingloadai" MCP server identifier in ${client.id}/${snippet.id}`,
            ).toContain("trainingloadai");
          }
        }
      }
    }
  });

  it("only references verified MCP v4 tool names across prompts, write list, and hero demo scenarios", () => {
    const toolSet = new Set<string>(MCP_VERIFIED_TOOL_NAMES);
    expect(MCP_PROMPT_CARDS).toHaveLength(6);

    for (const tool of MCP_WRITE_TOOL_NAMES) {
      expect(toolSet.has(tool)).toBe(true);
    }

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

    const planCard = MCP_PROMPT_CARDS.find(
      (card) => card.id === "planAdherence",
    );
    expect(planCard?.optInScope).toBe("plan:propose");
    expect(planCard?.tools).toContain("preview_workouts");
    expect(planCard?.tools).toContain("apply_calendar_change");

    expect(MCP_HERO_DEMO_TOOL_CHAINS).toHaveLength(3);
    for (const chain of MCP_HERO_DEMO_TOOL_CHAINS) {
      expect(chain).toHaveLength(3);
      for (const toolName of chain) {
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

  it("maintains 10-locale message parity, EN SEO bounds, and zero stale v3 read-only/25-tool claims", () => {
    const enJson = JSON.parse(
      fs.readFileSync(path.join(MESSAGES_DIR, "en.json"), "utf8"),
    );
    const enLanding = enJson.features.mcp.landing;
    const referencePaths = collectLeafPaths(enLanding).sort();

    expect(enLanding.metadata.title.length).toBeLessThanOrEqual(65);
    expect(enLanding.metadata.description.length).toBeGreaterThanOrEqual(145);
    expect(enLanding.metadata.description.length).toBeLessThanOrEqual(165);
    expect(enLanding.hero.h1).toBe(
      "Fitness MCP Server: Connect Every AI Client to TrainingLoad.ai",
    );
    expect(enLanding.hero.architecture.hubTitle).toBe("TrainingLoad.ai");
    expect(enLanding.faqSection.items).toHaveLength(6);

    const stalePatterns = [
      /\b25\b.*(?:tool|outil|strument|werkzeug|herramienta|ferramenta|도구|ツール|工具)/i,
      /\b24\b.*(?:tool|outil|strument|werkzeug|herramienta|ferramenta|도구|ツール|工具)/i,
      /strictly read-only/i,
      /no hidden write/i,
      /严格只读|嚴格唯讀|厳格な読み取り専用|只读 OAuth MCP 端点/,
      /\bget_training_snapshot\b|\bcompare_training_periods\b|\blist_planned_workouts\b/,
      /\btrainingload\b(?!\.ai)/,
      /\bMCP[\s-]v4\b/i,
      /\bTrainingLoad\.ai\s+Hub\b/i,
      /\bMCP\s+Hub\b/i,
      /\bHub\b/i,
      /中枢|中樞|ハブ|허브/,
    ];

    for (const locale of ALL_LOCALES) {
      const localeJson = JSON.parse(
        fs.readFileSync(path.join(MESSAGES_DIR, `${locale}.json`), "utf8"),
      );
      const landing = localeJson.features?.mcp?.landing;
      expect(landing).toBeDefined();
      expect(landing.connectSection?.configurator?.oneClick?.prompt).toContain(
        MCP_SETUP_GUIDE_URL,
      );
      expect(landing.connectSection?.configurator?.oneClick?.prompt).toContain(
        MCP_ENDPOINT_URL,
      );
      expect(collectLeafPaths(landing).sort()).toEqual(referencePaths);
      for (const text of readLeafStrings(landing)) {
        expect(text.trim().length).toBeGreaterThan(0);
        for (const pattern of stalePatterns) {
          expect(text, `Stale MCP v3 claim in ${locale}: ${text}`).not.toMatch(
            pattern,
          );
        }
      }
    }
  });

  it.each(ALL_LOCALES)(
    "renders locale-safe source and client destinations in %s",
    (lang) => {
      const { landing } = JSON.parse(
        fs.readFileSync(path.join(MESSAGES_DIR, `${lang}.json`), "utf8"),
      ).features.mcp;
      const html = renderToStaticMarkup(
        createElement(McpHubDiagram, { lang, copy: landing.hero.architecture }),
      );
      const doc = new DOMParser().parseFromString(html, "text/html");
      const groups = doc.querySelectorAll("figure > div");
      const sourceLinks = Array.from(groups[0].querySelectorAll("a"));
      expect(sourceLinks.map((link) => link.getAttribute("href"))).toEqual(
        lang === "en"
          ? [
              "/features/mcp/garmin",
              "/features/mcp/coros",
              "/features/mcp/strava",
              "/features/mcp/intervals-icu",
              "/features/mcp/apple-health",
              "/features/mcp/wahoo",
            ]
          : lang === "ja"
            ? ["/ja/features/mcp/garmin"]
            : [],
      );
      const clients = Array.from(groups[2].querySelectorAll("a"));
      expect(clients.slice(-3).map((link) => link.textContent?.trim())).toEqual(
        ["DSH", "WorkBuddy", landing.hero.architecture.anyMcpLabel],
      );
      const hrefs = clients.map((link) => link.getAttribute("href"));
      expect(hrefs).toHaveLength(8);
      expect(hrefs.filter((href) => href !== "#connect-client")).toEqual(
        lang === "en"
          ? [
              "/features/mcp/gemini",
              "/features/mcp/grok",
              "/features/mcp/codex",
              "/features/mcp/claude",
              "/features/mcp/chatgpt",
              "/features/mcp/deepseek",
            ]
          : lang === "zh"
            ? ["/zh/features/mcp/deepseek"]
            : [],
      );

      // Home variant: DSH routes to /features/mcp/deepseek on en, /zh/features/mcp/deepseek on zh,
      // and safely falls back to /<lang>/features/mcp on the other 8 locales.
      const homeHtml = renderToStaticMarkup(
        createElement(McpHubDiagram, {
          lang,
          variant: "home",
          copy: landing.hero.architecture,
        }),
      );
      const homeDoc = new DOMParser().parseFromString(homeHtml, "text/html");
      const homeClients = Array.from(
        homeDoc.querySelectorAll("figure > div")[2].querySelectorAll("a"),
      );
      expect(homeClients.slice(-3).map((link) => link.textContent?.trim())).toEqual([
        "DSH",
        "WorkBuddy",
        landing.hero.architecture.anyMcpLabel,
      ]);
      const dshHomeLink = homeClients.find(
        (link) => link.textContent?.trim() === "DSH",
      );
      expect(dshHomeLink?.getAttribute("href")).toBe(
        lang === "en"
          ? "/features/mcp/deepseek"
          : lang === "zh"
            ? "/zh/features/mcp/deepseek"
            : `/${lang}/features/mcp`,
      );
    },
  );

  it("keeps all six prompts and four capability charts in server markup", () => {
    const { landing } = JSON.parse(
      fs.readFileSync(path.join(MESSAGES_DIR, "en.json"), "utf8"),
    ).features.mcp;
    const props = { lang: "en", labels: landing.telemetry };
    const doc = new DOMParser().parseFromString(
      renderToStaticMarkup(
        createElement(McpPromptLibrary, {
          ...props,
          copy: landing.promptsSection.library,
        }),
      ) +
        renderToStaticMarkup(
          createElement(McpCapabilityGrid, {
            ...props,
            groups: landing.capabilitiesSection.groups,
          }),
        ),
      "text/html",
    );
    expect(doc.querySelectorAll('[role="tabpanel"][hidden]')).toHaveLength(5);
    MCP_PROMPT_CARDS.forEach(({ id, tools }, index) => {
      const tab = doc.querySelector(`[data-testid="mcp-prompt-tab-${id}"]`)!;
      const panel = doc.getElementById(tab.getAttribute("aria-controls")!)!;
      expect(panel.getAttribute("aria-labelledby")).toBe(tab.id);
      expect(panel.hidden).toBe(index !== 0);
      expect(panel.textContent).toContain(
        landing.promptsSection.library.items[id].prompt,
      );
      expect(
        panel.querySelector("[data-telemetry]")?.getAttribute("data-telemetry"),
      ).toBe(id);
      tools.forEach((tool) => expect(panel.textContent).toContain(tool));
    });
    const cards = doc.querySelectorAll("article:not([role])");
    expect(cards).toHaveLength(4);
    cards.forEach((card, index) => {
      expect(card.querySelector("h3")?.textContent).toBe(
        landing.capabilitiesSection.groups[index][0],
      );
      expect(card.querySelector("[data-telemetry]")).not.toBeNull();
      expect(card.querySelector("button")).toBeNull();
    });
  });

  it("renders unique H1, JSON-LD, animated macOS terminal hero, compact bottom CTA, and zero <select>", () => {
    const pageSource = fs.readFileSync(
      path.join(DOCS_ROOT, "src/app/[lang]/(home)/features/mcp/page.tsx"),
      "utf8",
    );
    expect(pageSource.match(/<h1\b/g)?.length).toBe(1);
    expect(pageSource).toContain("JsonLd");
    expect(pageSource).toContain("schemaGraph");
    expect(pageSource).toContain("webApplicationSchema");
    expect(pageSource).toContain("faqPageSchema");
    expect(pageSource).toContain("mcp-closing-copy-button");
    expect(pageSource).toContain("mcp-cluster-links");
    expect(pageSource).toContain("highlightMcpClientSnippets");
    expect(pageSource).not.toContain("mcp-hero-badge");
    expect(pageSource).not.toMatch(/<select\b/);

    const heroDemoSource = fs.readFileSync(
      path.join(DOCS_ROOT, "src/components/mcp/McpHeroDemo.tsx"),
      "utf8",
    );
    expect(heroDemoSource).toContain("ProductBrowserChrome");
    expect(heroDemoSource).toContain("terminalTypedPrompt");
    expect(heroDemoSource).toContain("terminalCursor");

    const hubDiagramSource = fs.readFileSync(
      path.join(DOCS_ROOT, "src/components/mcp/McpHubDiagram.tsx"),
      "utf8",
    );
    expect(hubDiagramSource).toContain("MCP_DIAGRAM_SOURCES");
    expect(hubDiagramSource).toContain("MCP_DIAGRAM_CLIENTS");
    expect(hubDiagramSource).toContain("MCP_SELECT_CLIENT_EVENT");
    expect(hubDiagramSource).toContain("TrainingLoadBrandMark");
    expect(hubDiagramSource).toContain('src="/LOGO.png"');
    expect(hubDiagramSource).toContain("McpSourceBrandIcon");
    expect(hubDiagramSource).toContain("McpClientBrandBadge");

    const configuratorSource = fs.readFileSync(
      path.join(DOCS_ROOT, "src/components/mcp/McpClientConfigurator.tsx"),
      "utf8",
    );
    expect(configuratorSource).toContain("McpClientBrandGlyph");
    expect(configuratorSource).toContain("mcp-one-click-setup");
    expect(configuratorSource).toContain("mcp-one-click-copy-button");
    expect(configuratorSource).toContain("MCP_SETUP_GUIDE_URL");
    expect(configuratorSource).toContain("fumadocs-ui/components/codeblock");
    expect(configuratorSource).toContain("CodeBlockTabs");

    const landingCss = fs.readFileSync(
      path.join(DOCS_ROOT, "src/components/mcp/mcp-landing.module.css"),
      "utf8",
    );
    expect(landingCss).toMatch(
      /\.hubDiagramCanvas\s*\{[^}]*background:\s*transparent;/,
    );

    const mcpComponentsDir = path.join(DOCS_ROOT, "src/components/mcp");
    for (const file of fs.readdirSync(mcpComponentsDir)) {
      if (!file.endsWith(".tsx")) continue;
      const source = fs.readFileSync(path.join(mcpComponentsDir, file), "utf8");
      expect(source).not.toMatch(/<select\b/);
    }
  });
});

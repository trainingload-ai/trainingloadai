// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { McpCoachingPreview } from "@/components/mcp/McpCoachingPreview";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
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
  MCP_DIAGRAM_SUBPAGE_HREFS,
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
  getTranslations: vi.fn(async ({ namespace }: { namespace?: string }) =>
    createTranslator({ locale: "en", messages: enMessages, namespace }),
  ),
}));

import sitemap from "@/app/sitemap";
import McpClientLandingPage, {
  generateMetadata,
  generateStaticParams,
} from "./page";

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
    lead?: string;
    cliCommand?: string;
    manualSnippetToken: string;
  }
> = {
  "claude-code": {
    canonical: "https://www.trainingload.ai/features/mcp/claude-code",
    title: "Claude Code MCP for Garmin & Strava | TrainingLoad.ai MCP",
    description:
      "Connect Claude Code to Garmin, COROS & Strava with TrainingLoad.ai MCP. Paste one setup prompt for OAuth 2.1, 23 training tools, and confirmable plan edits.",
    h1: "Train with Claude Code on your real watch data",
    cliCommand:
      "claude mcp add --transport http --scope user trainingloadai https://api.trainingload.ai/mcp",
    manualSnippetToken:
      "claude mcp add --transport http --scope user trainingloadai https://api.trainingload.ai/mcp",
  },
  codex: {
    canonical: "https://www.trainingload.ai/features/mcp/codex",
    title: "Codex MCP for Garmin & Training Load | TrainingLoad.ai MCP",
    description:
      "Connect OpenAI Codex CLI to Garmin, COROS & Strava with TrainingLoad.ai MCP. Paste one setup prompt for OAuth 2.1, 23 load & plan tools, and safe edits.",
    h1: "Train with Codex on your real watch data",
    cliCommand:
      "codex mcp add trainingloadai --url https://api.trainingload.ai/mcp",
    manualSnippetToken:
      "codex mcp add trainingloadai --url https://api.trainingload.ai/mcp",
  },
  gemini: {
    canonical: "https://www.trainingload.ai/features/mcp/gemini",
    title: "Gemini MCP for Garmin, COROS & Strava | TrainingLoad.ai MCP",
    description:
      "Connect Gemini CLI or Gemini App to Garmin, COROS & Strava with TrainingLoad.ai MCP. Paste one setup prompt for OAuth 2.1, 23 tools & confirmable plan edits.",
    h1: "Train with Gemini on your real watch data",
    cliCommand:
      "gemini mcp add --transport http trainingloadai https://api.trainingload.ai/mcp",
    manualSnippetToken:
      "gemini mcp add --transport http trainingloadai https://api.trainingload.ai/mcp",
  },
  claude: {
    canonical: "https://www.trainingload.ai/features/mcp/claude",
    title: "Claude MCP for Garmin, COROS & Strava | TrainingLoad.ai MCP",
    description:
      "Connect Claude Desktop or Web to Garmin, COROS & Strava for free with TrainingLoad.ai MCP. Plan your week, dial in race fueling, and confirm watch updates.",
    h1: "AI endurance coaching with Claude",
    lead: "Connect TrainingLoad.ai to Claude once in Connectors. Ask about your week, long-run fueling, or fatigue—grounded in your real Garmin, COROS, and Strava data.",
    manualSnippetToken: "https://api.trainingload.ai/mcp",
  },
  chatgpt: {
    canonical: "https://www.trainingload.ai/features/mcp/chatgpt",
    title: "ChatGPT MCP for Garmin & Running Data | TrainingLoad.ai MCP",
    description:
      "Connect ChatGPT to Garmin, COROS & Strava for free with TrainingLoad.ai MCP. Turn your real training load and workouts into weekly plans and fueling advice.",
    h1: "AI endurance coaching with ChatGPT",
    lead: "Stop pasting workout screenshots into chat. Connect TrainingLoad.ai to ChatGPT once so every plan, recovery call, and fueling target uses your real training data.",
    manualSnippetToken: "https://api.trainingload.ai/mcp",
  },
  grok: {
    canonical: "https://www.trainingload.ai/features/mcp/grok",
    title: "Grok MCP for Garmin, COROS & Strava | TrainingLoad.ai MCP",
    description:
      "Connect Grok to Garmin, COROS & Strava for free with TrainingLoad.ai MCP. Plan your training week, check fatigue, dial in fueling, and sync to your watch.",
    h1: "AI endurance coaching with Grok",
    lead: "Bring your real Garmin, COROS, and Strava training into Grok in seconds. Plan upcoming blocks, review hard sessions, and confirm calendar updates that sync to your watch.",
    manualSnippetToken: "https://api.trainingload.ai/mcp",
  },
  cursor: {
    canonical: "https://www.trainingload.ai/features/mcp/cursor",
    title: "Cursor MCP for Garmin & Training Load | TrainingLoad.ai MCP",
    description:
      "Connect Cursor to Garmin, COROS & Strava for free with TrainingLoad.ai MCP. Paste one setup prompt to configure ~/.cursor/mcp.json and review training load.",
    h1: "AI endurance coaching in Cursor",
    lead: "Check your training load, dissect key workouts, and adjust your weekly plan without leaving Cursor. Connect TrainingLoad.ai once with one prompt—free and read-only by default.",
    manualSnippetToken: '"trainingloadai"',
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

describe("MCP client landing pages (/features/mcp/{claude-code,codex,gemini,claude,chatgpt,grok,cursor})", () => {
  it("enforces exact TDK, unique H1, zero 'Hub', zero forbidden labels, and zero bare trainingload in en.json", () => {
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
    const { setup, coaching, data, demo } = mcpClientPages.common;
    expect(setup.prompt).toContain(MCP_SETUP_GUIDE_URL);
    expect(setup.prompt).toContain(MCP_ENDPOINT_URL);
    expect(setup.prompt).toContain("review_training");
    expect(data.centerTitle).toBe("TrainingLoad.ai");
    expect(coaching.items).toHaveLength(4);
    expect(demo.scenes).toHaveLength(3);

    const seenTitles = new Set<string>();
    const seenH1s = new Set<string>();

    for (const slug of MCP_CLIENT_PAGE_SLUGS) {
      const clientCopy = mcpClientPages.clients[slug];
      const expected = EXPECTED_SEO[slug];
      const config = MCP_CLIENT_PAGE_CONFIGS[slug];

      expect(clientCopy.metadata.title).toBe(expected.title);
      expect(clientCopy.metadata.description).toBe(expected.description);
      expect(clientCopy.hero.h1).toBe(expected.h1);
      if (expected.lead) {
        expect(clientCopy.hero.lead).toBe(expected.lead);
      }
      if (expected.cliCommand) {
        expect(config.cliCommand).toBe(expected.cliCommand);
      }
      expect(config.endpointUrl).toBe(MCP_ENDPOINT_URL);
      expect(config.setupGuideUrl).toBe(MCP_SETUP_GUIDE_URL);
      expect(config.serverId).toBe("trainingloadai");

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

    expect(seenTitles.size).toBe(7);
    expect(seenH1s.size).toBe(7);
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

  it("verifies the 23-tool registry and client snippets", () => {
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
      const snippets = collectClientPageSnippets(config);
      expect(snippets.length).toBeGreaterThanOrEqual(1);
      for (const snippet of snippets) {
        expect(snippet.code).toContain(MCP_ENDPOINT_URL);
        expect(snippet.code).not.toMatch(/\btrainingload\b(?!\.ai)/i);
        if (snippet.language !== "url") {
          expect(snippet.code).toContain("trainingloadai");
        }
      }
    }

    expect(MCP_DIAGRAM_SUBPAGE_HREFS).toEqual({
      claude: "/features/mcp/claude",
      codex: "/features/mcp/codex",
      gemini: "/features/mcp/gemini",
      chatgpt: "/features/mcp/chatgpt",
      grok: "/features/mcp/grok",
      cursor: "/features/mcp/cursor",
    });
    for (const href of Object.values(MCP_DIAGRAM_SUBPAGE_HREFS)) {
      expect(routeExistsInDocs(href)).toBe(true);
    }
  });

  it("registers /features/mcp/* as strictly English-only (7 EN URLs, 0 old /mcp/* URLs, 0 non-EN URLs)", async () => {
    expect(MCP_CLIENT_PAGE_PATHS).toEqual([
      "/features/mcp/claude-code",
      "/features/mcp/codex",
      "/features/mcp/gemini",
      "/features/mcp/claude",
      "/features/mcp/chatgpt",
      "/features/mcp/grok",
      "/features/mcp/cursor",
    ]);

    expect(
      fs.existsSync(path.join(DOCS_ROOT, "src/app/[lang]/(home)/mcp")),
    ).toBe(false);

    for (const legacyPath of [
      "/mcp/claude-code",
      "/mcp/codex",
      "/mcp/gemini",
      "/mcp/claude",
      "/mcp/chatgpt",
      "/mcp/grok",
      "/mcp/cursor",
    ]) {
      expect(ENGLISH_ONLY_ROUTES).not.toContain(legacyPath);
      expect(ENGLISH_ONLY_INDEXED_PATHS).not.toContain(legacyPath);
    }

    expect(generateStaticParams()).toEqual([
      { lang: "en", client: "claude-code" },
      { lang: "en", client: "codex" },
      { lang: "en", client: "gemini" },
      { lang: "en", client: "claude" },
      { lang: "en", client: "chatgpt" },
      { lang: "en", client: "grok" },
      { lang: "en", client: "cursor" },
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
      "https://www.trainingload.ai/features/mcp/chatgpt",
      "https://www.trainingload.ai/features/mcp/claude",
      "https://www.trainingload.ai/features/mcp/claude-code",
      "https://www.trainingload.ai/features/mcp/codex",
      "https://www.trainingload.ai/features/mcp/cursor",
      "https://www.trainingload.ai/features/mcp/gemini",
      "https://www.trainingload.ai/features/mcp/grok",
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

  it.each(MCP_CLIENT_PAGE_SLUGS)(
    "renders %s with accessible coaching scenarios, setup, athlete visuals and matching schema",
    async (client) => {
      const config = MCP_CLIENT_PAGE_CONFIGS[client];
      const { common, clients } = enMessages.mcpClientPages;
      const copy = clients[client];
      const html = renderToStaticMarkup(
        await McpClientLandingPage({
          params: Promise.resolve({ lang: "en", client }),
        }),
      );
      const doc = new DOMParser().parseFromString(html, "text/html");
      expect(doc.querySelectorAll("h1")).toHaveLength(1);
      expect(doc.querySelector("h1")?.textContent).toBe(
        EXPECTED_SEO[client].h1,
      );
      expect(
        [...doc.querySelectorAll("header a")].map((a) =>
          a.getAttribute("href"),
        ),
      ).toEqual([
        "/",
        "/features/mcp",
        "https://app.trainingload.ai/en/signup",
        "#setup",
      ]);
      expect(doc.querySelector("header pre, header figure")).toBeNull();
      expect(doc.querySelector("header button")?.textContent).toBe(
        "Copy 30s setup prompt",
      );
      const expectedScenes = copy.hero.scenes ?? common.demo.scenes;
      const tabs = doc.querySelectorAll("[role=tablist] [role=tab]");
      expect([...tabs].map((tab) => tab.textContent)).toEqual(
        expectedScenes.map((scene: { label: string }) => scene.label),
      );
      tabs.forEach((tab, index) => {
        const panel = doc.getElementById(tab.getAttribute("aria-controls")!);
        expect(panel?.getAttribute("aria-labelledby")).toBe(tab.id);
        expect(tab.getAttribute("aria-selected")).toBe(String(index === 0));
        expect(panel?.hidden).toBe(index !== 0);
        expect(panel?.textContent).toContain(expectedScenes[index].question);
        expect(panel?.textContent).toContain(copy.hero.replies[index]);
        expect(panel?.textContent).toContain("Confirm & sync");
        expect(panel?.querySelector("svg[viewBox]")).not.toBeNull();
      });
      expect(doc.querySelector("#setup h2")?.textContent).toBe(
        "Connect " + copy.shortName + " in 30 seconds — free",
      );
      expect(doc.querySelectorAll("#setup li")).toHaveLength(3);
      expect(
        doc.querySelector("#setup li:nth-child(2) button")?.textContent,
      ).toBe("Copy prompt");
      const manual = doc.querySelector("#setup details:not([open])");
      expect(manual?.textContent).toContain(
        EXPECTED_SEO[client].manualSnippetToken,
      );
      if (config.relatedPageHref) {
        expect(
          manual?.querySelector(`a[href="${config.relatedPageHref}"]`),
        ).not.toBeNull();
      }
      const examples = [...(manual?.querySelectorAll("pre") ?? [])].map(
        (el) => el.textContent,
      );
      expect(examples).toEqual([
        ...config.manualSnippets.map((item) => item.code),
        common.setup.prompt,
      ]);
      expect(doc.querySelectorAll("#capabilities h3")).toHaveLength(4);
      const decisions = doc.querySelectorAll("#capabilities article");
      expect(decisions).toHaveLength(4);
      expect(
        decisions[0].querySelectorAll(
          '[role="img"][aria-label*="Wahoo"] > span',
        ),
      ).toHaveLength(5);
      expect(decisions[1].textContent).toContain("Every 25 min · 7 gels");
      expect(decisions[1].textContent).not.toMatch(/…|\.\.\./);
      expect(doc.querySelector("#capabilities")?.textContent).toContain(
        "Z5 3%",
      );
      expect(
        doc.querySelectorAll("#data-ownership ul:first-child li"),
      ).toHaveLength(8);
      expect(doc.querySelectorAll("#data-ownership a")).toHaveLength(8);
      expect(
        doc
          .querySelector("#data-ownership a[aria-current=page]")
          ?.getAttribute("href"),
      ).toBe(config.routePath);
      expect(
        doc.querySelectorAll('footer img[src*="getting-started-home"]'),
      ).toHaveLength(2);
      expect(
        [...doc.querySelectorAll("#faq details")].map((row) => ({
          question: row.querySelector("summary")?.textContent,
          answer: row.querySelector("p")?.textContent,
        })),
      ).toEqual(copy.faq.items);
      expect(doc.querySelectorAll("#faq details:not([open])")).toHaveLength(5);
      const graph = JSON.parse(
        doc.querySelector('script[type="application/ld+json"]')!.textContent!,
      )["@graph"];
      expect(graph).toMatchObject([
        { "@type": "WebPage", url: EXPECTED_SEO[client].canonical },
        { "@type": "WebApplication", name: copy.metadata.applicationName },
        { "@type": "BreadcrumbList" },
        {
          "@type": "FAQPage",
          mainEntity: normalizeSchemaFaqItems(copy.faq.items),
        },
      ]);
      expect(graph[2].itemListElement).toHaveLength(3);
      expect(routeExistsInDocs(config.docsGuideHref)).toBe(true);
      for (const slug of MCP_CLIENT_PAGE_SLUGS.filter((s) => s !== client)) {
        const href = MCP_CLIENT_PAGE_CONFIGS[slug].routePath;
        expect(routeExistsInDocs(href)).toBe(true);
        expect(
          doc.querySelector(`#data-ownership a[href="${href}"]`),
        ).not.toBeNull();
      }
      expect(
        doc.querySelector('footer a[href="/features/mcp"]'),
      ).not.toBeNull();
      doc.querySelectorAll("script, details").forEach((el) => el.remove());
      expect(doc.body.textContent).not.toMatch(
        /\bHub\b|\bv4\b|\bBeta\b|read_calendar|review_training|preview_workouts/i,
      );
    },
  );

  it("supports keyboard navigation and independent, reversible preview changes", async () => {
    const { common, clients } = enMessages.mcpClientPages;
    const copy = common.demo;
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    try {
      await act(async () =>
        root.render(
          createElement(McpCoachingPreview, {
            client: "Gemini",
            icon: "gemini",
            copy,
            replies: clients.gemini.hero.replies,
            visuals: ["plan", "fuel", "load"],
          }),
        ),
      );
      const tabs = container.querySelectorAll<HTMLButtonElement>("[role=tab]");
      const panel = () =>
        container.querySelector<HTMLElement>("[role=tabpanel]:not([hidden])")!;
      const action = (label: string) =>
        act(async () => {
          [...panel().querySelectorAll("button")]
            .find((button) => button.textContent === label)!
            .click();
        });
      tabs[0].focus();
      for (const [key, index] of [
        ["ArrowLeft", 2],
        ["ArrowRight", 0],
        ["End", 2],
        ["Home", 0],
      ] as const) {
        await act(async () => {
          document.activeElement!.dispatchEvent(
            new KeyboardEvent("keydown", { key, bubbles: true }),
          );
        });
        expect(document.activeElement).toBe(tabs[index]);
        expect(panel().textContent).toContain(copy.scenes[index].question);
      }
      await action(copy.confirm);
      expect(panel().textContent).toContain(copy.scenes[0].done);
      await act(async () => tabs[1].click());
      await action(copy.skip);
      expect(panel().textContent).toContain(copy.skipped);
      await action(copy.reset);
      expect(panel().textContent).toContain(copy.scenes[1].change);
      await act(async () => tabs[0].click());
      expect(panel().textContent).toContain(copy.scenes[0].done);
    } finally {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    }
  });

  it("keeps the client pages free of terminal chrome and obsolete branding", () => {
    const sourceFiles = [
      path.join(
        DOCS_ROOT,
        "src/app/[lang]/(home)/features/mcp/[client]/page.tsx",
      ),
      path.join(DOCS_ROOT, "src/components/mcp/McpClientFlowDiagram.tsx"),
      path.join(DOCS_ROOT, "src/lib/mcp-client-pages.ts"),
    ];
    for (const filePath of sourceFiles) {
      const source = fs.readFileSync(filePath, "utf8");
      expect(source).not.toMatch(
        /ProductBrowserChrome|bg-neutral-950|styles\.eyebrow/,
      );
      expect(source, `Found <select> in ${filePath}`).not.toMatch(/<select\b/);
      expect(source, `Found green-dot badge in ${filePath}`).not.toMatch(
        /animate-ping|bg-emerald|bg-green/,
      );
      expect(
        source,
        `Found green left border stripe in ${filePath}`,
      ).not.toMatch(/border-l-2\s+border-brand/);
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

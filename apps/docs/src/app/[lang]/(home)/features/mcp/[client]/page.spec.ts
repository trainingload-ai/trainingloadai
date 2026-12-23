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
  BILINGUAL_EN_JA_PATHS,
  BILINGUAL_EN_ZH_PATHS,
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
  MCP_AI_CLIENT_PAGE_SLUGS,
  MCP_CLIENT_PAGE_CONFIGS,
  MCP_CLIENT_PAGE_PATHS,
  MCP_CLIENT_PAGE_SLUGS,
  MCP_DATA_SOURCE_PAGE_SLUGS,
  MCP_DIAGRAM_SOURCE_SUBPAGE_HREFS,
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
const jaMessages = JSON.parse(
  fs.readFileSync(
    path.resolve(process.cwd(), "../../packages/messages/docs/ja.json"),
    "utf8",
  ),
);

const zhMessages = JSON.parse(
  fs.readFileSync(
    path.resolve(process.cwd(), "../../packages/messages/docs/zh.json"),
    "utf8",
  ),
);

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: vi.fn(
    async ({ locale = "en", namespace }: { locale?: string; namespace?: string }) =>
      createTranslator({
        locale,
        messages:
          locale === "ja"
            ? jaMessages
            : locale === "zh"
              ? zhMessages
              : enMessages,
        namespace,
      }),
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

const NON_BILINGUAL_EN_ZH_LOCALES = [
  "zh-hant",
  "ja",
  "de",
  "es",
  "fr",
  "it",
  "ko",
  "pt-BR",
] as const;

const ENGLISH_ONLY_MCP_CLIENT_SLUGS = MCP_CLIENT_PAGE_SLUGS.filter(
  (slug) => slug !== "deepseek",
);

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
    lead: "Connect TrainingLoad.ai to Claude to plan your week, rehearse race fueling, and check recovery using your watch data.",
    manualSnippetToken: "https://api.trainingload.ai/mcp",
  },
  chatgpt: {
    canonical: "https://www.trainingload.ai/features/mcp/chatgpt",
    title: "ChatGPT MCP for Garmin & Running Data | TrainingLoad.ai MCP",
    description:
      "Connect ChatGPT to Garmin, COROS & Strava for free with TrainingLoad.ai MCP. Turn your real training load and workouts into weekly plans and fueling advice.",
    h1: "AI endurance coaching with ChatGPT",
    lead: "Connect ChatGPT to TrainingLoad.ai and ask how your latest workouts, sleep, and heart rate should shape your next run.",
    manualSnippetToken: "https://api.trainingload.ai/mcp",
  },
  grok: {
    canonical: "https://www.trainingload.ai/features/mcp/grok",
    title: "Grok MCP for Garmin, COROS & Strava | TrainingLoad.ai MCP",
    description:
      "Connect Grok to Garmin, COROS & Strava for free with TrainingLoad.ai MCP. Plan your training week, check fatigue, dial in fueling, and sync to your watch.",
    h1: "AI endurance coaching with Grok",
    lead: "Bring your Garmin, COROS, or Strava workouts into Grok with TrainingLoad.ai. Adjust your week and sync approved changes to your watch.",
    manualSnippetToken: "https://api.trainingload.ai/mcp",
  },
  cursor: {
    canonical: "https://www.trainingload.ai/features/mcp/cursor",
    title: "Cursor MCP for Garmin & Training Load | TrainingLoad.ai MCP",
    description:
      "Connect Cursor to Garmin, COROS & Strava for free with TrainingLoad.ai MCP. Paste one setup prompt to configure ~/.cursor/mcp.json and review training load.",
    h1: "AI endurance coaching in Cursor",
    lead: "Connect TrainingLoad.ai to review workouts, check fatigue, and update your plan in Cursor. Access is read-only by default.",
    manualSnippetToken: '"trainingloadai"',
  },
  deepseek: {
    canonical: "https://www.trainingload.ai/features/mcp/deepseek",
    title: "DeepSeek & DSH MCP Server for Garmin & Strava | TrainingLoad.ai",
    description:
      "Connect DeepSeek & DeepSeek Harness (dsh) to Garmin, Strava, COROS, Apple Health & Intervals.icu for free via TrainingLoad.ai MCP. OAuth 2.1, real load.",
    h1: "Bring your training into DeepSeek",
    lead: "Connect Garmin, Strava, COROS, Intervals.icu, or Apple Health once into TrainingLoad.ai—then use DeepSeek or DeepSeek Harness (dsh) to review load, adapt your week, and confirm workouts.",
    manualSnippetToken: "@deepseek-ai/dsh-mcp-client",
  },
  garmin: {
    canonical: "https://www.trainingload.ai/features/mcp/garmin",
    title: "Garmin MCP Server for Claude, ChatGPT & Grok | TrainingLoad.ai",
    description:
      "Connect Garmin Connect to Claude, ChatGPT, Gemini, Grok or Codex for free with TrainingLoad.ai MCP. Analyze load, plan your week, and push watch workouts.",
    h1: "Connect Garmin to any AI",
    lead: "Sync Garmin Connect once with TrainingLoad.ai—no scripts or passwords. Ask Claude, ChatGPT, Gemini, or Grok to plan and push watch workouts.",
    manualSnippetToken: "https://api.trainingload.ai/mcp",
  },
  coros: {
    canonical: "https://www.trainingload.ai/features/mcp/coros",
    title: "COROS MCP Server for Claude, Gemini & ChatGPT | TrainingLoad.ai",
    description:
      "Connect COROS to Claude, Gemini, ChatGPT, Grok or Codex for free with TrainingLoad.ai MCP. Sync EvoLab runs, check load, and push 7-day watch workouts.",
    h1: "Connect COROS to any AI",
    lead: "Sync COROS once with TrainingLoad.ai—no scripts or passwords. Ask Claude, Gemini, ChatGPT, or Grok to plan and push watch workouts.",
    manualSnippetToken: "https://api.trainingload.ai/mcp",
  },
  "apple-health": {
    canonical: "https://www.trainingload.ai/features/mcp/apple-health",
    title: "Apple Health MCP for Claude, ChatGPT & Gemini | TrainingLoad.ai",
    description:
      "Connect Apple Health and Apple Watch workouts to Claude, ChatGPT, Gemini or Grok for free via TrainingLoad.ai MCP. Optional HRV & sleep access, OAuth 2.1.",
    h1: "Apple Health in any AI",
    lead: "Sync Apple Watch workouts and optional recovery via the free iOS app, then ask Claude, ChatGPT, Gemini, or Grok—read-only by default.",
    manualSnippetToken: "https://api.trainingload.ai/mcp",
  },
  "intervals-icu": {
    canonical: "https://www.trainingload.ai/features/mcp/intervals-icu",
    title: "Intervals.icu MCP for Claude, ChatGPT & Codex | TrainingLoad.ai",
    description:
      "Connect Intervals.icu to Claude, ChatGPT, Codex, Gemini or Grok for free with TrainingLoad.ai MCP. Sync activities, check CTL/ATL/TSB, and confirm plan edits.",
    h1: "Intervals.icu in every AI app",
    lead: "Sync Intervals.icu activities and calendar once, then ask Claude, ChatGPT, Codex, or Gemini to review intervals and confirm calendar edits.",
    manualSnippetToken: "https://api.trainingload.ai/mcp",
  },
  strava: {
    canonical: "https://www.trainingload.ai/features/mcp/strava",
    title: "Strava MCP Server for Claude, ChatGPT & Grok | TrainingLoad.ai",
    description:
      "Connect Strava to Claude, ChatGPT, Gemini, Grok or Codex for free with TrainingLoad.ai MCP. Turn synced runs & rides into training load, plans, and fueling.",
    h1: "Your Strava runs in any AI",
    lead: "Sync Strava runs and rides into TrainingLoad.ai for real load and zones—then ask Claude, ChatGPT, Gemini, or Grok to plan weeks and fueling.",
    manualSnippetToken: "https://api.trainingload.ai/mcp",
  },
  wahoo: {
    canonical: "https://www.trainingload.ai/features/mcp/wahoo",
    title: "Wahoo MCP Server for Claude, ChatGPT & Gemini | TrainingLoad.ai",
    description:
      "Connect Wahoo ELEMNT & KICKR workouts to Claude, ChatGPT, Gemini, Grok or Codex for free with TrainingLoad.ai MCP. Analyze load and push 7-day workouts.",
    h1: "Connect Wahoo to any AI",
    lead: "Sync Wahoo ELEMNT and KICKR workouts once with TrainingLoad.ai—no FIT exports. Ask Claude, ChatGPT, Gemini, or Grok to plan and push workouts.",
    manualSnippetToken: "https://api.trainingload.ai/mcp",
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

function routeExistsInDocs(href: string, locale = "en"): boolean {
  if (href === "/" || href === `/${locale}`) return true;
  const normalizedHref =
    locale !== "en" && href.startsWith(`/${locale}/`)
      ? href.slice(`/${locale}`.length)
      : href;
  if (normalizedHref.startsWith("/docs/")) {
    const slug = normalizedHref.slice("/docs/".length);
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
  if (normalizedHref.startsWith("/features/mcp/")) {
    const slug = normalizedHref.slice("/features/mcp/".length);
    return (
      (MCP_CLIENT_PAGE_SLUGS as readonly string[]).includes(slug) &&
      isLocaleAllowedForPath(locale, normalizedHref)
    );
  }
  const routeSegment = normalizedHref.replace(/^\/+/, "");
  const pagePath = path.join(
    DOCS_ROOT,
    "src/app/[lang]/(home)",
    routeSegment,
    "page.tsx",
  );
  return fs.existsSync(pagePath) && isLocaleAllowedForPath(locale, normalizedHref);
}

describe("MCP client & data-source landing pages (/features/mcp/*)", () => {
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

    expect(seenTitles.size).toBe(14);
    expect(seenH1s.size).toBe(14);
  });

  it("enforces strict platform capability truthfulness across the 6 data-source pages", () => {
    const enJson = JSON.parse(
      fs.readFileSync(path.join(MESSAGES_DIR, "en.json"), "utf8"),
    );
    const clients = enJson.mcpClientPages.clients;

    const stravaText = readLeafStrings(clients.strava).join("\n");
    expect(stravaText).not.toMatch(
      /push(?:ing)?\s+(?:structured\s+|planned\s+)?workouts?\s+(?:back\s+)?to\s+Strava|auto[- ]?push\s+to\s+Strava|7-day\s+(?:watch|calendar)\s+(?:push|delivery)\s+to\s+Strava/i,
    );
    expect(stravaText).toMatch(/never exposes precise GPS tracks/i);

    const appleHealthText = readLeafStrings(clients["apple-health"]).join("\n");
    expect(appleHealthText).toMatch(/iOS app/i);
    expect(appleHealthText).toMatch(/health:read/i);
    expect(appleHealthText).toMatch(/off by default|stays off unless you opt in/i);

    const garminText = readLeafStrings(clients.garmin).join("\n");
    expect(garminText).toMatch(/7-day/i);
    expect(garminText).toMatch(/strength/i);

    const corosText = readLeafStrings(clients.coros).join("\n");
    expect(corosText).toMatch(/7-day/i);
    expect(corosText).toMatch(/two-way/i);

    const wahooText = readLeafStrings(clients.wahoo).join("\n");
    expect(wahooText).toMatch(/7-day/i);
    expect(wahooText).toMatch(/two-way/i);
    expect(wahooText).toMatch(/ELEMNT/i);

    const intervalsText = readLeafStrings(clients["intervals-icu"]).join("\n");
    expect(intervalsText).toMatch(/7-day/i);
    expect(intervalsText).toMatch(/API key/i);
  });

  it("returns exact Metadata for EN (+ JA for garmin, + ZH for deepseek) and throws notFound() for blocked locales and unknown slugs", async () => {
    for (const slug of MCP_CLIENT_PAGE_SLUGS) {
      const expected = EXPECTED_SEO[slug];
      const isJaAllowed = slug === "garmin";
      const metadata = await generateMetadata({
        params: Promise.resolve({ lang: "en", client: slug }),
      });

      expect(metadata.title).toBe(expected.title);
      expect(metadata.description).toBe(expected.description);
      expect(metadata.alternates).toEqual({
        canonical: expected.canonical,
        languages: isJaAllowed
          ? {
              en: expected.canonical,
              ja: "https://www.trainingload.ai/ja/features/mcp/garmin",
              "x-default": expected.canonical,
            }
          : slug === "deepseek"
            ? {
                en: expected.canonical,
                "zh-Hans":
                  "https://www.trainingload.ai/zh/features/mcp/deepseek",
                "x-default": expected.canonical,
              }
            : {
                en: expected.canonical,
                "x-default": expected.canonical,
              },
      });
      expect(metadata.robots).toMatchObject({
        index: true,
        follow: true,
      });

      const blockedLocales =
        slug === "deepseek"
          ? NON_BILINGUAL_EN_ZH_LOCALES
          : isJaAllowed
            ? NON_ENGLISH_LOCALES.filter((l) => l !== "ja")
            : NON_ENGLISH_LOCALES;
      for (const locale of blockedLocales) {
        await expect(
          generateMetadata({
            params: Promise.resolve({ lang: locale, client: slug }),
          }),
        ).rejects.toThrow("NEXT_NOT_FOUND");
      }

      if (isJaAllowed) {
        const jaMeta = await generateMetadata({
          params: Promise.resolve({ lang: "ja", client: slug }),
        });
        expect(jaMeta.title).toBe(
          "Garmin MCP サーバー（Claude・ChatGPT・Gemini 無料連携）｜TrainingLoad.ai",
        );
        expect(jaMeta.description).toBe(
          "Garmin Connect を Claude・ChatGPT・Gemini・Grok・Codex に無料連携できるリモート MCP サーバー。パスワード共有やローカルスクリプト不要で負荷分析からワークアウト同期まで完結。",
        );
        expect(jaMeta.alternates).toEqual({
          canonical: "https://www.trainingload.ai/ja/features/mcp/garmin",
          languages: {
            en: expected.canonical,
            ja: "https://www.trainingload.ai/ja/features/mcp/garmin",
            "x-default": expected.canonical,
          },
        });
      }
    }

    const zhDeepSeekMetadata = await generateMetadata({
      params: Promise.resolve({ lang: "zh", client: "deepseek" }),
    });
    expect(zhDeepSeekMetadata.title).toBe(
      "DeepSeek / DSH 运动训练 MCP 服务：连接佳明、高驰与 Strava | TrainingLoad.ai",
    );
    expect(zhDeepSeekMetadata.description).toBe(
      "通过免费的 TrainingLoad.ai 远程 MCP 服务，30 秒将佳明（Garmin）、高驰（COROS）、Strava、Intervals.icu 与 Apple Health 训练负荷和课表接入 DeepSeek 及 DeepSeek Harness（DSH）。",
    );
    expect(zhDeepSeekMetadata.alternates).toEqual({
      canonical: "https://www.trainingload.ai/zh/features/mcp/deepseek",
      languages: {
        en: "https://www.trainingload.ai/features/mcp/deepseek",
        "zh-Hans": "https://www.trainingload.ai/zh/features/mcp/deepseek",
        "x-default": "https://www.trainingload.ai/features/mcp/deepseek",
      },
    });
    expect(zhDeepSeekMetadata.robots).toMatchObject({
      index: true,
      follow: true,
    });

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
      "claude-code": "/features/mcp/claude-code",
      dsh: "/features/mcp/deepseek",
    });
    expect(MCP_DIAGRAM_SOURCE_SUBPAGE_HREFS).toEqual({
      garmin: "/features/mcp/garmin",
      coros: "/features/mcp/coros",
      strava: "/features/mcp/strava",
      intervals: "/features/mcp/intervals-icu",
      appleHealth: "/features/mcp/apple-health",
      wahoo: "/features/mcp/wahoo",
    });
    for (const href of [
      ...Object.values(MCP_DIAGRAM_SUBPAGE_HREFS),
      ...Object.values(MCP_DIAGRAM_SOURCE_SUBPAGE_HREFS),
    ]) {
      expect(routeExistsInDocs(href)).toBe(true);
    }
  });

  it("registers /features/mcp/* with 13 EN-only routes and strict EN+ZH bilingual deepseek (15 URLs total, 0 legacy /mcp/*, 0 leaks to other 8 locales)", async () => {
    expect(MCP_CLIENT_PAGE_PATHS).toEqual([
      "/features/mcp/claude-code",
      "/features/mcp/codex",
      "/features/mcp/gemini",
      "/features/mcp/claude",
      "/features/mcp/chatgpt",
      "/features/mcp/grok",
      "/features/mcp/cursor",
      "/features/mcp/deepseek",
      "/features/mcp/garmin",
      "/features/mcp/coros",
      "/features/mcp/apple-health",
      "/features/mcp/intervals-icu",
      "/features/mcp/strava",
      "/features/mcp/wahoo",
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
      "/mcp/deepseek",
      "/mcp/garmin",
      "/mcp/coros",
      "/mcp/apple-health",
      "/mcp/intervals-icu",
      "/mcp/strava",
      "/mcp/wahoo",
    ]) {
      expect(ENGLISH_ONLY_ROUTES).not.toContain(legacyPath);
      expect(ENGLISH_ONLY_INDEXED_PATHS).not.toContain(legacyPath);
      expect(BILINGUAL_EN_ZH_PATHS).not.toContain(legacyPath);
    }

    expect(generateStaticParams()).toEqual([
      { lang: "en", client: "claude-code" },
      { lang: "en", client: "codex" },
      { lang: "en", client: "gemini" },
      { lang: "en", client: "claude" },
      { lang: "en", client: "chatgpt" },
      { lang: "en", client: "grok" },
      { lang: "en", client: "cursor" },
      { lang: "en", client: "deepseek" },
      { lang: "zh", client: "deepseek" },
      { lang: "en", client: "garmin" },
      { lang: "ja", client: "garmin" },
      { lang: "en", client: "coros" },
      { lang: "en", client: "apple-health" },
      { lang: "en", client: "intervals-icu" },
      { lang: "en", client: "strava" },
      { lang: "en", client: "wahoo" },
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
      "https://www.trainingload.ai/features/mcp/apple-health",
      "https://www.trainingload.ai/features/mcp/chatgpt",
      "https://www.trainingload.ai/features/mcp/claude",
      "https://www.trainingload.ai/features/mcp/claude-code",
      "https://www.trainingload.ai/features/mcp/codex",
      "https://www.trainingload.ai/features/mcp/coros",
      "https://www.trainingload.ai/features/mcp/cursor",
      "https://www.trainingload.ai/features/mcp/deepseek",
      "https://www.trainingload.ai/features/mcp/garmin",
      "https://www.trainingload.ai/features/mcp/gemini",
      "https://www.trainingload.ai/features/mcp/grok",
      "https://www.trainingload.ai/features/mcp/intervals-icu",
      "https://www.trainingload.ai/features/mcp/strava",
      "https://www.trainingload.ai/features/mcp/wahoo",
      "https://www.trainingload.ai/ja/features/mcp/garmin",
      "https://www.trainingload.ai/zh/features/mcp/deepseek",
    ]);

    for (const slug of ENGLISH_ONLY_MCP_CLIENT_SLUGS) {
      const routePath = `/features/mcp/${slug}`;
      const canonical = EXPECTED_SEO[slug].canonical;
      const isJaAllowed = slug === "garmin";

      if (isJaAllowed) {
        expect(BILINGUAL_EN_JA_PATHS).toContain(routePath);
        expect(isLocaleAllowedForPath("en", routePath)).toBe(true);
        expect(isLocaleAllowedForPath("ja", routePath)).toBe(true);
        expect(seoIndexedLanguagesForPath(routePath)).toEqual(["en", "ja"]);
        expect(
          absoluteAlternatesForPath("https://www.trainingload.ai", routePath),
        ).toEqual({
          en: canonical,
          ja: `https://www.trainingload.ai/ja${routePath}`,
          "x-default": canonical,
        });
      } else {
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
      }

      const entry = entries.find((item) => item.url === canonical);
      expect(entry).toBeDefined();
      expect(entry?.alternates?.languages).toEqual(
        isJaAllowed
          ? {
              en: canonical,
              ja: `https://www.trainingload.ai/ja${routePath}`,
              "x-default": canonical,
            }
          : {
              en: canonical,
              "x-default": canonical,
            },
      );

      for (const locale of NON_ENGLISH_LOCALES) {
        if (isJaAllowed && locale === "ja") {
          expect(isLocaleAllowedForPath("ja", routePath)).toBe(true);
          expect(urls).toContain(
            `https://www.trainingload.ai/ja${routePath}`,
          );
          const jaResp = proxy(
            new NextRequest(`https://www.trainingload.ai${routePath}`, {
              headers: { cookie: "NEXT_LOCALE=ja" },
            }),
            {} as never,
          ) as Response;
          expect(jaResp.status).toBe(307);
          expect(jaResp.headers.get("location")).toBe(
            `https://www.trainingload.ai/ja${routePath}`,
          );
          continue;
        }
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

    // Strict EN + ZH bilingual whitelist for /features/mcp/deepseek
    const deepseekPath = "/features/mcp/deepseek";
    const deepseekEnUrl = "https://www.trainingload.ai/features/mcp/deepseek";
    const deepseekZhUrl = "https://www.trainingload.ai/zh/features/mcp/deepseek";
    const expectedDeepseekAlternates = {
      en: deepseekEnUrl,
      "zh-Hans": deepseekZhUrl,
      "x-default": deepseekEnUrl,
    };

    expect(BILINGUAL_EN_ZH_PATHS).toContain(deepseekPath);
    expect(ENGLISH_ONLY_ROUTES).not.toContain(deepseekPath);
    expect(ENGLISH_ONLY_INDEXED_PATHS).not.toContain(deepseekPath);
    expect(isLocaleAllowedForPath("en", deepseekPath)).toBe(true);
    expect(isLocaleAllowedForPath("zh", deepseekPath)).toBe(true);
    expect(seoIndexedLanguagesForPath(deepseekPath)).toEqual(["en", "zh"]);
    expect(
      absoluteAlternatesForPath("https://www.trainingload.ai", deepseekPath),
    ).toEqual(expectedDeepseekAlternates);

    const enDeepseekEntry = entries.find((item) => item.url === deepseekEnUrl);
    const zhDeepseekEntry = entries.find((item) => item.url === deepseekZhUrl);
    expect(enDeepseekEntry?.alternates?.languages).toEqual(
      expectedDeepseekAlternates,
    );
    expect(zhDeepseekEntry?.alternates?.languages).toEqual(
      expectedDeepseekAlternates,
    );

    const zhProxyResponse = proxy(
      new NextRequest(deepseekEnUrl, {
        headers: { cookie: "NEXT_LOCALE=zh" },
      }),
      {} as never,
    ) as Response;
    expect(zhProxyResponse.status).toBe(307);
    expect(zhProxyResponse.headers.get("location")).toBe(deepseekZhUrl);

    for (const locale of NON_BILINGUAL_EN_ZH_LOCALES) {
      expect(isLocaleAllowedForPath(locale, deepseekPath)).toBe(false);
      expect(urls).not.toContain(
        `https://www.trainingload.ai/${locale}${deepseekPath}`,
      );

      const response = proxy(
        new NextRequest(deepseekEnUrl, {
          headers: { cookie: `NEXT_LOCALE=${locale}` },
        }),
        {} as never,
      ) as Response;
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBe(
        `https://www.trainingload.ai/en${deepseekPath}`,
      );
    }
  });

  it("renders /ja/features/mcp/garmin with exact Japanese H1, 1:1 telemetry, bidirectional setup icon, 5 FAQs, and zero dead /ja/* links", async () => {
    const html = renderToStaticMarkup(
      await McpClientLandingPage({
        params: Promise.resolve({ lang: "ja", client: "garmin" }),
      }),
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelectorAll("h1")).toHaveLength(1);
    expect(doc.querySelector("h1")?.textContent).toBe(
      "Garmin を、すべての AI へ",
    );
    expect(html).toContain("CTL 68");
    expect(html).toContain("ATL 74");
    expect(html).toContain("TSB −6");
    expect(html).toContain("4×8分 @ 4:05/km");
    expect(html).toContain("日曜 26 km");
    expect(html).toContain("65 g/hr");
    expect(html).toContain("HRV 64 ms");
    expect(html).toContain("25分 · 50分 · 75分 · 100分");
    expect(html).not.toContain("25m · 50m");
    expect(html).toContain(
      "ブラウザの OAuth 2.1 画面で trainingloadai の連携を承認してください。",
    );
    expect(html).toContain("自動で Garmin ウォッチへ送信します。");
    expect(
      doc.querySelector("#setup li:first-child .lucide-arrow-right-left"),
    ).not.toBeNull();
    expect(
      doc.querySelector('footer a[href="/ja/features/mcp"]'),
    ).not.toBeNull();
    expect(doc.querySelector('footer a[href="/ja/ai-coach"]')).not.toBeNull();
    expect(
      doc.querySelector('footer a[href="/ja/training-load"]'),
    ).not.toBeNull();
    expect(html).not.toContain("/ja/features/mcp/claude");
    expect(html).not.toContain("/features/mcp/claude");
    expect(doc.querySelectorAll("#faq details")).toHaveLength(5);
    const graph = JSON.parse(
      doc.querySelector('script[type="application/ld+json"]')!.textContent!,
    )["@graph"];
    expect(graph[3].mainEntity).toHaveLength(5);
    doc.querySelectorAll("script, details").forEach((el) => el.remove());
    expect(doc.body.textContent).not.toMatch(/\bHub\b|ハブ|\bv4\b|\bBeta\b/i);
    expect(doc.body.textContent).not.toContain("Trainingload.ai");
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
      const isDataSource = (
        MCP_DATA_SOURCE_PAGE_SLUGS as readonly string[]
      ).includes(client);
      const tabs = doc.querySelectorAll("[role=tablist] [role=tab]");
      const bridge = doc.querySelector("[role=tablist]")?.previousElementSibling;
      expect(bridge?.querySelectorAll("svg")).toHaveLength(isDataSource ? 5 : 2);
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
        expect(panel?.textContent).toContain(
          "confirmLabel" in copy ? copy.confirmLabel : "Confirm & sync",
        );
        expect(panel?.querySelector("svg[viewBox]")).not.toBeNull();
      });
      expect(doc.querySelector("#setup h2")?.textContent).toBe(
        "Connect " + copy.shortName + " in 30 seconds — free",
      );
      expect(doc.querySelectorAll("#setup li")).toHaveLength(3);
      const connection = doc.querySelector("#setup li:first-child");
      if (isDataSource) {
        const twoWay =
          client === "garmin" ||
          client === "intervals-icu" ||
          client === "coros" ||
          client === "wahoo";
        expect(connection?.querySelectorAll("svg")).toHaveLength(2);
        expect(
          connection?.querySelector(
            twoWay ? ".lucide-arrow-right-left" : ".lucide-arrow-right",
          ),
        ).not.toBeNull();
      } else {
        expect(connection?.querySelectorAll("svg")).toHaveLength(6);
      }
      const prompt = doc.querySelector("#setup li:nth-child(2) code");
      expect(prompt?.textContent).toBe("setup.md");
      expect(prompt?.parentElement?.querySelectorAll("svg")).toHaveLength(
        isDataSource ? 5 : 2,
      );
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
      if (client === "strava" || client === "apple-health") {
        expect(decisions[0].textContent).toContain("Paired watch delivery");
        expect(decisions[0].textContent).not.toContain("7-day watch push");
        expect(decisions[0].querySelector("p")?.textContent).toMatch(
          /calendar.+paired watch\./,
        );
      } else {
        expect(decisions[0].textContent).toContain(common.charts.push);
        expect(decisions[0].querySelector("p")?.textContent).toBe(
          common.coaching.items[0].body,
        );
      }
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
      const sources = doc.querySelectorAll("#data-ownership ul:first-child li");
      const flowClients = doc.querySelectorAll("#data-ownership ul:last-child li");
      expect(sources).toHaveLength(9);
      expect(sources[5].textContent).toBe("Wahoo");
      expect(sources[5].querySelector("a")?.getAttribute("href")).toBe(
        "/features/mcp/wahoo",
      );
      expect(flowClients).toHaveLength(10);
      expect(
        [...flowClients].map((node) => node.textContent),
      ).toEqual([
        "Claude",
        common.data.claude,
        "ChatGPT",
        "Gemini",
        "Grok",
        "Codex",
        "Cursor",
        "DSH",
        "WorkBuddy",
        common.data.all,
      ]);
      expect(
        [...flowClients]
          .filter((node) => !node.querySelector("a"))
          .map((node) => node.textContent),
      ).toEqual(["WorkBuddy"]);
      expect(flowClients[8].querySelector("a")).toBeNull();
      expect(doc.querySelectorAll("#data-ownership a")).toHaveLength(15);
      const currentLink = doc.querySelector(
        "#data-ownership a[aria-current=page]",
      );
      expect(currentLink?.getAttribute("href")).toBe(config.routePath);
      if (isDataSource) {
        expect(
          doc.querySelector(
            `#data-ownership ul:first-child a[aria-current=page][href="${config.routePath}"]`,
          ),
        ).not.toBeNull();
        expect(
          doc.querySelector("#data-ownership ul:last-child a[aria-current=page]"),
        ).toBeNull();
      } else {
        expect(
          doc.querySelector(
            `#data-ownership ul:last-child a[aria-current=page][href="${config.routePath}"]`,
          ),
        ).not.toBeNull();
        expect(
          doc.querySelector("#data-ownership ul:first-child a[aria-current=page]"),
        ).toBeNull();
      }
      for (const aiSlug of MCP_AI_CLIENT_PAGE_SLUGS) {
        expect(
          doc.querySelector(
            `#data-ownership ul:last-child a[href="/features/mcp/${aiSlug}"]`,
          ),
        ).not.toBeNull();
      }
      for (const sourceSlug of MCP_DATA_SOURCE_PAGE_SLUGS) {
        expect(
          doc.querySelector(
            `#data-ownership ul:first-child a[href="/features/mcp/${sourceSlug}"]`,
          ),
        ).not.toBeNull();
      }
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

  it("renders /zh/features/mcp/deepseek with full Simplified Chinese copy, 5-question FAQPage JSON-LD, zero forbidden words, and zero dead /zh/* links", async () => {
    const zhMcpClientPages = zhMessages.mcpClientPages;
    expect(zhMcpClientPages).toBeDefined();

    const forbiddenZhPatterns = [
      /\bHub\b/i,
      /中枢|中樞/,
      /\bMCP[\s-]?v4\b/i,
      /\bv4\b/i,
      /\bBeta\b/i,
      /Trainingload\.ai/,
      /\btrainingload\b(?!\.ai)/i,
    ];
    for (const text of readLeafStrings(zhMcpClientPages)) {
      expect(text.trim().length).toBeGreaterThan(0);
      for (const pattern of forbiddenZhPatterns) {
        expect(text, `Forbidden token matched in zh.json: ${text}`).not.toMatch(
          pattern,
        );
      }
    }

    const html = renderToStaticMarkup(
      await McpClientLandingPage({
        params: Promise.resolve({ lang: "zh", client: "deepseek" }),
      }),
    );
    const doc = new DOMParser().parseFromString(html, "text/html");

    expect(doc.querySelectorAll("h1")).toHaveLength(1);
    expect(doc.querySelector("h1")?.textContent).toBe(
      "把你的真实训练接入 DeepSeek",
    );
    expect(
      [...doc.querySelectorAll("header a")].map((a) => a.getAttribute("href")),
    ).toEqual([
      "/zh",
      "/zh/features/mcp",
      "https://app.trainingload.ai/zh/signup",
      "#setup",
    ]);

    const config = MCP_CLIENT_PAGE_CONFIGS.deepseek;
    const copy = zhMcpClientPages.clients.deepseek;

    // 1:1 telemetry & conversation check
    const panels = doc.querySelectorAll("[role=tabpanel]");
    expect(panels).toHaveLength(3);
    expect(panels[0]?.textContent).toContain("CTL 68");
    expect(panels[0]?.textContent).toContain("TSB −6");
    expect(panels[0]?.textContent).toContain("确认并同步");
    expect(panels[0]?.textContent).toContain(copy.hero.replies[0]);

    // Manual DSH config snippets
    const manual = doc.querySelector("#setup details:not([open])");
    expect(manual?.textContent).toContain("@deepseek-ai/dsh-mcp-client");
    expect(manual?.textContent).toContain("cordis.patch.yml");
    expect(
      manual?.querySelector('a[href="/zh/docs/mcp/connect"]'),
    ).not.toBeNull();

    // Diagram: DSH points to /zh/features/mcp/deepseek, no EN-only 404 /zh/features/mcp/claude links!
    const diagramLinks = [
      ...doc.querySelectorAll("#data-ownership a"),
    ].map((a) => a.getAttribute("href"));
    expect(diagramLinks).toEqual([
      "/zh/features/mcp/deepseek",
      "/zh/features/mcp",
    ]);
    expect(
      doc
        .querySelector("#data-ownership a[aria-current=page]")
        ?.getAttribute("href"),
    ).toBe("/zh/features/mcp/deepseek");

    // EVERY internal link on /zh/features/mcp/deepseek must resolve to an existing valid route
    const internalHrefs = [...doc.querySelectorAll("a[href^='/']")]
      .map((a) => a.getAttribute("href")!)
      .filter((href) => !href.startsWith("//"));
    expect(internalHrefs.length).toBeGreaterThanOrEqual(5);
    for (const href of internalHrefs) {
      expect(
        routeExistsInDocs(href, "zh"),
        `Dead or disallowed /zh/ internal link on /zh/features/mcp/deepseek: ${href}`,
      ).toBe(true);
    }

    // 5-question FAQPage + 3-level BreadcrumbList + WebPage + WebApplication JSON-LD
    expect(doc.querySelectorAll("#faq details:not([open])")).toHaveLength(5);
    const graph = JSON.parse(
      doc.querySelector('script[type="application/ld+json"]')!.textContent!,
    )["@graph"];
    expect(graph).toMatchObject([
      {
        "@type": "WebPage",
        url: "https://www.trainingload.ai/zh/features/mcp/deepseek",
        inLanguage: "zh-CN",
      },
      {
        "@type": "WebApplication",
        name: copy.metadata.applicationName,
      },
      {
        "@type": "BreadcrumbList",
      },
      {
        "@type": "FAQPage",
        mainEntity: normalizeSchemaFaqItems(copy.faq.items),
      },
    ]);
    expect(graph[2].itemListElement).toHaveLength(3);
    expect(graph[2].itemListElement.map((i: { name: string }) => i.name)).toEqual([
      "首页",
      "TrainingLoad.ai MCP",
      "DeepSeek",
    ]);
    expect(config.manualSnippets[0].code).toContain("@deepseek-ai/dsh-mcp-client");

    // Closing Chinese screenshots
    expect(
      doc.querySelectorAll('footer img[src*="/docs/daily/zh/getting-started-home"]'),
    ).toHaveLength(2);

    // Zero forbidden tokens in rendered text
    doc.querySelectorAll("script, details").forEach((el) => el.remove());
    expect(doc.body.textContent).not.toMatch(
      /\bHub\b|中枢|中樞|\bv4\b|\bBeta\b|read_calendar|review_training|preview_workouts/i,
    );
    expect(doc.body.textContent).not.toContain("Trainingload.ai");
  });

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

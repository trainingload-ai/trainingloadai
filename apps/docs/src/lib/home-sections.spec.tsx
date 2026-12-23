// @vitest-environment jsdom
import { resolve } from "node:path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { PricingPlansSection } from "@/components/PricingPlansSection";
import { getPricingCreditLabels } from "./ai-plan-pricing";
import { HomeMcpShowcase } from "../app/[lang]/(home)/_components/HomeMcpShowcase";
import { HomeOpenSourceSection } from "../app/[lang]/(home)/_components/HomeOpenSourceSection";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

const locales = [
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

function readDocsMessage(locale: string) {
  return JSON.parse(
    readFileSync(
      resolve("../../packages/messages/docs", `${locale}.json`),
      "utf8",
    ),
  );
}

vi.mock("next-intl/server", () => ({
  getTranslations: async ({
    locale,
    namespace,
  }: {
    locale: string;
    namespace: string;
  }) =>
    createTranslator({ locale, namespace, messages: readDocsMessage(locale) }),
}));

function parse(html: string) {
  return new DOMParser().parseFromString(html, "text/html");
}

describe("homepage visual and factual upgrade contract", () => {
  it.each(locales)(
    "combines the terminal and locale-safe platform links in %s",
    async (lang) => {
      const prefix = lang === "en" ? "" : `/${lang}`;
      const doc = parse(
        renderToStaticMarkup(
          await HomeMcpShowcase({
            lang,
            prefix,
            appUrl: `https://app.trainingload.ai/${lang}`,
          }),
        ),
      );
      const mcp = doc.querySelector("#mcp")!;
      expect(mcp.querySelector("h2")?.textContent).toBe("TrainingLoad.ai MCP");
      expect(mcp.querySelector("p")?.textContent).toContain("30");
      expect(mcp.querySelector("p")?.textContent).not.toMatch(
        /https?:|[.。]\s*\S/,
      );
      expect(mcp.querySelector("p")?.textContent).toMatch(
        /Gemini.*Grok.*Codex.*Claude.*ChatGPT.*DSH.*WorkBuddy/,
      );
      expect(
        Array.from(mcp.querySelectorAll("dd"), (node) => node.textContent),
      ).toEqual(["23", "11", "100%"]);
      expect(
        mcp.querySelectorAll(
          '[data-testid="mcp-hero-demo"] button[aria-pressed]',
        ),
      ).toHaveLength(3);
      expect(JSON.stringify(readDocsMessage(lang).home)).not.toMatch(
        /中枢|中樞/,
      );
      expect(mcp.textContent).not.toMatch(/\b(?:Hub|Beta|v4)\b|中枢|中樞/i);
      const diagram = mcp.querySelector("#platforms figure")!;
      expect(diagram.querySelector("strong")?.textContent).toBe(
        "TrainingLoad.ai",
      );
      const groups = Array.from(diagram.querySelectorAll("ul"), (group) =>
        Array.from(group.querySelectorAll("li"), (node) =>
          node.textContent?.trim(),
        ),
      );
      expect(groups[0]).toEqual(
        expect.arrayContaining([
          "Garmin",
          "COROS",
          "Strava",
          "Intervals.icu",
          "Apple Health",
          "Wahoo",
          "Suunto",
          "Polar",
        ]),
      );
      expect(groups[1].slice(0, 9)).toEqual([
        "Gemini",
        "Grok",
        "Codex",
        "Claude",
        "ChatGPT",
        "Cursor",
        "Claude Code",
        "DSH",
        "WorkBuddy",
      ]);
      const hrefs = Array.from(diagram.querySelectorAll("a"), (a) =>
        a.getAttribute("href"),
      );
      const feature = `${prefix}/features/mcp`;
      expect(hrefs.length).toBeGreaterThanOrEqual(13);
      expect(hrefs.filter((href) => href !== feature)).toEqual(
        lang === "en"
          ? [
              "garmin",
              "coros",
              "strava",
              "intervals-icu",
              "apple-health",
              "wahoo",
              "gemini",
              "grok",
              "codex",
              "claude",
              "chatgpt",
              "cursor",
              "claude-code",
              "deepseek",
            ].map((slug) => `/features/mcp/${slug}`)
          : lang === "ja"
            ? ["/ja/features/mcp/garmin"]
            : lang === "zh"
              ? ["/zh/features/mcp/deepseek"]
              : [],
      );
    },
  );

  it.each(locales)(
    "guides users from registration to the same one-click MCP prompt as the setup guide in %s",
    async (lang) => {
      const prefix = lang === "en" ? "" : `/${lang}`;
      const appUrl = `https://app.trainingload.ai/${lang}`;
      const { home, features } = readDocsMessage(lang);
      const { account, platform, setup } = home.mcpShowcase;
      const configurator = features.mcp.landing.connectSection.configurator;
      const writeText = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      vi.stubGlobal("navigator", { clipboard: { writeText } });
      vi.stubGlobal("matchMedia", () => ({
        matches: true,
        addEventListener() {},
        removeEventListener() {},
      }));
      const container = document.createElement("div");
      const root = createRoot(container);
      try {
        const section = await HomeMcpShowcase({ lang, prefix, appUrl });
        await act(async () => root.render(section));
        const steps = container.querySelector("#mcp > ol")!;
        expect(
          steps.previousElementSibling?.querySelector(
            '[data-testid="mcp-hero-demo"]',
          ),
        ).toBeTruthy();
        expect(steps.nextElementSibling?.id).toBe("platforms");
        const cards = Array.from(steps.querySelectorAll("li > article"));
        expect(cards).toHaveLength(3);
        for (const [i, copy] of [account, platform, setup].entries()) {
          const card = cards[i];
          expect(card.querySelector("h3")?.textContent).toBe(
            `${i + 1}${copy.title}`,
          );
          expect(card.querySelector("p")?.textContent).toBe(copy.description);
          expect(
            card.querySelectorAll('header [aria-hidden="true"] svg'),
          ).toHaveLength(i === 0 ? 0 : 4);
        }
        expect(
          Array.from(steps.querySelectorAll("a"), (a) =>
            a.getAttribute("href"),
          ),
        ).toEqual([
          appUrl,
          "#platforms",
          `${prefix}/features/mcp#connect-client`,
        ]);
        const button = cards[2].querySelector("button")!;
        expect(button.textContent).toBe(setup.copy);
        await act(async () => button.click());
        expect(writeText).toHaveBeenCalledExactlyOnceWith(
          configurator.oneClick.prompt,
        );
        expect(configurator.oneClick.prompt).toContain(
          "https://api.trainingload.ai/mcp/setup.md",
        );
        expect(button.textContent).toBe(configurator.copied);
        expect(
          cards[2].querySelector('[role="status"]')?.textContent?.trim(),
        ).toBe(configurator.copied);
      } finally {
        await act(async () => root.unmount());
        vi.unstubAllGlobals();
      }
    },
  );

  it.each(locales)(
    "keeps the three deployment choices and destinations in %s",
    async (lang) => {
      const prefix = lang === "en" ? "" : `/${lang}`;
      const appUrl = `https://app.trainingload.ai/${lang}`;
      const doc = parse(
        renderToStaticMarkup(await HomeOpenSourceSection({ lang, appUrl })),
      );
      const cards = Array.from(doc.querySelectorAll("#open-source article"));
      expect(cards).toHaveLength(3);
      expect(cards[0].parentElement?.className).toContain(
        "min-[960px]:grid-cols-3",
      );
      for (const card of cards) {
        expect(card.classList.contains("border-0")).toBe(true);
        expect(Array.from(card.children, (node) => node.tagName)).toEqual([
          "HEADER",
          "P",
          "FOOTER",
        ]);
      }
      expect(cards[1].textContent).toContain("Apple Silicon · arm64");
      expect(cards[2].textContent).toContain("AGPL-3.0-only");
      expect(cards[2].querySelector("code")?.textContent).toBe(
        "trainingload-ai/trainingloadai",
      );
      expect(
        cards.map((card) =>
          Array.from(card.querySelectorAll("a"), (link) =>
            link.getAttribute("href"),
          ),
        ),
      ).toEqual([
        [appUrl],
        [`${prefix}/download/macos`, `${prefix}/releases#macos`],
        [
          "https://github.com/trainingload-ai/trainingloadai",
          `${prefix}/docs/self-host`,
        ],
      ]);
    },
  );

  it.each(locales)(
    "keeps estimates inside the shared credit bullets in %s",
    (locale) => {
      const { pricingPage } = readDocsMessage(locale);
      const creditLabels = getPricingCreditLabels(locale, {});
      const doc = parse(
        renderToStaticMarkup(
          <NextIntlClientProvider
            locale={locale}
            messages={{ pricingPage }}
            timeZone="UTC"
          >
            <PricingPlansSection
              appUrl="/"
              creditLabels={creditLabels}
              newUserGift={{ days: 30, credits: "1,000" }}
            />
          </NextIntlClientProvider>,
        ),
      );
      const cards = doc.querySelectorAll("article");
      expect(cards[0].textContent).not.toMatch(/85–110|210–280/);
      for (const [index, plan, estimate] of [
        [1, "plus", /85–110.*25–45/],
        [2, "pro", /210–280.*60–110/],
      ] as const) {
        const line = cards[index].querySelector("li > span > span")!;
        expect(line.textContent).toMatch(estimate);
        expect(line.previousSibling?.textContent).toContain(creditLabels[plan]);
        expect(line.closest("li")?.querySelectorAll("svg")).toHaveLength(1);
      }
      const notes = doc.querySelectorAll("section > p");
      expect(notes[0].textContent).toMatch(/1×.*3×/);
      expect(notes[1].textContent).toBe(pricingPage.estimateNote);
      expect(notes[1].textContent).toContain("7");
    },
  );
});

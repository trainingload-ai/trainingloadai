import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HomeIntegrationLogos } from "../app/[lang]/(home)/_components/HomeIntegrationLogos";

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
      new URL(
        `../../../../packages/messages/docs/${locale}.json`,
        import.meta.url,
      ),
      "utf8",
    ),
  );
}

describe("homepage visual and factual upgrade contract", () => {
  it.each(locales)(
    "publishes accurate MCP 23-tool / 11-scope copy with zero legacy strings in %s",
    (locale) => {
      const { home } = readDocsMessage(locale);
      const mcpText = JSON.stringify(home.mcpShowcase);

      expect(mcpText).toContain("23");
      expect(mcpText).toContain("11");
      expect(mcpText).toContain("https://api.trainingload.ai/mcp");
      expect(mcpText).not.toMatch(/\b24\b/);
      expect(mcpText).not.toMatch(/\bv4\b/i);
      expect(JSON.stringify(home)).not.toMatch(/中枢|中樞/);
      expect(home.platforms.subtitle).toContain("COROS");
    },
  );

  it.each(locales)(
    "shows the same eight named integrations in both lists in %s",
    (locale) => {
      const { names } = readDocsMessage(locale).home.platforms;
      for (const variant of ["hero", "grid"] as const) {
        const html = renderToStaticMarkup(
          createElement(HomeIntegrationLogos, { names, variant }),
        );
        const labels = [...html.matchAll(/<li\b[^>]*>(.*?)<\/li>/g)].map(
          ([, content]) => content.replace(/<[^>]+>/g, ""),
        );
        expect(labels).toEqual([
          "Garmin",
          "Strava",
          "Apple Health",
          "COROS",
          "Intervals.icu",
          "Wahoo",
          "Suunto",
          "Polar",
        ]);
        expect(html.match(/<svg [^>]*aria-hidden="true"/g)).toHaveLength(8);
      }
    },
  );

  it("removes legacy green highlighter hero, zebra bands, and third-party directory badges", () => {
    const page = readFileSync(
      new URL("../app/[lang]/(home)/page.tsx", import.meta.url),
      "utf8",
    );
    const footer = readFileSync(
      new URL("../components/Footer.tsx", import.meta.url),
      "utf8",
    );
    const spotlight = readFileSync(
      new URL(
        "../app/[lang]/(home)/_components/HomeTrainingPlanSpotlight.tsx",
        import.meta.url,
      ),
      "utf8",
    );

    expect(page).not.toContain("bg-brand");
    expect(page).not.toContain("bg-secondary/70");
    expect(spotlight).not.toContain("bg-secondary/70");
    expect(spotlight).not.toContain("bg-brand ");
    expect(footer).not.toContain("DirectoryBadgesMarquee");
  });

  it("auto-loads the hero Demo via IntersectionObserver and requestIdleCallback without a manual trigger button or blurred fallback", () => {
    const demoPreview = readFileSync(
      new URL(
        "../app/[lang]/(home)/_components/HomeHeroDemoPreview.tsx",
        import.meta.url,
      ),
      "utf8",
    );

    expect(demoPreview).toContain("IntersectionObserver");
    expect(demoPreview).toContain("requestIdleCallback");
    expect(demoPreview).toContain("ref={previewRef}");
    expect(demoPreview).not.toContain("Interactive Demo");
    expect(demoPreview).not.toContain("交互体验 Demo");
    expect(demoPreview).not.toMatch(/\bPlay\b/);
    expect(demoPreview).not.toContain("right={");
    expect(demoPreview).not.toContain("backdrop-blur-md");
  });

  it("removes the pause autoplay button and outer gray stage wrapper boxes from product and MCP showcases", () => {
    const productShowcase = readFileSync(
      new URL(
        "../app/[lang]/(home)/_components/HomeProductShowcase.tsx",
        import.meta.url,
      ),
      "utf8",
    );
    const mcpStage = readFileSync(
      new URL(
        "../app/[lang]/(home)/_components/HomeMcpStage.tsx",
        import.meta.url,
      ),
      "utf8",
    );

    expect(productShowcase).not.toContain("pauseAnimation");
    expect(productShowcase).not.toContain("resumeAnimation");
    expect(productShowcase).toContain("bg-transparent p-0");
    expect(productShowcase).not.toContain(
      "rounded-overlay border-0 bg-surface",
    );

    expect(mcpStage).not.toContain("rounded-overlay border-0 bg-surface");
    expect(mcpStage).not.toContain("实时工具轨迹与写入确认闸门");
    expect(mcpStage).not.toContain("bg-[#111114]");
    expect(mcpStage).toContain("divide-y divide-divider");
  });
});

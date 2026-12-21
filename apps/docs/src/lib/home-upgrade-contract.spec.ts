// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  HomeIntegrationLogos,
  HomePlatformDiagram,
} from "../app/[lang]/(home)/_components/HomeIntegrationLogos";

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
      resolve(
        import.meta.dirname,
        `../../../../packages/messages/docs/${locale}.json`,
      ),
      "utf8",
    ),
  );
}

describe("homepage visual and factual upgrade contract", () => {
  it.each(locales)(
    "introduces the MCP clients in order and keeps the tool and scope counts in %s",
    (locale) => {
      const { home } = readDocsMessage(locale);
      const mcpText = JSON.stringify(home.mcpShowcase);

      expect(mcpText).toContain("23");
      expect(mcpText).toContain("11");
      expect(home.mcpShowcase.title).toBe("TrainingLoad.ai MCP");
      expect(home.mcpShowcase.description).toContain("30");
      expect(home.mcpShowcase.description).toMatch(
        /Gemini.*Grok.*Codex.*Claude.*ChatGPT.*DSH.*WorkBuddy/,
      );
      expect(home.mcpShowcase.description).not.toMatch(/https?:|[.。]\s*\S/);
      expect(mcpText).not.toMatch(/\b24\b/);
      expect(mcpText).not.toMatch(/\bv4\b/i);
      expect(JSON.stringify(home)).not.toMatch(/中枢|中樞/);
      expect(home.platforms.subtitle).toContain("COROS");
    },
  );

  it.each(locales)(
    "shows bare marks below the demo and converges eight sources on the app in %s",
    (locale) => {
      const { names, destination, formats, metrics } =
        readDocsMessage(locale).home.platforms;
      const strip = document.createElement("div");
      strip.innerHTML = renderToStaticMarkup(
        createElement(HomeIntegrationLogos, { names }),
      );
      const diagram = document.createElement("div");
      diagram.innerHTML = renderToStaticMarkup(
        createElement(HomePlatformDiagram, {
          names,
          destination,
          formats,
          metrics,
        }),
      );
      const labels = (container: Element) =>
        Array.from(container.querySelectorAll("li"), (row) => row.textContent);
      expect(labels(strip)).toEqual([
        "Garmin",
        "Strava",
        "Apple Health",
        "COROS",
        "Intervals.icu",
        "Wahoo",
        "Suunto",
        "Polar",
      ]);
      expect(Array.from(diagram.querySelectorAll("ul"), labels)).toEqual([
        ["Garmin", "COROS", "Wahoo", "Suunto"],
        ["Polar", "Strava", "Intervals.icu", "Apple Health"],
      ]);
      for (const container of [strip, diagram]) {
        expect(
          container.querySelectorAll('li > svg[aria-hidden="true"]'),
        ).toHaveLength(8);
        expect(
          container.querySelector("li circle, li rect, [data-home-card]"),
        ).toBeNull();
      }
      expect(
        diagram.querySelectorAll('path[vector-effect="non-scaling-stroke"]'),
      ).toHaveLength(8);
      expect(diagram.querySelectorAll("linearGradient")).toHaveLength(2);
      expect(
        diagram.querySelector('figcaption img[src*="LOGO.png"][alt=""]'),
      ).not.toBeNull();
      expect(diagram.querySelector("figcaption")?.textContent).toContain(
        "TrainingLoad.ai",
      );
      expect(
        Array.from(
          diagram.querySelectorAll("figcaption span"),
          (pill) => pill.textContent,
        ),
      ).toEqual(["FIT · GPX · TCX", "CTL · ATL · TSB"]);
    },
  );

  it("places the trust strip between the live demo and the plan spotlight", () => {
    const page = readFileSync(
      resolve(import.meta.dirname, "../app/[lang]/(home)/page.tsx"),
      "utf8",
    );
    expect(page).toMatch(
      /<HomeHeroDemoPreview\b[\s\S]*<HomeIntegrationLogos\b[\s\S]*<HomeTrainingPlanSpotlight\b/,
    );
  });

  it("removes legacy green highlighter hero, zebra bands, and third-party directory badges", () => {
    const page = readFileSync(
      resolve(import.meta.dirname, "../app/[lang]/(home)/page.tsx"),
      "utf8",
    );
    const footer = readFileSync(
      resolve(import.meta.dirname, "../components/Footer.tsx"),
      "utf8",
    );
    const spotlight = readFileSync(
      resolve(
        import.meta.dirname,
        "../app/[lang]/(home)/_components/HomeTrainingPlanSpotlight.tsx",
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
      resolve(
        import.meta.dirname,
        "../app/[lang]/(home)/_components/HomeHeroDemoPreview.tsx",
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
      resolve(
        import.meta.dirname,
        "../app/[lang]/(home)/_components/HomeProductShowcase.tsx",
      ),
      "utf8",
    );
    const mcpStage = readFileSync(
      resolve(
        import.meta.dirname,
        "../app/[lang]/(home)/_components/HomeMcpStage.tsx",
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

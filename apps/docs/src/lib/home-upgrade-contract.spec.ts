import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { integrationPlatforms } from "../app/[lang]/(home)/_components/HomeIntegrationLogos";

describe("homepage visual and factual upgrade contract", () => {
  it("includes COROS among live homepage integration logos", () => {
    const liveIds = integrationPlatforms
      .filter((p) => p.status === "live")
      .map((p) => p.id);

    expect(liveIds).toEqual(
      expect.arrayContaining([
        "garmin",
        "coros",
        "strava",
        "intervals",
        "wahoo",
        "suunto",
        "polar",
      ]),
    );
  });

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
        "../app/[lang]/(home)/_components/HomeMcpShowcase.tsx",
        import.meta.url,
      ),
      "utf8",
    );

    expect(productShowcase).not.toContain("pauseAnimation");
    expect(productShowcase).not.toContain("resumeAnimation");
    expect(productShowcase).toContain("bg-transparent p-0");
    expect(productShowcase).not.toContain("rounded-overlay border-0 bg-surface");

    expect(mcpStage).not.toContain("rounded-overlay border-0 bg-surface");
    expect(mcpStage).not.toContain("实时工具轨迹与写入确认闸门");
    expect(mcpStage).not.toContain("bg-[#111114]");
    expect(mcpStage).toContain("<McpHeroDemo");
  });
});

import "@/i18n/mock-server-translations";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FiveKProductPreview } from "./_components/FiveKProductPreview";
import { FiveKSystemPreview } from "./_components/FiveKSystemPreview";

describe("5K training plan experience", () => {
  const page = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
  const component = readFileSync(
    new URL("../../../../components/DistancePlanExperience.tsx", import.meta.url),
    "utf8",
  );
  const productPreview = readFileSync(
    new URL("./_components/FiveKProductPreview.tsx", import.meta.url),
    "utf8",
  );
  const systemShowcase = readFileSync(
    new URL("./_components/FiveKSystemShowcase.tsx", import.meta.url),
    "utf8",
  );

  const systemPreview = readFileSync(
    new URL("./_components/FiveKSystemPreview.tsx", import.meta.url),
    "utf8",
  );
  const previewAssets = readFileSync(
    new URL("./_components/plan-preview-assets.ts", import.meta.url),
    "utf8",
  );

  it("connects the public schedule to the real product system", () => {
    expect(page).toContain("DistancePlanExperience");
    expect(component).toContain('tHome.raw("pageModules.modules")');
    expect(component).toContain('tHome("planSpotlight.freeTitle")');
    expect(component).toContain("<FiveKProductPreview");
    expect(component).toContain("<FiveKSystemShowcase");
    expect(systemShowcase).toContain('role="tablist"');
    expect(systemShowcase).toContain('aria-orientation="vertical"');
    expect(systemShowcase).toContain("<FiveKSystemPreview");
    expect(component).toContain("<RunningPlanSchedule");
    expect(component).toContain("overviewAfter=");
    expect(productPreview).toContain('from "next/image"');
    expect(previewAssets).toContain("function previewLocale");
    expect(systemPreview).toContain(
      'previewAsset("web-calendar-dark", lang, planSlug)',
    );
    expect(systemPreview).toContain(
      'previewAsset("web-plan-dark", lang, planSlug)',
    );
    expect(systemPreview).toContain(
      'previewAsset("mobile-analysis-dark", lang)',
    );
    expect(systemPreview).toContain(
      'previewAsset("mobile-calendar-dark", lang)',
    );
    expect(systemPreview).toContain('previewAsset("web-coach-dark", lang)');
    expect(systemPreview).toContain(
      'previewAsset("mobile-coach-dark", lang)',
    );
    expect(productPreview).toContain("<ThemedImage");
    expect(productPreview).toContain("eager={!workflow}");
    expect(productPreview).toContain('fetchPriority={eager ? "high" : undefined}');
    expect(productPreview).not.toContain("unoptimized");
    expect(productPreview).not.toMatch(/\bpriority\b/);
    expect(systemPreview).toContain('loading="lazy"');
    expect(systemPreview).not.toContain("unoptimized");
    expect(systemPreview).not.toContain('loading="eager"');
    expect(previewAssets).toContain("${surface}-v2-${locale}.png");
    expect(productPreview).toContain(
      'surface={showPlan ? "web-plan" : "web-calendar"}',
    );
    expect(component).toContain('variant="workflow"');
  });

  it("keeps registration benefits and structured search data in the flow", () => {
    expect(component).toContain("newUserGiftValues");
    expect(component).toContain("formatNewUserGiftCredits");
    expect(component).toContain("howToSchema");
    expect(component).toContain('"@type": "FAQPage"');
    expect(component).toContain("breadcrumbSchema");
    expect(component).toContain('placement: "final"');
  });

  it("renders optimized single-theme hero previews and lazy below-the-fold previews", async () => {
    const heroHtml = renderToStaticMarkup(
      await FiveKProductPreview({
        lang: "en",
        planSlug: "5k-training-plan",
        distance: "5K",
      }),
    );
    expect(heroHtml.match(/<script\b/g)).toHaveLength(1);
    expect(heroHtml).toContain('data-fetch-priority="high"');
    expect(heroHtml).toContain("/_next/image?");
    expect(heroHtml).not.toContain("/theme-image-preload.js");
    expect(heroHtml).not.toContain("w=3840");
    expect(heroHtml).toContain("w=256");
    expect(heroHtml).toContain("w=384");

    const workflowHtml = renderToStaticMarkup(
      await FiveKProductPreview({
        lang: "en",
        planSlug: "5k-training-plan",
        distance: "5K",
        variant: "workflow",
      }),
    );
    expect(workflowHtml).not.toContain("<script");
    expect(
      workflowHtml.match(/data-themed-image="true" data-image-ready="false"/g),
    ).toHaveLength(2);

    const systemHtml = renderToStaticMarkup(
      createElement(FiveKSystemPreview, {
        kind: "calendar",
        lang: "en",
        label: "Calendar",
        planSlug: "5k-training-plan",
      }),
    );
    expect(systemHtml.match(/loading="lazy"/g)).toHaveLength(2);
    expect(systemHtml).not.toContain('loading="eager"');
    expect(systemHtml).toContain("/_next/image?");
  });
});

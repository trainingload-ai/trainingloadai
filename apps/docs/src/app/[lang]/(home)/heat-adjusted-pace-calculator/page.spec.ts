import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import {
  HEAT_ADJUSTED_PACE_CHART_IMAGE,
  HEAT_ADJUSTED_PACE_OG_IMAGE,
  HEAT_ADJUSTED_PACE_PATH,
  HEAT_ADJUSTED_PACE_RELATED_HREFS,
} from "@/lib/heat-adjusted-pace";
import { llmFreeToolPages } from "@/lib/llms-catalog";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  robotsForPublicPath,
  seoIndexedLanguagesForPath,
} from "@/lib/locale-url";
import { SEO_METADATA_LIMITS, seoDisplayUnits } from "@/lib/seo-metadata";

const docsRoot = path.resolve(import.meta.dirname, "../../../../..");

function verifyRouteExists(href: string): boolean {
  if (href.startsWith("/blog/")) {
    const slug = href.slice("/blog/".length);
    return existsSync(
      path.join(docsRoot, "content/blog/en", `${slug}.mdx`),
    );
  }
  if (href.startsWith("/pace-charts/")) {
    return existsSync(
      path.join(
        docsRoot,
        "src/app/[lang]/(home)/pace-charts/[distance]/page.tsx",
      ),
    );
  }
  const slug = href.replace(/^\//, "");
  return existsSync(
    path.join(docsRoot, "src/app/[lang]/(home)", slug, "page.tsx"),
  );
}

describe("/heat-adjusted-pace-calculator SEO, i18n, style, and link contracts", () => {
  it("keeps metadata title and description in en.json within SEO snippet limits and hits all target keywords", () => {
    const meta = en.heatAdjustedPaceCalculator.metadata;
    expect(seoDisplayUnits(meta.title)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.title.min,
    );
    expect(seoDisplayUnits(meta.title)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.title.max,
    );
    expect(seoDisplayUnits(meta.description)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(seoDisplayUnits(meta.description)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.description.max,
    );
    expect(en.heatAdjustedPaceCalculator.page.title).toBe(
      "Heat-Adjusted Pace Calculator (Heat, Humidity & Dew Point)",
    );
    expect(en.heatAdjustedPaceCalculator.page.faq).toHaveLength(5);

    const pageCorpus = JSON.stringify(
      en.heatAdjustedPaceCalculator.page,
    ).toLowerCase();
    for (const kw of [
      "heat adjusted pace calculator",
      "heat-adjusted pace calculator",
      "dew point pace calculator",
      "heat and humidity running pace calculator",
      "temperature adjusted running pace",
      "temp + dew point running chart",
    ]) {
      expect(pageCorpus).toContain(kw);
    }
  });

  it("registers the route as strictly English-only indexed and listed in llms-catalog", () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(HEAT_ADJUSTED_PACE_PATH);
    expect(seoIndexedLanguagesForPath(HEAT_ADJUSTED_PACE_PATH)).toEqual(["en"]);
    expect(robotsForPublicPath("en", HEAT_ADJUSTED_PACE_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("zh", HEAT_ADJUSTED_PACE_PATH)).toMatchObject({
      index: false,
      follow: true,
    });
    expect(
      llmFreeToolPages.some((tool) => tool.path === HEAT_ADJUSTED_PACE_PATH),
    ).toBe(true);
  });

  it("verifies static chart PNG, OG image, every internal link target exist, and deferred 404 routes are omitted", () => {
    expect(
      existsSync(
        path.join(docsRoot, "public", HEAT_ADJUSTED_PACE_CHART_IMAGE),
      ),
    ).toBe(true);
    expect(
      existsSync(path.join(docsRoot, "public", HEAT_ADJUSTED_PACE_OG_IMAGE)),
    ).toBe(true);

    const hrefs = HEAT_ADJUSTED_PACE_RELATED_HREFS.map((item) => item.href);
    expect(hrefs).toEqual([
      "/running-pace-calculator",
      "/vdot-calculator",
      "/heart-rate-zones-calculator",
      "/rpe-scale",
      "/pace-charts/marathon",
      "/blog/what-to-eat-before-running",
      "/tools",
    ]);

    for (const href of hrefs) {
      expect(verifyRouteExists(href), `Expected ${href} to exist`).toBe(true);
    }

    const pageSource = readFileSync(
      path.join(import.meta.dirname, "page.tsx"),
      "utf8",
    );
    const clientSource = readFileSync(
      path.join(import.meta.dirname, "client.tsx"),
      "utf8",
    );
    for (const deferred of [
      "/altitude-pace-calculator",
      "/blog/running-electrolytes",
    ]) {
      expect(pageSource).not.toContain(deferred);
      expect(clientSource).not.toContain(deferred);
    }
  });

  it("enforces i18n, single JSON-LD without next/script, and CSS specificity guardrails", () => {
    const pageSource = readFileSync(
      path.join(import.meta.dirname, "page.tsx"),
      "utf8",
    );
    const clientSource = readFileSync(
      path.join(import.meta.dirname, "client.tsx"),
      "utf8",
    );
    const cssSource = readFileSync(
      path.join(import.meta.dirname, "heat-adjusted-pace-calculator.module.css"),
      "utf8",
    );

    expect(pageSource).toContain('if (lang !== "en") notFound()');
    expect(pageSource).toContain("getTranslations");
    expect(pageSource).toContain("normalizeSchemaFaqItems");
    expect(pageSource).toContain("<JsonLd");
    expect(pageSource).not.toContain('from "next/script"');
    expect(clientSource).toContain(
      'useTranslations("heatAdjustedPaceCalculator.client")',
    );
    expect(clientSource).toContain("useLayoutEffect");
    expect(clientSource).toContain("window.history.replaceState(window.history.state");

    // Table zebra and hover rules exclude highlighted/warning rows
    expect(cssSource).toContain(
      ":nth-child(even):not(.highlightRow):not(.warningRow)",
    );
    expect(cssSource).toContain(":not(.highlightRow):not(.warningRow):hover");
  });
});

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import {
  CYCLING_CALORIE_CHART_IMAGE,
  CYCLING_CALORIE_OG_IMAGE,
  CYCLING_CALORIE_PATH,
  buildCyclingCalorieChartRows,
} from "@/lib/cycling-calories";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  alternatesLanguagesForPath,
  robotsForPublicPath,
  seoIndexedLanguagesForPath,
} from "@/lib/locale-url";
import { SEO_METADATA_LIMITS, seoDisplayUnits } from "@/lib/seo-metadata";

const here = path.dirname(fileURLToPath(import.meta.url));
const docsRoot = path.resolve(here, "../../../../..");
const homeRoot = path.resolve(here, "..");

describe("/cycling-calorie-calculator page, SEO, and message contract", () => {
  const copy = en.cyclingCalorieCalculator;

  it("keeps SEO title and meta description within snippet length guidance", () => {
    const titleUnits = seoDisplayUnits(copy.metadata.title);
    const descUnits = seoDisplayUnits(copy.metadata.description);

    expect(titleUnits).toBeGreaterThanOrEqual(SEO_METADATA_LIMITS.title.min);
    expect(titleUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.title.max);
    expect(descUnits).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(descUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.description.max);
  });

  it("provides copy for all 8 SSR chart rows and all 6 FAQs in en.json", () => {
    const rows = buildCyclingCalorieChartRows();
    for (const row of rows) {
      const rowCopy =
        copy.page.chart.rows[row.id as keyof typeof copy.page.chart.rows];
      expect(rowCopy.label.trim().length).toBeGreaterThan(0);
      expect(rowCopy.detail.trim().length).toBeGreaterThan(0);
    }

    expect(copy.page.faq.items).toHaveLength(6);
    for (const item of copy.page.faq.items) {
      expect(item.question.trim().length).toBeGreaterThan(10);
      expect(item.answer.trim().length).toBeGreaterThan(30);
    }
  });

  it("only links to verified existing routes and defers missing calorie sibling routes", () => {
    const internalHrefs = new Set<string>();
    for (const item of copy.page.related.items) {
      internalHrefs.add(item.href);
    }
    for (const faq of copy.page.faq.items) {
      if ("linkHref" in faq && faq.linkHref) {
        internalHrefs.add(faq.linkHref);
      }
    }

    const pageSource = readFileSync(path.join(here, "page.tsx"), "utf8");
    const clientSource = readFileSync(path.join(here, "client.tsx"), "utf8");
    for (const match of `${pageSource}\n${clientSource}`.matchAll(
      /href="(\/[a-z0-9-]+)"/g,
    )) {
      internalHrefs.add(match[1]);
    }

    // Live sibling calorie calculators are now wired; only unshipped running-calorie-calculator stays deferred
    expect(internalHrefs.has("/treadmill-calorie-calculator")).toBe(true);
    expect(internalHrefs.has("/walking-calorie-calculator")).toBe(true);

    const deferredMissingRoutes = ["/running-calorie-calculator"];
    for (const deferred of deferredMissingRoutes) {
      expect(internalHrefs.has(deferred)).toBe(false);
    }

    for (const href of internalHrefs) {
      if (href === "/") continue;
      const routeFile = path.join(homeRoot, href.slice(1), "page.tsx");
      expect(
        existsSync(routeFile),
        `Expected internal link target ${href} to exist at ${routeFile}`,
      ).toBe(true);
    }
  });

  it("registers /cycling-calorie-calculator as strictly English-only indexed", () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(CYCLING_CALORIE_PATH);
    expect(seoIndexedLanguagesForPath(CYCLING_CALORIE_PATH)).toEqual(["en"]);
    expect(Object.keys(alternatesLanguagesForPath(CYCLING_CALORIE_PATH))).toEqual(
      ["en", "x-default"],
    );
    expect(robotsForPublicPath("en", CYCLING_CALORIE_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("zh", CYCLING_CALORIE_PATH)).toMatchObject({
      index: false,
      follow: true,
    });
  });

  it("enforces English-only notFound, uses en.json via getTranslations, and includes static PNG & OG assets", () => {
    const pageSource = readFileSync(path.join(here, "page.tsx"), "utf8");
    expect(pageSource).toContain('if (lang !== "en") notFound()');
    expect(pageSource).toContain("getTranslations");
    expect(pageSource).toContain("<JsonLd");
    expect(pageSource).toContain("webApplicationSchema");
    expect(pageSource).toContain("faqPageSchema");
    expect(pageSource).toContain("normalizeSchemaFaqItems");
    expect(pageSource).toContain("breadcrumbSchema");
    expect(pageSource).toContain("howToSchema");
    expect(pageSource).toContain('loading="lazy"');
    expect(pageSource).not.toContain('fetchpriority="low"');

    // Verify single H1 tag in page.tsx and no stray <h2> after CalculatorPromo
    expect(pageSource.match(/<h1\b/g)?.length ?? 0).toBe(1);
    const promoIdx = pageSource.indexOf("<CalculatorPromo");
    expect(promoIdx).toBeGreaterThan(-1);
    expect(pageSource.slice(promoIdx)).not.toContain("<h2");

    // Verify generated static assets exist
    expect(
      existsSync(
        path.join(docsRoot, "public", CYCLING_CALORIE_CHART_IMAGE.slice(1)),
      ),
    ).toBe(true);
    expect(
      existsSync(
        path.join(docsRoot, "public", CYCLING_CALORIE_OG_IMAGE.slice(1)),
      ),
    ).toBe(true);
  });
});

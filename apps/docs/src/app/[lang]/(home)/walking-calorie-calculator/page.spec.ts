import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { SEO_METADATA_LIMITS, seoDisplayUnits } from "@/lib/seo-metadata";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  WALKING_CALORIE_CHART_IMAGE,
  WALKING_CALORIE_OG_IMAGE,
  WALKING_CALORIE_PATH,
} from "@/lib/walking-calories";

const docsRoot = fileURLToPath(new URL("../../../../..", import.meta.url));
const routeDir = fileURLToPath(new URL(".", import.meta.url));

describe("/walking-calorie-calculator SEO, i18n, and asset contract", () => {
  it("stores TDK within SEO_METADATA_LIMITS in en.json", () => {
    const { title, description } = en.walkingCalorieCalculator.metadata;
    expect(seoDisplayUnits(title)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.title.min,
    );
    expect(seoDisplayUnits(title)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.title.max,
    );
    expect(seoDisplayUnits(description)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(seoDisplayUnits(description)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.description.max,
    );
    expect(en.walkingCalorieCalculator.page.h1).toBe(
      "Walking Calorie Calculator (Time, Distance & Steps)",
    );
    expect(en.walkingCalorieCalculator.page.faqSection.items).toHaveLength(5);
  });

  it("enforces English-only indexing and hreflang policy", () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(WALKING_CALORIE_PATH);
    expect(
      absoluteAlternatesForPath(
        "https://www.trainingload.ai",
        WALKING_CALORIE_PATH,
      ),
    ).toEqual({
      en: "https://www.trainingload.ai/walking-calorie-calculator",
      "x-default": "https://www.trainingload.ai/walking-calorie-calculator",
    });
    expect(robotsForPublicPath("en", WALKING_CALORIE_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("zh", WALKING_CALORIE_PATH)).toMatchObject({
      index: false,
      follow: true,
    });
  });

  it("loads all page copy from next-intl and emits one JSON-LD @graph without non-EN fallbacks", () => {
    const pageSource = readFileSync(path.join(routeDir, "page.tsx"), "utf8");
    expect(pageSource).toContain('if (lang !== "en") notFound()');
    expect(pageSource).toContain("getTranslations");
    expect(pageSource).toContain("<JsonLd");
    expect(pageSource).toContain("webPageSchema");
    expect(pageSource).toContain("webApplicationSchema");
    expect(pageSource).toContain("breadcrumbSchema");
    expect(pageSource).toContain("faqPageSchema");
  });

  it("links only to existing routes or blog posts on disk", () => {
    const homeDir = path.join(docsRoot, "src/app/[lang]/(home)");
    const blogDir = path.join(docsRoot, "content/blog/en");

    const relatedHrefs = en.walkingCalorieCalculator.page.relatedSection.links.map(
      (item) => item.href,
    );
    expect(relatedHrefs).toContain("/treadmill-calorie-calculator");
    expect(relatedHrefs).toContain("/cycling-calorie-calculator");
    expect(relatedHrefs).toContain("/running-calorie-calculator");

    for (const link of en.walkingCalorieCalculator.page.relatedSection.links) {
      if (link.href.startsWith("/blog/")) {
        const slug = link.href.slice("/blog/".length);
        expect(
          existsSync(path.join(blogDir, `${slug}.mdx`)),
          `Missing blog post for ${link.href}`,
        ).toBe(true);
      } else {
        const routeSlug = link.href.replace(/^\/+/, "");
        expect(
          existsSync(path.join(homeDir, routeSlug, "page.tsx")),
          `Missing page route for ${link.href}`,
        ).toBe(true);
      }
    }
  });

  it("ships both the static 1200x900 chart PNG and OG image in public/", () => {
    const chartFile = path.join(
      docsRoot,
      "public",
      WALKING_CALORIE_CHART_IMAGE.replace(/^\/+/, ""),
    );
    const ogFile = path.join(
      docsRoot,
      "public",
      WALKING_CALORIE_OG_IMAGE.replace(/^\/+/, ""),
    );
    expect(existsSync(chartFile)).toBe(true);
    expect(existsSync(ogFile)).toBe(true);
  });
});

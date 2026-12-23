import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import ja from "@trainingloadai/messages/docs/ja.json";
import { SEO_METADATA_LIMITS, seoDisplayUnits } from "@/lib/seo-metadata";
import {
  BILINGUAL_EN_JA_PATHS,
  absoluteAlternatesForPath,
  isLocaleAllowedForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  WALKING_CALORIE_CHART_IMAGE,
  WALKING_CALORIE_OG_IMAGE,
  WALKING_CALORIE_PATH,
  createDefaultWalkingQueryState,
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

  it("enforces EN+JA bilingual indexing, hreflang policy, and Japanese metric defaults", () => {
    expect(BILINGUAL_EN_JA_PATHS).toContain(WALKING_CALORIE_PATH);
    expect(isLocaleAllowedForPath("en", WALKING_CALORIE_PATH)).toBe(true);
    expect(isLocaleAllowedForPath("ja", WALKING_CALORIE_PATH)).toBe(true);
    expect(
      absoluteAlternatesForPath(
        "https://www.trainingload.ai",
        WALKING_CALORIE_PATH,
      ),
    ).toEqual({
      en: "https://www.trainingload.ai/walking-calorie-calculator",
      ja: "https://www.trainingload.ai/ja/walking-calorie-calculator",
      "x-default": "https://www.trainingload.ai/walking-calorie-calculator",
    });
    expect(robotsForPublicPath("en", WALKING_CALORIE_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("ja", WALKING_CALORIE_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("zh", WALKING_CALORIE_PATH)).toMatchObject({
      index: false,
      follow: true,
    });

    expect(ja.walkingCalorieCalculator.metadata.title).toBe(
      "ウォーキング 消費カロリー計算【無料】時間・距離・歩数・体重から自動計算",
    );
    expect(ja.walkingCalorieCalculator.metadata.description).toBe(
      "ウォーキングの消費カロリーを体重(kg)・時間・距離(km)・歩行速度・傾斜（METs法）から無料計算。30分・1時間・10000歩の消費カロリー早見表と脂肪燃焼の目安も掲載。",
    );
    expect(ja.walkingCalorieCalculator.page.h1).toBe(
      "ウォーキング消費カロリー計算ツール",
    );
    expect(ja.walkingCalorieCalculator.page.chartSection.colWeight).toBe(
      "{kg} kg",
    );
    expect(ja.walkingCalorieCalculator.page.faqSection.items).toHaveLength(5);

    const metricDefaults = createDefaultWalkingQueryState("metric");
    expect(metricDefaults.weightUnit).toBe("kg");
    expect(metricDefaults.distanceUnit).toBe("km");
    expect(metricDefaults.speedUnit).toBe("kph");
    const imperialDefaults = createDefaultWalkingQueryState("imperial");
    expect(imperialDefaults.weightUnit).toBe("lbs");
    expect(imperialDefaults.distanceUnit).toBe("mi");
    expect(imperialDefaults.speedUnit).toBe("mph");
  });

  it("loads all page copy from next-intl and emits one JSON-LD @graph with EN+JA whitelist guard", () => {
    const pageSource = readFileSync(path.join(routeDir, "page.tsx"), "utf8");
    expect(pageSource).toContain(
      "if (!isLocaleAllowedForPath(lang, WALKING_CALORIE_PATH)) notFound();",
    );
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

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  absoluteAlternatesForPath,
  robotsForPublicPath,
} from "@/lib/locale-url";
import {
  MARATHON_TARGET_CONFIGS,
  MARATHON_TARGET_SLUGS,
} from "@/lib/marathon-target-paces";
import { buildRaceChartRows } from "@/lib/pace-charts";
import {
  SEO_METADATA_LIMITS,
  optimizeSeoText,
  seoDisplayUnits,
} from "@/lib/seo-metadata";

describe("Marathon target pace route (/pace-charts/marathon/4-00)", () => {
  const pageSource = readFileSync(
    new URL("./page.tsx", import.meta.url),
    "utf8",
  );
  const parentClientSource = readFileSync(
    new URL("../client.tsx", import.meta.url),
    "utf8",
  );

  it("registers 4-00 in static target slugs and English-only indexed paths", () => {
    expect(MARATHON_TARGET_SLUGS).toEqual(["3-00", "3-30", "4-00"]);
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain("/pace-charts/marathon/4-00");
  });

  it("produces canonical English-only metadata within SEO length limits for 4-00", () => {
    const cfg = MARATHON_TARGET_CONFIGS["4-00"];
    const routePath = `/pace-charts/marathon/${cfg.slug}`;
    const siteUrl = "https://www.trainingload.ai";
    const seo = optimizeSeoText({
      locale: "en",
      context: "calculator",
      title: cfg.metadata.title,
      description: cfg.metadata.description,
    });

    expect(seo.title).toBe(
      "4-Hour Marathon Pace Chart — 9:09/mi & 5:41/km Splits & Band",
    );
    expect(seoDisplayUnits(seo.title)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.title.min,
    );
    expect(seoDisplayUnits(seo.title)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.title.max,
    );
    expect(seoDisplayUnits(seo.description)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(seoDisplayUnits(seo.description)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.description.max,
    );

    expect(robotsForPublicPath("en", routePath)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("zh", routePath)).toMatchObject({
      index: false,
      follow: true,
    });
    expect(absoluteAlternatesForPath(siteUrl, routePath)).toEqual({
      en: "https://www.trainingload.ai/pace-charts/marathon/4-00",
      "x-default": "https://www.trainingload.ai/pace-charts/marathon/4-00",
    });
  });

  it("emits FAQPage + BreadcrumbList schema and links from the parent /pace-charts/marathon 4:00:00 row", () => {
    expect(pageSource).toContain("faqPageSchema");
    expect(pageSource).toContain("breadcrumbSchema");
    expect(pageSource).toContain("webApplicationSchema");
    expect(pageSource).toContain('lang !== "en"');

    const marathonRows = buildRaceChartRows("marathon");
    const fourHourRow = marathonRows.find((r) => r.timeSec === 240 * 60);
    expect(fourHourRow?.finishTime).toBe("4:00:00");
    expect(parentClientSource).toContain("row.timeSec === 240 * 60");
    expect(parentClientSource).toContain('"/pace-charts/marathon/4-00"');
  });
});

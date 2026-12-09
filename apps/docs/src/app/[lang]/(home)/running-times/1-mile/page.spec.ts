import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import { ENGLISH_ONLY_INDEXED_PATHS } from "@/lib/locale-url";
import { SEO_METADATA_LIMITS, optimizeSeoText, seoDisplayUnits } from "@/lib/seo-metadata";

describe("/running-times/1-mile page & SEO contract", () => {
  const pageSource = readFileSync(
    new URL("./page.tsx", import.meta.url),
    "utf8",
  );
  const componentSource = readFileSync(
    resolve(process.cwd(), "src/components/calculators/RunningStandards.tsx"),
    "utf8",
  );
  const engineSource = readFileSync(
    resolve(process.cwd(), "src/lib/running-standards.ts"),
    "utf8",
  );
  const copy = en.runningStandards.distances["1-mile"];

  it("locks TDK, H1, and chart alt in packages/messages/docs/en.json within seo-metadata limits", () => {
    expect(copy.metadata.title).toBe(
      "Average Mile Time by Age & Gender (Good 1-Mile Standards)",
    );
    expect(copy.metadata.description).toBe(
      "What is an average or good mile time? Check 1-mile running standards by age, gender & fitness level (Beginner to Elite), plus instant percentile & VDOT score.",
    );
    expect(copy.hero.h1).toBe(
      "Average Mile Time: 1-Mile Standards by Age & Gender",
    );
    expect(copy.standardsSection.chartAlt).toBe(
      "Average 1-mile running time chart by age and gender from beginner to elite",
    );

    const titleUnits = seoDisplayUnits(copy.metadata.title);
    const descUnits = seoDisplayUnits(copy.metadata.description);
    expect(titleUnits).toBeGreaterThanOrEqual(SEO_METADATA_LIMITS.title.min);
    expect(titleUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.title.max);
    expect(descUnits).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(descUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.description.max);

    const optimized = optimizeSeoText({
      locale: "en",
      context: "calculator",
      title: copy.metadata.title,
      description: copy.metadata.description,
    });
    expect(optimized.title).toBe(copy.metadata.title);
    expect(optimized.description).toBe(copy.metadata.description);
  });

  it("enforces English-only indexing, single H1, full @graph JSON-LD, and zero broken deferred links", () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain("/running-times/1-mile");
    expect(pageSource).toContain('if (lang !== "en") notFound();');
    expect(pageSource.match(/<h1\b/g)).toHaveLength(1);
    expect(pageSource).toContain("schemaGraph");
    expect(pageSource).toContain("webPageSchema");
    expect(pageSource).toContain("webApplicationSchema");
    expect(pageSource).toContain("faqPageSchema");
    expect(pageSource).toContain("breadcrumbSchema");
    expect(pageSource).toContain("<JsonLd");
    expect(pageSource).toContain("<RunningStandards");
    expect(copy.faq.items).toHaveLength(5);

    // Ensure deferred non-existent sibling routes are never linked
    for (const deferred of [
      "/running-times/half-marathon",
      "/running-times/marathon",
    ]) {
      expect(pageSource).not.toContain(deferred);
      expect(componentSource).not.toContain(deferred);
      expect(JSON.stringify(copy.related)).not.toContain(deferred);
    }

    // Reciprocal link to shipped /running-times/5k sibling page
    expect(copy.related.items.some((item) => item.href === "/running-times/5k")).toBe(
      true,
    );

    // Ensure all related link targets exist on disk in apps/docs
    for (const item of copy.related.items) {
      if (item.href.startsWith("/blog/")) {
        const slug = item.href.replace("/blog/", "");
        expect(
          existsSync(resolve(process.cwd(), `content/blog/en/${slug}.mdx`)),
        ).toBe(true);
      } else {
        expect(
          existsSync(
            resolve(
              process.cwd(),
              `src/app/[lang]/(home)${item.href}/page.tsx`,
            ),
          ),
        ).toBe(true);
      }
    }

    // Ensure display copy lives in en.json rather than hardcoded in TS/TSX
    expect(engineSource).not.toContain("Average Mile Time");
    expect(pageSource).not.toContain("Average Mile Time");
    expect(componentSource).not.toContain("Average Mile Time");
    expect(componentSource).not.toContain("Frequently Asked Questions");
    expect(componentSource).not.toContain('"running_standards_1_mile"');
    expect(JSON.stringify(en.runningStandards.common)).not.toContain("1-mile");
  });

  it("ships both the 1200x900 chart PNG and OG image on disk", () => {
    expect(
      existsSync(
        resolve(
          process.cwd(),
          "public/images/charts/average-mile-time-by-age-chart.png",
        ),
      ),
    ).toBe(true);
    expect(
      existsSync(resolve(process.cwd(), "public/og/running-times-1-mile.png")),
    ).toBe(true);
  });
});

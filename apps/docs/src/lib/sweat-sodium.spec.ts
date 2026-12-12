import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  calculateQuickSweatSodium,
  calculateWeighInSweatSodium,
  convertWeighInUnitValues,
  DEFAULT_QUICK_ESTIMATOR_INPUT,
  DEFAULT_WEIGH_IN_INPUT,
  MAX_SAFE_FLUID_MAX_ML_PER_H,
  MAX_TARGET_SODIUM_MAX_MG_PER_H,
  QUICK_SWEAT_RATE_L_PER_H,
  RUNNING_ELECTROLYTES_CHART_IMAGE,
  RUNNING_ELECTROLYTES_OG_IMAGE,
  RUNNING_ELECTROLYTES_PATH,
  SWEAT_SODIUM_CONCENTRATION_MG_PER_L,
  type SweatRateLevel,
  type SweatSaltinessLevel,
  type TemperatureBand,
} from "@/lib/sweat-sodium";
import { HEAT_ADJUSTED_PACE_RELATED_HREFS } from "@/lib/heat-adjusted-pace";
import { llmFreeToolPages } from "@/lib/llms-catalog";
import {
  ENGLISH_ONLY_INDEXED_PATHS,
  isEnglishOnlyIndexedPath,
  robotsForPublicPath,
  seoIndexedLanguagesForPath,
} from "@/lib/locale-url";
import {
  optimizeSeoText,
  SEO_METADATA_LIMITS,
  seoDisplayUnits,
} from "@/lib/seo-metadata";

const docsRoot = path.resolve(import.meta.dirname, "../..");

function verifyRouteExists(href: string): boolean {
  if (href.startsWith("/blog/")) {
    const slug = href.slice("/blog/".length);
    return existsSync(path.join(docsRoot, "content/blog/en", `${slug}.mdx`));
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

describe("sweat-sodium math module", () => {
  it("computes the exact default Mode A outputs for 90 min / Warm / Average / Average", () => {
    const result = calculateQuickSweatSodium(DEFAULT_QUICK_ESTIMATOR_INPUT);

    expect(result.status).toBe("ok");
    expect(result.durationMin).toBe(90);
    expect(result.sweatRateLPerH).toBe(1.1);
    expect(result.sweatSodiumConcMgPerL).toBe(950);
    expect(result.hourlySodiumLossMg).toBe(1045);
    expect(result.targetSodiumMinMgPerH).toBe(500);
    expect(result.targetSodiumMaxMgPerH).toBe(750);
    expect(result.targetFluidMinMlPerH).toBe(550);
    expect(result.targetFluidMaxMlPerH).toBe(750);
    expect(result.totalSodiumLossMg).toBe(1568);
    expect(result.totalSodiumMinMg).toBe(750);
    expect(result.totalSodiumMaxMg).toBe(1125);
    expect(result.totalFluidMinMl).toBe(825);
    expect(result.totalFluidMaxMl).toBe(1125);
    expect(result.hydrationPriority).toBe("electrolytes_plus_carbs");
    expect(result.carbTargetGPerH).toEqual({ min: 30, max: 60 });
  });

  it("scales monotonically across the 4x3 temperature and sweat-rate matrix and respects safety caps", () => {
    const temps: readonly TemperatureBand[] = ["cool", "mild", "warm", "hot"];
    const rates: readonly SweatRateLevel[] = ["light", "average", "heavy"];
    const salts: readonly SweatSaltinessLevel[] = ["low", "average", "salty"];

    for (const rate of rates) {
      let prevSweat = 0;
      for (const temp of temps) {
        const sweat = QUICK_SWEAT_RATE_L_PER_H[temp][rate];
        expect(sweat).toBeGreaterThan(prevSweat);
        prevSweat = sweat;
      }
    }

    for (const temp of temps) {
      let prevSweat = 0;
      for (const rate of rates) {
        const sweat = QUICK_SWEAT_RATE_L_PER_H[temp][rate];
        expect(sweat).toBeGreaterThan(prevSweat);
        prevSweat = sweat;

        for (const salt of salts) {
          const result = calculateQuickSweatSodium({
            durationMin: 180,
            temperatureBand: temp,
            sweatRateLevel: rate,
            saltinessLevel: salt,
          });
          expect(result.status).toBe("ok");
          expect(result.hourlySodiumLossMg).toBe(
            Math.round(sweat * SWEAT_SODIUM_CONCENTRATION_MG_PER_L[salt]),
          );
          expect(result.targetSodiumMinMgPerH).toBeLessThanOrEqual(
            result.targetSodiumMaxMgPerH,
          );
          expect(result.targetSodiumMaxMgPerH).toBeLessThanOrEqual(
            MAX_TARGET_SODIUM_MAX_MG_PER_H,
          );
          expect(result.targetFluidMinMlPerH).toBeLessThanOrEqual(
            result.targetFluidMaxMlPerH,
          );
          expect(result.targetFluidMaxMlPerH).toBeLessThanOrEqual(
            MAX_SAFE_FLUID_MAX_ML_PER_H,
          );
          // Never recommend drinking more than 80% of hourly sweat loss
          expect(result.targetFluidMaxMlPerH).toBeLessThanOrEqual(
            Math.round(sweat * 1000 * 0.8),
          );
        }
      }
    }
  });

  it("assigns duration-appropriate hydration priorities and carb targets", () => {
    const shortCool = calculateQuickSweatSodium({
      durationMin: 40,
      temperatureBand: "cool",
      sweatRateLevel: "light",
      saltinessLevel: "low",
    });
    expect(shortCool.hydrationPriority).toBe("water_only");
    expect(shortCool.carbTargetGPerH).toBeNull();

    const shortHot = calculateQuickSweatSodium({
      durationMin: 45,
      temperatureBand: "hot",
      sweatRateLevel: "average",
      saltinessLevel: "average",
    });
    expect(shortHot.hydrationPriority).toBe("electrolytes_recommended");
    expect(shortHot.carbTargetGPerH).toBeNull();

    const marathon = calculateQuickSweatSodium({
      durationMin: 210,
      temperatureBand: "warm",
      sweatRateLevel: "heavy",
      saltinessLevel: "salty",
    });
    expect(marathon.hydrationPriority).toBe("marathon_fueling");
    expect(marathon.carbTargetGPerH).toEqual({ min: 60, max: 90 });
  });

  it("computes Mode B exact weigh-in sweat rate and sodium loss in metric and imperial units", () => {
    const metric = calculateWeighInSweatSodium(DEFAULT_WEIGH_IN_INPUT);
    // (70.0 - 68.9 + 0.5 - 0) / 1.5 = 1.6 / 1.5 = 1.0667 L/h
    expect(metric.status).toBe("ok");
    expect(metric.sweatRateLPerH).toBeCloseTo(1.07, 2);
    expect(metric.hourlySodiumLossMg).toBe(1013);
    expect(metric.targetSodiumMinMgPerH).toBe(500);
    expect(metric.targetSodiumMaxMgPerH).toBe(700);
    expect(metric.targetFluidMinMlPerH).toBe(550);
    expect(metric.targetFluidMaxMlPerH).toBe(750);

    const imperial = calculateWeighInSweatSodium({
      unitSystem: "imperial",
      preWeight: 154.3,
      postWeight: 151.9,
      fluidConsumed: 16.9,
      urineLoss: 0,
      durationMin: 90,
      saltinessLevel: "average",
    });
    expect(imperial.status).toBe("ok");
    expect(imperial.sweatRateLPerH).toBeCloseTo(metric.sweatRateLPerH, 1);
  });

  it("flags negative or zero net fluid loss in Mode B to warn against hyponatremia", () => {
    const negative = calculateWeighInSweatSodium({
      unitSystem: "metric",
      preWeight: 70.0,
      postWeight: 70.6,
      fluidConsumed: 400,
      urineLoss: 0,
      durationMin: 60,
      saltinessLevel: "average",
    });
    expect(negative.status).toBe("non_positive_sweat_rate");
    expect(negative.sweatRateLPerH).toBeLessThan(0);
    expect(negative.hourlySodiumLossMg).toBe(0);
    expect(negative.targetSodiumMaxMgPerH).toBe(0);

    const zero = calculateWeighInSweatSodium({
      unitSystem: "metric",
      preWeight: 70.0,
      postWeight: 70.5,
      fluidConsumed: 500,
      urineLoss: 0,
      durationMin: 60,
      saltinessLevel: "average",
    });
    expect(zero.status).toBe("non_positive_sweat_rate");
    expect(zero.sweatRateLPerH).toBe(0);
  });

  it("flags unusually extreme sweat rates above 3.5 L/h and accounts for urine loss", () => {
    const withUrine = calculateWeighInSweatSodium({
      unitSystem: "metric",
      preWeight: 72.0,
      postWeight: 70.5,
      fluidConsumed: 500,
      urineLoss: 300,
      durationMin: 60,
      saltinessLevel: "salty",
    });
    // 72.0 - 70.5 + 0.5 - 0.3 = 1.7 L/h
    expect(withUrine.sweatRateLPerH).toBe(1.7);
    expect(withUrine.hourlySodiumLossMg).toBe(2550);
    expect(withUrine.isExtremeSweatRate).toBe(false);

    const extreme = calculateWeighInSweatSodium({
      unitSystem: "metric",
      preWeight: 80.0,
      postWeight: 76.0,
      fluidConsumed: 1000,
      urineLoss: 0,
      durationMin: 60,
      saltinessLevel: "salty",
    });
    expect(extreme.sweatRateLPerH).toBe(5);
    expect(extreme.isExtremeSweatRate).toBe(true);
  });

  it("converts Mode B inputs cleanly between metric and imperial with clamping", () => {
    const toImperial = convertWeighInUnitValues(
      { preWeight: 70, postWeight: 68.9, fluidConsumed: 500, urineLoss: 0 },
      "metric",
      "imperial",
    );
    expect(toImperial.preWeight).toBeCloseTo(154.3, 1);
    expect(toImperial.postWeight).toBeCloseTo(151.9, 1);
    expect(toImperial.fluidConsumed).toBeCloseTo(16.9, 1);
    expect(toImperial.urineLoss).toBe(0);

    const clamped = convertWeighInUnitValues(
      { preWeight: 999, postWeight: 5, fluidConsumed: 99999, urineLoss: -50 },
      "metric",
      "imperial",
    );
    expect(clamped.preWeight).toBe(440);
    expect(clamped.postWeight).toBe(66);
    expect(clamped.fluidConsumed).toBe(338);
    expect(clamped.urineLoss).toBe(0);
  });
});

describe("/blog/running-electrolytes SEO, i18n, asset, and link contracts", () => {
  it("keeps frontmatter seoTitle and description within SEO_METADATA_LIMITS with zero truncation", () => {
    const mdxPath = path.join(
      docsRoot,
      "content/blog/en/running-electrolytes.mdx",
    );
    const mdxSource = readFileSync(mdxPath, "utf8");
    const titleMatch = mdxSource.match(/^title:\s*"(.+)"$/m);
    const seoTitleMatch = mdxSource.match(/^seoTitle:\s*"(.+)"$/m);
    const descMatch = mdxSource.match(/^description:\s*"(.+)"$/m);

    expect(titleMatch?.[1]).toBe(
      "Running Electrolytes: How Much Sodium You Need & When to Take Them",
    );
    expect(seoTitleMatch?.[1]).toBe(
      "Running Electrolytes Guide: How Much Sodium & When to Take",
    );
    const seoTitle = seoTitleMatch![1];
    const description = descMatch![1];

    expect(seoDisplayUnits(seoTitle)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.title.min,
    );
    expect(seoDisplayUnits(seoTitle)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.title.max,
    );
    expect(seoDisplayUnits(description)).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(seoDisplayUnits(description)).toBeLessThanOrEqual(
      SEO_METADATA_LIMITS.description.max,
    );

    const optimized = optimizeSeoText({
      title: seoTitle,
      description,
      locale: "en",
      context: "docs",
      optimizeShortTitle: true,
      optimizeShortDescription: true,
    });
    expect(optimized.title).toBe(seoTitle);
    expect(optimized.description).toBe(description);
  });

  it("registers /blog/running-electrolytes as strictly English-only and present in llms-catalog", () => {
    expect(ENGLISH_ONLY_INDEXED_PATHS).toContain(RUNNING_ELECTROLYTES_PATH);
    expect(isEnglishOnlyIndexedPath(RUNNING_ELECTROLYTES_PATH)).toBe(true);
    expect(seoIndexedLanguagesForPath(RUNNING_ELECTROLYTES_PATH)).toEqual([
      "en",
    ]);
    expect(robotsForPublicPath("en", RUNNING_ELECTROLYTES_PATH)).toMatchObject({
      index: true,
      follow: true,
    });
    expect(robotsForPublicPath("zh", RUNNING_ELECTROLYTES_PATH)).toMatchObject({
      index: false,
      follow: true,
    });
    expect(
      llmFreeToolPages.some((tool) => tool.path === RUNNING_ELECTROLYTES_PATH),
    ).toBe(true);
  });

  it("verifies static chart PNG, OG image, verified outbound links, bidirectional links, and CSS specificity guardrails", () => {
    expect(
      existsSync(path.join(docsRoot, "public", RUNNING_ELECTROLYTES_CHART_IMAGE)),
    ).toBe(true);
    expect(
      existsSync(path.join(docsRoot, "public", RUNNING_ELECTROLYTES_OG_IMAGE)),
    ).toBe(true);

    const mdxSource = readFileSync(
      path.join(docsRoot, "content/blog/en/running-electrolytes.mdx"),
      "utf8",
    );
    const requiredOutbound = [
      "/heat-adjusted-pace-calculator",
      "/blog/what-to-eat-before-running",
      "/running-calorie-calculator",
      "/marathon-training-plan",
      "/pace-charts/marathon",
      "/ironman-training-plan",
    ];
    for (const href of requiredOutbound) {
      expect(mdxSource).toContain(`](${href})`);
      expect(verifyRouteExists(href), `Expected ${href} to exist`).toBe(true);
    }

    // Bidirectional links
    const whatToEatSource = readFileSync(
      path.join(docsRoot, "content/blog/en/what-to-eat-before-running.mdx"),
      "utf8",
    );
    expect(whatToEatSource).toContain("/blog/running-electrolytes");
    expect(
      HEAT_ADJUSTED_PACE_RELATED_HREFS.some(
        (item) => item.href === RUNNING_ELECTROLYTES_PATH,
      ),
    ).toBe(true);

    // Table zebra and hover rules exclude highlighted/warning rows
    const cssSource = readFileSync(
      path.join(
        docsRoot,
        "src/components/calculators/SweatSodiumCalculator.module.css",
      ),
      "utf8",
    );
    expect(cssSource).toContain(
      ":nth-child(even):not(.highlightRow):not(.warningRow)",
    );
    expect(cssSource).toContain(":not(.highlightRow):not(.warningRow):hover");
  });
});

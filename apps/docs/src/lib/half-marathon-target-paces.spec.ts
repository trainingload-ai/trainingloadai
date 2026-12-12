import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import en from "@trainingloadai/messages/docs/en.json";
import {
  HALF_MARATHON_KM,
  HALF_MARATHON_TARGET_CONFIGS,
  buildHalfMarathonTargetSplits,
  getHalfMarathonElapsedAtKm,
  getHalfMarathonTargetMetrics,
} from "./half-marathon-target-paces";
import { getTargetPageHrefForParentRow } from "./race-target-paces";
import { SEO_METADATA_LIMITS, seoDisplayUnits } from "./seo-metadata";

describe("half-marathon-target-paces", () => {
  it("computes exact 2:00:00 (7200s) half marathon paces and checkpoints", () => {
    const cfg = HALF_MARATHON_TARGET_CONFIGS["2-00"];
    const metrics = getHalfMarathonTargetMetrics(cfg.targetSeconds);

    expect(metrics.finishClock).toBe("2:00:00");
    expect(metrics.exactPacePerKm).toBe("5:41.3");
    expect(metrics.exactPacePerMile).toBe("9:09.2");
    expect(metrics.roundedPacePerKm).toBe("5:41");
    expect(metrics.roundedPacePerMile).toBe("9:09");
    expect(metrics.speedKph).toBe("10.55");
    expect(metrics.speedMph).toBe("6.55");

    expect(metrics.checkpoints).toEqual([
      { id: "5k", km: 5, elapsed: "28:26" },
      { id: "10k", km: 10, elapsed: "56:53" },
      { id: "15k", km: 15, elapsed: "1:25:19" },
      { id: "20k", km: 20, elapsed: "1:53:45" },
      { id: "finish21k", km: HALF_MARATHON_KM, elapsed: "2:00:00" },
    ]);
  });

  it("computes safe GPS buffer (5:40/km -> 1:59:33, 27s cushion) and Sub-2 (1:59:59) paces", () => {
    const cfg = HALF_MARATHON_TARGET_CONFIGS["2-00"];
    const bufferMetrics = getHalfMarathonTargetMetrics(cfg.bufferSeconds);
    const sub2Metrics = getHalfMarathonTargetMetrics(cfg.negativeTotalSec);

    expect(bufferMetrics.finishClock).toBe("1:59:33");
    expect(bufferMetrics.exactPacePerKm).toBe("5:40.0");
    expect(cfg.targetSeconds - cfg.bufferSeconds).toBe(27);

    expect(sub2Metrics.finishClock).toBe("1:59:59");
    expect(sub2Metrics.exactPacePerKm).toBe("5:41.2");
    expect(sub2Metrics.exactPacePerMile).toBe("9:09.1");
  });

  it("generates complete mile (14 rows) and km (22 rows) splits ending at exact target without drift", () => {
    const cfg = HALF_MARATHON_TARGET_CONFIGS["2-00"];
    const mileEven = buildHalfMarathonTargetSplits(cfg, "mi", "even");
    const kmEven = buildHalfMarathonTargetSplits(cfg, "km", "even");
    const kmNegative = buildHalfMarathonTargetSplits(cfg, "km", "negative");
    const kmBuffer = buildHalfMarathonTargetSplits(cfg, "km", "buffer");

    expect(mileEven).toHaveLength(14); // Miles 1..13 + 13.11 finish
    expect(mileEven.at(-1)?.isFinish).toBe(true);
    expect(mileEven.at(-1)?.displayElapsedSec).toBe(7200);
    expect(
      mileEven.reduce((sum, row) => sum + row.displaySplitSec, 0),
    ).toBe(7200);

    expect(kmEven).toHaveLength(22); // KM 1..21 + 21.10 finish
    expect(kmEven.at(-1)?.isFinish).toBe(true);
    expect(kmEven.at(-1)?.displayElapsedSec).toBe(7200);
    expect(kmEven.reduce((sum, row) => sum + row.displaySplitSec, 0)).toBe(
      7200,
    );

    // Negative split: First 10K in 57:30 (3450s), final 11.1K in 1:02:29 (3749s) -> 1:59:59 (7199s)
    expect(kmNegative[9].displayElapsedSec).toBe(3450);
    expect(kmNegative.at(-1)?.displayElapsedSec).toBe(7199);
    expect(getHalfMarathonElapsedAtKm(cfg, "negative", 10)).toBeCloseTo(
      3450,
      6,
    );
    expect(
      getHalfMarathonElapsedAtKm(cfg, "negative", HALF_MARATHON_KM) -
        getHalfMarathonElapsedAtKm(cfg, "negative", 10),
    ).toBeCloseTo(3749, 6);
    expect(kmNegative[9].elapsedSec).toBeGreaterThan(kmEven[9].elapsedSec);

    expect(kmBuffer.at(-1)?.displayElapsedSec).toBe(7173);
  });

  it("stores all TDK, H1, and FAQ copy in packages/messages/docs/en.json within SEO length targets", () => {
    const messages = en.paceChartHalfMarathon200;
    const titleUnits = seoDisplayUnits(messages.metadata.title);
    const descUnits = seoDisplayUnits(messages.metadata.description);

    expect(titleUnits).toBeGreaterThanOrEqual(SEO_METADATA_LIMITS.title.min);
    expect(titleUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.title.max);
    expect(descUnits).toBeGreaterThanOrEqual(
      SEO_METADATA_LIMITS.description.min,
    );
    expect(descUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.description.max);
    expect(messages.metadata.openGraph.title).toBe(messages.metadata.title);
    expect(messages.metadata.openGraph.description).toBe(
      messages.metadata.description,
    );
    expect(messages.page.title).toBe(
      "2-Hour Half Marathon Pace Chart (Sub-2 Splits)",
    );
    expect(messages.page.faqs).toHaveLength(5);

    // Ensure the pure data/math module holds no hardcoded TDK/FAQ prose.
    const moduleSource = readFileSync(
      new URL("./half-marathon-target-paces.ts", import.meta.url),
      "utf8",
    );
    expect(moduleSource).not.toContain("What pace is a 2 hour half marathon?");
    expect(moduleSource).not.toContain(
      "To run a sub-2 hour half marathon (1:59:59)",
    );
  });

  it("maps parent pace chart highlight rows to dedicated target subpages", () => {
    expect(getTargetPageHrefForParentRow("half-marathon", 120 * 60)).toBe(
      "/pace-charts/half-marathon/2-00",
    );
    expect(getTargetPageHrefForParentRow("half-marathon", 105 * 60)).toBeNull();
    expect(getTargetPageHrefForParentRow("marathon", 180 * 60)).toBe(
      "/pace-charts/marathon/3-00",
    );
    expect(getTargetPageHrefForParentRow("marathon", 210 * 60)).toBe(
      "/pace-charts/marathon/3-30",
    );
    expect(getTargetPageHrefForParentRow("marathon", 225 * 60)).toBe(
      "/pace-charts/marathon/3-45",
    );
    expect(getTargetPageHrefForParentRow("marathon", 240 * 60)).toBe(
      "/pace-charts/marathon/4-00",
    );
  });
});

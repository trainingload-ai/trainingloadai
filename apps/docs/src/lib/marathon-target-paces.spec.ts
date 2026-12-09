import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import enMessages from "@trainingloadai/messages/docs/en.json";
import { formatClock } from "./running-pace";
import {
  MARATHON_KM,
  MARATHON_MILES,
  MARATHON_TARGET_CONFIGS,
  MARATHON_TARGET_SLUGS,
  buildMarathonTargetSplits,
  getMarathonTargetHalfwaySeconds,
  getMarathonTargetMetrics,
  getMarathonTargetTotalSeconds,
} from "./marathon-target-paces";
import { SEO_METADATA_LIMITS, seoDisplayUnits } from "./seo-metadata";

describe("marathon-target-paces", () => {
  it("computes exact Sub-3 (2:59:59) paces without premature rounding", () => {
    const cfg = MARATHON_TARGET_CONFIGS["3-00"];
    const metrics = getMarathonTargetMetrics(cfg.targetSeconds);

    expect(metrics.finishClock).toBe("2:59:59");
    expect(metrics.exactPacePerKm).toBe("4:15.9");
    expect(metrics.exactPacePerMile).toBe("6:51.9");
    expect(metrics.roundedPacePerKm).toBe("4:16");
    expect(metrics.roundedPacePerMile).toBe("6:52");
    expect(metrics.speedKph).toBe("14.07");
    expect(metrics.speedMph).toBe("8.74");
    expect(cfg.vdotApprox).toBe(53.5);
    // Running exact 4:16/km (256s) over 42.195 km finishes in 3:00:02 (10802s)
    expect(Math.round(256 * MARATHON_KM)).toBe(10802);
  });

  it("computes exact 3:30:00 paces and key checkpoints", () => {
    const cfg = MARATHON_TARGET_CONFIGS["3-30"];
    const metrics = getMarathonTargetMetrics(cfg.targetSeconds);

    expect(metrics.finishClock).toBe("3:30:00");
    expect(metrics.exactPacePerKm).toBe("4:58.6");
    expect(metrics.exactPacePerMile).toBe("8:00.6");
    expect(metrics.halfwayClock).toBe("1:45:00");
    expect(metrics.checkpoints.find((c) => c.key === "5k")?.elapsed).toBe(
      "24:53",
    );
    expect(metrics.checkpoints.find((c) => c.key === "10k")?.elapsed).toBe(
      "49:46",
    );
    expect(metrics.checkpoints.find((c) => c.key === "30k")?.elapsed).toBe(
      "2:29:18",
    );
  });

  it("computes exact 4:00:00 paces, safe sub-4 buffers, and key checkpoints", () => {
    const cfg = MARATHON_TARGET_CONFIGS["4-00"];
    const metrics = getMarathonTargetMetrics(cfg.targetSeconds);

    expect(metrics.finishClock).toBe("4:00:00");
    expect(metrics.exactPacePerKm).toBe("5:41.3");
    expect(metrics.exactPacePerMile).toBe("9:09.2");
    expect(metrics.roundedPacePerKm).toBe("5:41");
    expect(metrics.roundedPacePerMile).toBe("9:09");
    expect(metrics.speedKph).toBe("10.55");
    expect(metrics.speedMph).toBe("6.55");
    expect(metrics.halfwayClock).toBe("2:00:00");
    expect(cfg.vdotApprox).toBe(38.0);
    expect(
      metrics.checkpoints.map(({ key, elapsed }) => ({ key, elapsed })),
    ).toEqual([
      { key: "5k", elapsed: "28:26" },
      { key: "10k", elapsed: "56:53" },
      { key: "half", elapsed: "2:00:00" },
      { key: "30k", elapsed: "2:50:38" },
      { key: "40k", elapsed: "3:47:31" },
      { key: "finish", elapsed: "4:00:00" },
    ]);
    // Safe buffers: 5:40/km (340s) -> 3:59:06 (14346s); 9:08/mi (548s) -> 3:59:27.88 (14367s floor)
    expect(Math.round(340 * MARATHON_KM)).toBe(14346);
    expect(Math.floor(548 * MARATHON_MILES)).toBe(14367);
  });

  it("computes strategy-aware halfway times so negative split summary matches first half", () => {
    expect(
      formatClock(
        getMarathonTargetHalfwaySeconds(
          MARATHON_TARGET_CONFIGS["4-00"],
          "even",
        ),
      ),
    ).toBe("2:00:00");
    expect(
      formatClock(
        getMarathonTargetHalfwaySeconds(
          MARATHON_TARGET_CONFIGS["4-00"],
          "negative",
        ),
      ),
    ).toBe("2:01:00");
    expect(
      formatClock(
        getMarathonTargetHalfwaySeconds(
          MARATHON_TARGET_CONFIGS["4-00"],
          "buffer",
        ),
      ),
    ).toBe("1:59:33");
    expect(
      formatClock(
        getMarathonTargetHalfwaySeconds(
          MARATHON_TARGET_CONFIGS["3-00"],
          "negative",
        ),
      ),
    ).toBe("1:30:30");
    expect(
      formatClock(
        getMarathonTargetHalfwaySeconds(
          MARATHON_TARGET_CONFIGS["3-30"],
          "negative",
        ),
      ),
    ).toBe("1:45:45");
  });

  it("generates complete mile (27 rows) and km (43 rows) splits ending at exact target", () => {
    const cfg = MARATHON_TARGET_CONFIGS["3-00"];
    const mileRows = buildMarathonTargetSplits(cfg, "mi", "even");
    const kmRows = buildMarathonTargetSplits(cfg, "km", "negative");
    const bufferRows = buildMarathonTargetSplits(cfg, "mi", "buffer");

    expect(mileRows).toHaveLength(27); // Miles 1..26 + 26.22 finish
    expect(mileRows.at(-1)?.isFinish).toBe(true);
    expect(mileRows.at(-1)?.checkpointKey).toBe("finish");
    expect(mileRows.at(-1)?.displayElapsedSec).toBe(10799);

    expect(kmRows).toHaveLength(43); // KM 1..42 + 42.20 finish
    expect(kmRows.at(-1)?.displayElapsedSec).toBe(10799);
    // Negative split has slower first half than even split
    expect(kmRows[20].elapsedSec).toBeGreaterThan(
      buildMarathonTargetSplits(cfg, "km", "even")[20].elapsedSec,
    );

    expect(bufferRows.at(-1)?.displayElapsedSec).toBe(10770);
  });

  it("generates 4-00 even (4:00:00), sub-4 negative (2:01:00 / 1:58:59 -> 3:59:59), and buffer (3:59:06) splits", () => {
    const cfg = MARATHON_TARGET_CONFIGS["4-00"];
    const evenMiles = buildMarathonTargetSplits(cfg, "mi", "even");
    const negKm = buildMarathonTargetSplits(cfg, "km", "negative");
    const bufferKm = buildMarathonTargetSplits(cfg, "km", "buffer");

    expect(evenMiles).toHaveLength(27);
    expect(evenMiles.at(-1)?.displayElapsedSec).toBe(14400);

    expect(negKm).toHaveLength(43);
    expect(negKm.at(-1)?.displayElapsedSec).toBe(14399);
    expect(cfg.negativeFirstHalfSec).toBe(7260);
    expect(
      getMarathonTargetTotalSeconds(cfg, "negative") - cfg.negativeFirstHalfSec,
    ).toBe(7139);
    expect(negKm[20].elapsedSec).toBeGreaterThan(
      buildMarathonTargetSplits(cfg, "km", "even")[20].elapsedSec,
    );

    expect(bufferKm.at(-1)?.displayElapsedSec).toBe(14346);
  });

  it("stores all target copy in docs/en.json within SEO length limits and references real public assets", () => {
    const publicDir = resolve(process.cwd(), "public");
    const targetsCopy = enMessages.marathonTargetPace.targets;

    for (const slug of MARATHON_TARGET_SLUGS) {
      const cfg = MARATHON_TARGET_CONFIGS[slug];
      const copy = targetsCopy[slug];

      expect(copy).toBeDefined();
      const titleUnits = seoDisplayUnits(copy.metadata.title);
      const descUnits = seoDisplayUnits(copy.metadata.description);

      expect(titleUnits).toBeGreaterThanOrEqual(SEO_METADATA_LIMITS.title.min);
      expect(titleUnits).toBeLessThanOrEqual(SEO_METADATA_LIMITS.title.max);
      expect(descUnits).toBeGreaterThanOrEqual(
        SEO_METADATA_LIMITS.description.min,
      );
      expect(descUnits).toBeLessThanOrEqual(
        SEO_METADATA_LIMITS.description.max,
      );

      for (const sibSlug of cfg.siblingSlugs) {
        expect(
          copy.siblingLabels[sibSlug as keyof typeof copy.siblingLabels],
        ).toBeTruthy();
      }

      expect(existsSync(resolve(publicDir, cfg.quickChartPng.slice(1)))).toBe(
        true,
      );
      expect(existsSync(resolve(publicDir, cfg.ogImage.slice(1)))).toBe(true);
    }

    expect(MARATHON_TARGET_CONFIGS["3-30"].siblingSlugs).toContain("4-00");
    expect(MARATHON_TARGET_CONFIGS["4-00"].siblingSlugs).toContain("3-30");
  });
});

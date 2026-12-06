import { describe, expect, it } from "vitest";
import {
  MARATHON_KM,
  MARATHON_TARGET_CONFIGS,
  buildMarathonTargetSplits,
  getMarathonTargetMetrics,
} from "./marathon-target-paces";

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
    expect(
      metrics.checkpoints.find((c) => c.label === "5K")?.elapsed,
    ).toBe("24:53");
    expect(
      metrics.checkpoints.find((c) => c.label === "10K")?.elapsed,
    ).toBe("49:46");
    expect(
      metrics.checkpoints.find((c) => c.label === "30K")?.elapsed,
    ).toBe("2:29:18");
  });

  it("generates complete mile (27 rows) and km (43 rows) splits ending at exact target", () => {
    const cfg = MARATHON_TARGET_CONFIGS["3-00"];
    const mileRows = buildMarathonTargetSplits(cfg, "mi", "even");
    const kmRows = buildMarathonTargetSplits(cfg, "km", "negative");
    const bufferRows = buildMarathonTargetSplits(cfg, "mi", "buffer");

    expect(mileRows).toHaveLength(27); // Miles 1..26 + 26.22 finish
    expect(mileRows.at(-1)?.isFinish).toBe(true);
    expect(mileRows.at(-1)?.displayElapsedSec).toBe(10799);

    expect(kmRows).toHaveLength(43); // KM 1..42 + 42.20 finish
    expect(kmRows.at(-1)?.displayElapsedSec).toBe(10799);
    // Negative split has slower first half than even split
    expect(kmRows[20].elapsedSec).toBeGreaterThan(
      buildMarathonTargetSplits(cfg, "km", "even")[20].elapsedSec,
    );

    expect(bufferRows.at(-1)?.displayElapsedSec).toBe(10770);
  });
});

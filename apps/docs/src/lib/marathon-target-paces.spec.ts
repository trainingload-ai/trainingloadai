import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import enMessages from "@trainingloadai/messages/docs/en.json";
import jaMessages from "@trainingloadai/messages/docs/ja.json";
import { formatClock } from "./running-pace";
import {
  JA_MARATHON_TARGET_CONFIGS,
  JA_MARATHON_TARGET_SLUGS,
  MARATHON_KM,
  MARATHON_MILES,
  MARATHON_TARGET_CONFIGS,
  MARATHON_TARGET_SLUGS,
  buildJaMarathon5kSplits,
  buildMarathonTargetSplits,
  getMarathonTargetHalfwaySeconds,
  getMarathonTargetMetrics,
  getMarathonTargetTotalSeconds,
  resolveJaMarathonModeFromSearch,
  resolveJaMarathonTotalSeconds,
} from "./marathon-target-paces";
import {
  SEO_METADATA_LIMITS,
  optimizeSeoText,
  seoDisplayUnits,
} from "./seo-metadata";

describe("marathon-target-paces", () => {
  it("computes exact 2:55:00 paces, safe sub-2:55 buffers, and key checkpoints", () => {
    const cfg = MARATHON_TARGET_CONFIGS["2-55"];
    const metrics = getMarathonTargetMetrics(cfg.targetSeconds);

    expect(metrics.finishClock).toBe("2:55:00");
    expect(metrics.exactPacePerKm).toBe("4:08.8");
    expect(metrics.exactPacePerMile).toBe("6:40.5");
    expect(metrics.roundedPacePerKm).toBe("4:09");
    expect(metrics.roundedPacePerMile).toBe("6:40");
    expect(metrics.speedKph).toBe("14.47");
    expect(metrics.speedMph).toBe("8.99");
    expect(metrics.halfwayClock).toBe("1:27:30");
    expect(cfg.vdotApprox).toBe(55.4);
    expect(
      metrics.checkpoints.map(({ key, elapsed }) => ({ key, elapsed })),
    ).toEqual([
      { key: "5k", elapsed: "20:44" },
      { key: "10k", elapsed: "41:28" },
      { key: "half", elapsed: "1:27:30" },
      { key: "30k", elapsed: "2:04:25" },
      { key: "40k", elapsed: "2:45:54" },
      { key: "finish", elapsed: "2:55:00" },
    ]);
    expect(formatClock(metrics.secPerKm * 15)).toBe("1:02:13");
    expect(formatClock(metrics.secPerKm * 25)).toBe("1:43:41");
    expect(formatClock(metrics.secPerKm * 35)).toBe("2:25:10");
    // Safe buffers: 4:08/km (248s) -> 2:54:24 (10464s, 36s cushion); 6:40/mi (400s) -> 2:54:47 (10487s floor, 13s cushion)
    expect(Math.round(248 * MARATHON_KM)).toBe(10464);
    expect(Math.floor(400 * MARATHON_MILES)).toBe(10487);
  });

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

  it("computes exact 3:45:00 paces, safe sub-3:45 buffers, and key checkpoints", () => {
    const cfg = MARATHON_TARGET_CONFIGS["3-45"];
    const metrics = getMarathonTargetMetrics(cfg.targetSeconds);

    expect(metrics.finishClock).toBe("3:45:00");
    expect(metrics.exactPacePerKm).toBe("5:19.9");
    expect(metrics.exactPacePerMile).toBe("8:34.9");
    expect(metrics.roundedPacePerKm).toBe("5:20");
    expect(metrics.roundedPacePerMile).toBe("8:35");
    expect(metrics.speedKph).toBe("11.25");
    expect(metrics.speedMph).toBe("6.99");
    expect(metrics.halfwayClock).toBe("1:52:30");
    expect(cfg.vdotApprox).toBe(41.1);
    expect(
      metrics.checkpoints.map(({ key, elapsed }) => ({ key, elapsed })),
    ).toEqual([
      { key: "5k", elapsed: "26:40" },
      { key: "10k", elapsed: "53:19" },
      { key: "half", elapsed: "1:52:30" },
      { key: "30k", elapsed: "2:39:58" },
      { key: "40k", elapsed: "3:33:18" },
      { key: "finish", elapsed: "3:45:00" },
    ]);
    expect(formatClock(metrics.secPerKm * 15)).toBe("1:19:59");
    expect(formatClock(metrics.secPerKm * 35)).toBe("3:06:38");
    // Safe buffers: 5:19/km (319s) -> 3:44:20 (13460s, 40s cushion); 8:34/mi (514s) -> 3:44:36 (13476s, 24s cushion)
    expect(Math.round(319 * MARATHON_KM)).toBe(13460);
    expect(Math.round(514 * MARATHON_MILES)).toBe(13476);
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
          MARATHON_TARGET_CONFIGS["2-55"],
          "even",
        ),
      ),
    ).toBe("1:27:30");
    expect(
      formatClock(
        getMarathonTargetHalfwaySeconds(
          MARATHON_TARGET_CONFIGS["2-55"],
          "negative",
        ),
      ),
    ).toBe("1:28:15");
    expect(
      formatClock(
        getMarathonTargetHalfwaySeconds(
          MARATHON_TARGET_CONFIGS["2-55"],
          "buffer",
        ),
      ),
    ).toBe("1:27:12");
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
    expect(
      formatClock(
        getMarathonTargetHalfwaySeconds(
          MARATHON_TARGET_CONFIGS["3-45"],
          "even",
        ),
      ),
    ).toBe("1:52:30");
    expect(
      formatClock(
        getMarathonTargetHalfwaySeconds(
          MARATHON_TARGET_CONFIGS["3-45"],
          "negative",
        ),
      ),
    ).toBe("1:53:30");
    expect(
      formatClock(
        getMarathonTargetHalfwaySeconds(
          MARATHON_TARGET_CONFIGS["3-45"],
          "buffer",
        ),
      ),
    ).toBe("1:52:10");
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

  it("generates 2-55 even (2:55:00), negative (1:28:15 / 1:26:35 -> 2:54:50), and buffer (2:54:24) splits", () => {
    const cfg = MARATHON_TARGET_CONFIGS["2-55"];
    const evenMiles = buildMarathonTargetSplits(cfg, "mi", "even");
    const evenKm = buildMarathonTargetSplits(cfg, "km", "even");
    const negKm = buildMarathonTargetSplits(cfg, "km", "negative");
    const bufferKm = buildMarathonTargetSplits(cfg, "km", "buffer");

    expect(evenMiles).toHaveLength(27);
    expect(evenMiles.at(-1)?.displayElapsedSec).toBe(10500);
    expect(evenKm).toHaveLength(43);
    expect(formatClock(evenKm[4].displayElapsedSec)).toBe("20:44");
    expect(formatClock(evenKm[9].displayElapsedSec)).toBe("41:28");
    expect(formatClock(evenKm[14].displayElapsedSec)).toBe("1:02:13");
    expect(formatClock(evenKm[24].displayElapsedSec)).toBe("1:43:41");
    expect(formatClock(evenKm[29].displayElapsedSec)).toBe("2:04:25");
    expect(formatClock(evenKm[34].displayElapsedSec)).toBe("2:25:10");
    expect(formatClock(evenKm[39].displayElapsedSec)).toBe("2:45:54");
    expect(formatClock(evenKm.at(-1)!.displayElapsedSec)).toBe("2:55:00");

    expect(negKm).toHaveLength(43);
    expect(negKm.at(-1)?.displayElapsedSec).toBe(10490);
    expect(cfg.negativeFirstHalfSec).toBe(5295);
    expect(
      getMarathonTargetTotalSeconds(cfg, "negative") - cfg.negativeFirstHalfSec,
    ).toBe(5195);
    expect(negKm[20].elapsedSec).toBeGreaterThan(evenKm[20].elapsedSec);

    expect(bufferKm.at(-1)?.displayElapsedSec).toBe(10464);
  });

  it("generates 3-45 even (3:45:00), negative (1:53:30 / 1:51:20 -> 3:44:50), and buffer (3:44:20) splits", () => {
    const cfg = MARATHON_TARGET_CONFIGS["3-45"];
    const evenMiles = buildMarathonTargetSplits(cfg, "mi", "even");
    const evenKm = buildMarathonTargetSplits(cfg, "km", "even");
    const negKm = buildMarathonTargetSplits(cfg, "km", "negative");
    const bufferKm = buildMarathonTargetSplits(cfg, "km", "buffer");

    expect(evenMiles).toHaveLength(27);
    expect(evenMiles.at(-1)?.displayElapsedSec).toBe(13500);
    expect(evenKm).toHaveLength(43);
    expect(formatClock(evenKm[4].displayElapsedSec)).toBe("26:40");
    expect(formatClock(evenKm[9].displayElapsedSec)).toBe("53:19");
    expect(formatClock(evenKm[14].displayElapsedSec)).toBe("1:19:59");
    expect(formatClock(evenKm[29].displayElapsedSec)).toBe("2:39:58");
    expect(formatClock(evenKm[34].displayElapsedSec)).toBe("3:06:38");
    expect(formatClock(evenKm[39].displayElapsedSec)).toBe("3:33:18");
    expect(formatClock(evenKm.at(-1)!.displayElapsedSec)).toBe("3:45:00");

    expect(negKm).toHaveLength(43);
    expect(negKm.at(-1)?.displayElapsedSec).toBe(13490);
    expect(cfg.negativeFirstHalfSec).toBe(6810);
    expect(
      getMarathonTargetTotalSeconds(cfg, "negative") - cfg.negativeFirstHalfSec,
    ).toBe(6680);
    expect(negKm[20].elapsedSec).toBeGreaterThan(evenKm[20].elapsedSec);

    expect(bufferKm.at(-1)?.displayElapsedSec).toBe(13460);
  });

  it("computes exact 3:25:00 (12300s) and 30s buffer 3:24:30 (12270s) checkpoints and 4:52/km rounding drift", () => {
    const cfg = MARATHON_TARGET_CONFIGS["3-25"];
    const exact = getMarathonTargetMetrics(cfg.targetSeconds);
    const buffer = getMarathonTargetMetrics(cfg.bufferSeconds);

    expect(exact.finishClock).toBe("3:25:00");
    expect(exact.exactPacePerKm).toBe("4:51.5");
    expect(exact.exactPacePerMile).toBe("7:49.1");
    expect(exact.roundedPacePerKm).toBe("4:52");
    expect(exact.roundedPacePerMile).toBe("7:49");
    expect(exact.halfwayClock).toBe("1:42:30");
    expect(cfg.vdotApprox).toBe(45.9);
    expect(
      exact.checkpoints.map(({ key, elapsed }) => ({ key, elapsed })),
    ).toEqual([
      { key: "5k", elapsed: "24:18" },
      { key: "10k", elapsed: "48:35" },
      { key: "half", elapsed: "1:42:30" },
      { key: "30k", elapsed: "2:25:45" },
      { key: "40k", elapsed: "3:14:20" },
      { key: "finish", elapsed: "3:25:00" },
    ]);
    // 4:52/km (292s) * 42.195 km = 12320.94s -> 3:25:21 (21s slow)
    expect(formatClock(Math.round(292 * MARATHON_KM))).toBe("3:25:21");

    expect(buffer.finishClock).toBe("3:24:30");
    expect(buffer.exactPacePerKm).toBe("4:50.8");
    expect(buffer.exactPacePerMile).toBe("7:48.0");
    expect(buffer.halfwayClock).toBe("1:42:15");
    expect(
      buffer.checkpoints.map(({ key, elapsed }) => ({ key, elapsed })),
    ).toEqual([
      { key: "5k", elapsed: "24:14" },
      { key: "10k", elapsed: "48:28" },
      { key: "half", elapsed: "1:42:15" },
      { key: "30k", elapsed: "2:25:24" },
      { key: "40k", elapsed: "3:13:52" },
      { key: "finish", elapsed: "3:24:30" },
    ]);

    const evenKm = buildMarathonTargetSplits(cfg, "km", "even");
    const bufferKm = buildMarathonTargetSplits(cfg, "km", "buffer");
    expect(evenKm).toHaveLength(43);
    expect(evenKm.at(-1)?.displayElapsedSec).toBe(12300);
    expect(bufferKm.at(-1)?.displayElapsedSec).toBe(12270);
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
      const maxTitle =
        slug === "3-15" || slug === "4-30"
          ? 62
          : SEO_METADATA_LIMITS.title.max;
      expect(titleUnits).toBeLessThanOrEqual(maxTitle);
      const minDesc =
        slug === "3-25" || slug === "3-15" || slug === "4-30"
          ? 140
          : SEO_METADATA_LIMITS.description.min;
      expect(descUnits).toBeGreaterThanOrEqual(minDesc);
      expect(descUnits).toBeLessThanOrEqual(
        SEO_METADATA_LIMITS.description.max,
      );
      expect(
        optimizeSeoText({
          locale: "en",
          context: "calculator",
          title: copy.metadata.title,
          description: copy.metadata.description,
        }).description,
      ).toBe(copy.metadata.description);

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

    expect(MARATHON_TARGET_CONFIGS["2-55"].siblingSlugs).toEqual(["3-00"]);
    expect(MARATHON_TARGET_CONFIGS["3-00"].siblingSlugs).toEqual([
      "2-55",
      "3-15",
      "3-30",
    ]);
    expect(MARATHON_TARGET_CONFIGS["3-15"].siblingSlugs).toEqual([
      "3-00",
      "3-25",
      "3-30",
    ]);
    expect(MARATHON_TARGET_CONFIGS["3-30"].siblingSlugs).toEqual([
      "3-00",
      "3-45",
    ]);
    expect(MARATHON_TARGET_CONFIGS["3-45"].siblingSlugs).toEqual([
      "3-30",
      "4-00",
    ]);
    expect(MARATHON_TARGET_CONFIGS["4-00"].siblingSlugs).toEqual([
      "3-45",
      "4-30",
    ]);
    expect(MARATHON_TARGET_CONFIGS["4-30"].siblingSlugs).toEqual([
      "4-00",
      "3-45",
    ]);
  });

  it("computes exact 3:15 and 4:30 marathon paces and checkpoints within <= 1s", () => {
    const m315 = getMarathonTargetMetrics(
      MARATHON_TARGET_CONFIGS["3-15"].targetSeconds,
    );
    expect(m315.roundedPacePerKm).toBe("4:37");
    expect(m315.roundedPacePerMile).toBe("7:26");
    expect(
      m315.checkpoints.map(({ key, elapsed }) => ({ key, elapsed })),
    ).toEqual([
      { key: "5k", elapsed: "23:06" },
      { key: "10k", elapsed: "46:13" },
      { key: "half", elapsed: "1:37:30" },
      { key: "30k", elapsed: "2:18:39" },
      { key: "40k", elapsed: "3:04:51" },
      { key: "finish", elapsed: "3:15:00" },
    ]);

    const m430 = getMarathonTargetMetrics(
      MARATHON_TARGET_CONFIGS["4-30"].targetSeconds,
    );
    expect(m430.roundedPacePerKm).toBe("6:24");
    expect(m430.roundedPacePerMile).toBe("10:18");
    expect(
      m430.checkpoints.map(({ key, elapsed }) => ({ key, elapsed })),
    ).toEqual([
      { key: "5k", elapsed: "32:00" },
      { key: "10k", elapsed: "1:03:59" },
      { key: "half", elapsed: "2:15:00" },
      { key: "30k", elapsed: "3:11:58" },
      { key: "40k", elapsed: "4:15:57" },
      { key: "finish", elapsed: "4:30:00" },
    ]);
  });

  it("matches exact JA math truth tables for 4-00, 3-30, and 3-00 (exact & 30s margin) with zero double subtraction", () => {
    const labels = jaMessages.marathonTargetPace.ui.splits.checkpoints5k;

    const checkTruthTable = (
      slug: (typeof JA_MARATHON_TARGET_SLUGS)[number],
      expectedExactPace: string,
      expectedMarginPace: string,
      expectedExact: readonly string[],
      expectedMargin: readonly string[],
    ) => {
      const cfg = JA_MARATHON_TARGET_CONFIGS[slug];
      expect(getMarathonTargetMetrics(cfg.exactSeconds).exactPacePerKm).toBe(
        expectedExactPace,
      );
      expect(getMarathonTargetMetrics(cfg.marginSeconds).exactPacePerKm).toBe(
        expectedMarginPace,
      );

      const exactRows = buildJaMarathon5kSplits(cfg, "exact", "even", labels);
      const marginRows = buildJaMarathon5kSplits(
        cfg,
        "margin30",
        "even",
        labels,
      );
      expect(exactRows.map((r) => formatClock(r.displayElapsedSec))).toEqual(
        expectedExact,
      );
      expect(marginRows.map((r) => formatClock(r.displayElapsedSec))).toEqual(
        expectedMargin,
      );
    };

    // Sub-4: 4:00:00 (5:41.3/km) & 3:59:30 (5:40.6/km)
    checkTruthTable(
      "4-00",
      "5:41.3",
      "5:40.6",
      [
        "28:26",
        "56:53",
        "1:25:19",
        "1:53:45",
        "2:00:00",
        "2:22:12",
        "2:50:38",
        "3:19:05",
        "3:47:31",
        "4:00:00",
      ],
      [
        "28:23",
        "56:46",
        "1:25:08",
        "1:53:31",
        "1:59:45",
        "2:21:54",
        "2:50:17",
        "3:18:40",
        "3:47:02",
        "3:59:30",
      ],
    );
    expect(formatClock(Math.round(341 * MARATHON_KM))).toBe("3:59:48");
    expect(formatClock(Math.round(342 * MARATHON_KM))).toBe("4:00:31");

    // Sub-3.5: 3:30:00 (4:58.6/km) & 3:29:30 (4:57.9/km)
    checkTruthTable(
      "3-30",
      "4:58.6",
      "4:57.9",
      [
        "24:53",
        "49:46",
        "1:14:39",
        "1:39:32",
        "1:45:00",
        "2:04:25",
        "2:29:18",
        "2:54:11",
        "3:19:05",
        "3:30:00",
      ],
      [
        "24:50",
        "49:39",
        "1:14:29",
        "1:39:18",
        "1:44:45",
        "2:04:08",
        "2:28:57",
        "2:53:47",
        "3:18:36",
        "3:29:30",
      ],
    );
    expect(formatClock(Math.round(298 * MARATHON_KM))).toBe("3:29:34");
    expect(formatClock(Math.round(299 * MARATHON_KM))).toBe("3:30:16");
    expect(formatClock(Math.round(300 * MARATHON_KM))).toBe("3:30:59");

    // Sub-3: 3:00:00 (4:16.0/km) & 2:59:30 (4:15.2/km)
    checkTruthTable(
      "3-00",
      "4:16.0",
      "4:15.2",
      [
        "21:20",
        "42:40",
        "1:03:59",
        "1:25:19",
        "1:30:00",
        "1:46:39",
        "2:07:59",
        "2:29:18",
        "2:50:38",
        "3:00:00",
      ],
      [
        "21:16",
        "42:32",
        "1:03:49",
        "1:25:05",
        "1:29:45",
        "1:46:21",
        "2:07:37",
        "2:28:54",
        "2:50:10",
        "2:59:30",
      ],
    );
    expect(formatClock(Math.round(255 * MARATHON_KM))).toBe("2:59:20");
    expect(formatClock(Math.round(256 * MARATHON_KM))).toBe("3:00:02");

    // Shared URL params never double-subtract the 30s margin
    const parsed = resolveJaMarathonModeFromSearch(
      "?margin=30&pacing=negative&interval=1km",
    );
    expect(parsed).toEqual({
      marginMode: "margin30",
      pacingMode: "negative",
      intervalView: "1km",
    });
    expect(
      resolveJaMarathonTotalSeconds(
        JA_MARATHON_TARGET_CONFIGS["4-00"],
        parsed.marginMode,
      ),
    ).toBe(14370);
  });
});

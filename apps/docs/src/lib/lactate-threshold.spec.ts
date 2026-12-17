import { describe, expect, it } from "vitest";
import { calculateZone2FromLthr } from "@/lib/zone-2-heart-rate";
import { RACE_DISTANCES_KM } from "@/lib/running-pace";
import {
  buildThresholdPaceChart,
  buildThresholdSearchParams,
  buildThresholdTrainingZones,
  DEFAULT_THRESHOLD_STATE,
  estimateFtpFromProtocol,
  estimateLt2PaceFromRace,
  formatThresholdZonesPlaintext,
  lt1HeartRateBand,
  lt1PaceBand,
  lt1PowerBand,
  paceSplitSeconds,
  parseThresholdSearchParams,
} from "@/lib/lactate-threshold";
import {
  heartRateZonesHref,
  parseHeartRateZonesPrefill,
  parsePowerZonesPrefill,
  powerZonesHref,
} from "@/lib/zone-tool-links";

describe("lactate threshold field estimates", () => {
  it("turns a 5K into an LT2 pace slower than race pace", () => {
    const timeSeconds = 20 * 60;
    const racePace = timeSeconds / RACE_DISTANCES_KM["5k"];
    const estimate = estimateLt2PaceFromRace(RACE_DISTANCES_KM["5k"], timeSeconds);

    expect(estimate).not.toBeNull();
    expect(estimate!.vdotSupported).toBe(true);
    expect(estimate!.secPerKm).toBeGreaterThan(racePace);
    expect(estimate!.secPerKm).toBeGreaterThan(250);
    expect(estimate!.secPerKm).toBeLessThan(280);
  });

  it("turns a marathon into an LT2 pace faster than marathon pace", () => {
    const timeSeconds = 3 * 3600;
    const racePace = timeSeconds / RACE_DISTANCES_KM.marathon;
    const estimate = estimateLt2PaceFromRace(
      RACE_DISTANCES_KM.marathon,
      timeSeconds,
    );

    expect(estimate).not.toBeNull();
    expect(estimate!.secPerKm).toBeLessThan(racePace);
  });

  it("gives a faster LT2 pace to a faster race at the same distance", () => {
    const slower = estimateLt2PaceFromRace(10, 50 * 60);
    const faster = estimateLt2PaceFromRace(10, 40 * 60);
    expect(slower && faster && faster.secPerKm < slower.secPerKm).toBe(true);
  });

  it("rejects empty race inputs", () => {
    expect(estimateLt2PaceFromRace(0, 1200)).toBeNull();
    expect(estimateLt2PaceFromRace(5, 0)).toBeNull();
    expect(estimateLt2PaceFromRace(Number.NaN, 1200)).toBeNull();
  });

  it("keeps the existing power-protocol factors", () => {
    expect(estimateFtpFromProtocol(260, "20MIN")).toBe(247);
    expect(estimateFtpFromProtocol(300, "8MIN")).toBe(270);
    expect(estimateFtpFromProtocol(240, "60MIN")).toBe(240);
    expect(estimateFtpFromProtocol(260.5, "20MIN")).toBe(247);
    expect(estimateFtpFromProtocol(0, "20MIN")).toBeNull();
  });

  it("aligns the heart-rate LT1 band with Friel zone 2", () => {
    const band = lt1HeartRateBand(170);
    const zone2 = calculateZone2FromLthr(170);
    expect(zone2).not.toBeNull();
    expect(band).toEqual({ min: zone2!.bpmMin, max: zone2!.bpmMax });
    expect(band).toEqual({ min: 138, max: 152 });
  });

  it("uses a 70–80% power band for LT1", () => {
    expect(lt1PowerBand(250)).toEqual({ min: 175, max: 200 });
    expect(lt1PowerBand(0)).toBeNull();
  });

  it("builds a race chart whose 5K 20:00 row matches the calculator", () => {
    const rows = buildThresholdPaceChart();
    const row = rows.find(
      (item) => item.preset === "5k" && item.timeSeconds === 20 * 60,
    );
    const estimate = estimateLt2PaceFromRace(RACE_DISTANCES_KM["5k"], 20 * 60);

    expect(rows).toHaveLength(16);
    expect(rows.map((item) => item.preset)).toEqual([
      "5k",
      "5k",
      "5k",
      "5k",
      "10k",
      "10k",
      "10k",
      "10k",
      "half",
      "half",
      "half",
      "half",
      "marathon",
      "marathon",
      "marathon",
      "marathon",
    ]);
    expect(row).toBeDefined();
    expect(estimate).not.toBeNull();
    expect(row!.secPerKm).toBe(estimate!.secPerKm);
    expect(row!.secPerKm).toBe(262);
    expect(row!.split400Seconds).toBe(paceSplitSeconds(262, 400));
    expect(row!.split400Seconds).toBe(105);
    expect(row!.split1600Seconds).toBe(419);
    expect(lt1PaceBand(262)).toEqual({ fastSecPerKm: 291, slowSecPerKm: 320 });
  });

  it("places the pace LT1 band slower than LT2", () => {
    const band = lt1PaceBand(240);
    expect(band).not.toBeNull();
    expect(band!.fastSecPerKm).toBeGreaterThan(240);
    expect(band!.slowSecPerKm).toBeGreaterThan(band!.fastSecPerKm);
    expect(band!.fastSecPerKm / 240).toBeCloseTo(1 / 0.9, 1);
    expect(band!.slowSecPerKm / 240).toBeCloseTo(1 / 0.82, 1);
  });
});

describe("zone tool handoff links", () => {
  it("prefills Friel LTHR and reads it back", () => {
    const href = heartRateZonesHref("", 171.6);
    expect(href).toBe("/heart-rate-zones-calculator?model=friel&lthr=172");
    expect(parseHeartRateZonesPrefill(href.split("?")[1] ?? "")).toEqual({
      model: "FRIEL",
      lthr: "172",
      maxHr: null,
      restHr: null,
    });
  });

  it("switches to Friel when only LTHR is present", () => {
    expect(parseHeartRateZonesPrefill("lthr=168").model).toBe("FRIEL");
  });

  it("prefills Friel FTP watts and reads them back", () => {
    const href = powerZonesHref("/zh", 247.2);
    expect(href).toBe("/zh/power-zones-calculator?model=friel&baseType=ftp&base=247");
    expect(parsePowerZonesPrefill("model=friel&baseType=ftp&base=247")).toEqual({
      model: "FRIEL",
      baseType: "FTP",
      base: "247",
      example: false,
    });
  });

  it("ignores non-numeric prefill values", () => {
    expect(parseHeartRateZonesPrefill("model=friel&lthr=fast").lthr).toBeNull();
    expect(parsePowerZonesPrefill("base=lots").base).toBeNull();
  });
});

describe("5-zone and 3-zone polarized training zones", () => {
  it("builds gapless 5-zone Garmin/Friel HR, pace, and power boundaries", () => {
    const zones = buildThresholdTrainingZones({
      model: "5-zone",
      units: "metric",
      lthr: 172,
      lt2SecPerKm: 262,
      ftpWatts: 247,
    });

    expect(zones).toHaveLength(5);
    expect(zones.map((z) => z.code)).toEqual(["Z1", "Z2", "Z3", "Z4", "Z5"]);

    // Z2 HR matches lt1HeartRateBand(172) = 139–154
    expect(zones[0].hrBpmLabel).toBe("≤ 138");
    expect(zones[1].hrBpmLabel).toBe("139–154");
    expect(zones[2].hrBpmLabel).toBe("155–161");
    expect(zones[3].hrBpmLabel).toBe("162–171");
    expect(zones[4].hrBpmLabel).toBe("≥ 172");

    // Z2 pace matches lt1PaceBand(262) = 4:51–5:20 /km
    expect(zones[0].paceLabel).toBe("> 5:20 /km");
    expect(zones[1].paceLabel).toBe("4:51–5:20 /km");
    expect(zones[2].paceLabel).toBe("4:36–4:50 /km");
    expect(zones[3].paceLabel).toBe("4:17–4:35 /km");
    expect(zones[4].paceLabel).toBe("< 4:17 /km");

    // Power bounds are gapless and monotonic
    expect(zones[0].powerLabel).toBe("≤ 136 W");
    expect(zones[1].powerLabel).toBe("137–185 W");
    expect(zones[2].powerLabel).toBe("186–222 W");
    expect(zones[3].powerLabel).toBe("223–259 W");
    expect(zones[4].powerLabel).toBe("≥ 260 W");
  });

  it("builds 3-zone polarized zones aligned directly to LT1 and LT2 boundaries", () => {
    const zones = buildThresholdTrainingZones({
      model: "3-zone",
      units: "imperial",
      lthr: 172,
      lt2SecPerKm: 262,
      ftpWatts: 247,
    });

    expect(zones).toHaveLength(3);
    expect(zones.map((z) => z.code)).toEqual(["Z1", "Z2", "Z3"]);

    // HR boundaries sit directly on LT1 ceiling (154) and LT2/LTHR (172)
    expect(zones[0].hrBpmLabel).toBe("≤ 154");
    expect(zones[1].hrBpmLabel).toBe("155–171");
    expect(zones[2].hrBpmLabel).toBe("≥ 172");

    // Pace labels switch cleanly to /mi
    expect(zones[0].paceLabel).toContain("/mi");
    expect(zones[1].paceLabel).toContain("/mi");
    expect(zones[2].paceLabel).toContain("/mi");
    expect(zones[2].paceLabel).toBe("≤ 7:02 /mi");

    // Power boundaries align to LT1 ceiling (198 W) and FTP (247 W)
    expect(zones[0].powerLabel).toBe("≤ 198 W");
    expect(zones[1].powerLabel).toBe("199–247 W");
    expect(zones[2].powerLabel).toBe("≥ 248 W");
  });

  it("omits numeric bpm/pace cleanly when optional anchors are absent", () => {
    const zones = buildThresholdTrainingZones({
      model: "5-zone",
      units: "metric",
      lthr: null,
      lt2SecPerKm: 262,
      ftpWatts: null,
    });
    expect(zones.every((z) => z.hrBpmLabel === null)).toBe(true);
    expect(zones.every((z) => z.hrPercentLabel.length > 0)).toBe(true);
    expect(zones[1].paceLabel).toBe("4:51–5:20 /km");
  });
});

describe("watch-ready plaintext zone formatter", () => {
  it("formats LT2, LTHR, LT1 summary and all zone lines cleanly", () => {
    const text = formatThresholdZonesPlaintext({
      title: "Lactate Threshold Zones",
      modelLabel: "5-Zone (Garmin / Friel)",
      lt2Label: "LT2",
      lt2Value: "4:22 /km",
      lthrLabel: "LTHR",
      lthrValue: "172 bpm",
      lt1Label: "LT1",
      lt1Value: "4:51–5:20 /km · 139–154 bpm",
      zones: [
        {
          code: "Z1",
          name: "Recovery",
          hrPercent: "< 81%",
          hrBpm: "≤ 138",
          primaryMetric: "> 5:20 /km",
          purpose: "Active recovery",
        },
        {
          code: "Z2",
          name: "Aerobic (LT1)",
          hrPercent: "81–89%",
          hrBpm: "139–154",
          primaryMetric: "4:51–5:20 /km",
          purpose: "Zone 2 endurance",
        },
      ],
    });

    expect(text).toContain("Lactate Threshold Zones (5-Zone (Garmin / Friel))");
    expect(text).toContain(
      "LT2: 4:22 /km | LTHR: 172 bpm | LT1: 4:51–5:20 /km · 139–154 bpm",
    );
    expect(text).toContain(
      "Z2 Aerobic (LT1) | 81–89% (139–154 bpm) | 4:51–5:20 /km | Zone 2 endurance",
    );
  });
});

describe("URL query-param state sync", () => {
  it("returns realistic runner defaults when URL has no calculator params", () => {
    const parsed = parseThresholdSearchParams("");
    expect(parsed.fromUrl).toBe(false);
    expect(parsed.state).toEqual(DEFAULT_THRESHOLD_STATE);
    expect(buildThresholdSearchParams(DEFAULT_THRESHOLD_STATE, "")).toBe("");
  });

  it("round-trips mode, inputs, unit, and 3-zone polarized model across all 4 modes", () => {
    const cases = [
      {
        ...DEFAULT_THRESHOLD_STATE,
        metric: "RACE" as const,
        units: "imperial" as const,
        zoneModel: "3-zone" as const,
        racePreset: "half" as const,
        raceTimeText: "1:35:00",
        avgHr20Text: "168",
      },
      {
        ...DEFAULT_THRESHOLD_STATE,
        metric: "HEART_RATE" as const,
        zoneModel: "3-zone" as const,
        avgHr20Text: "176",
        hrPaceText: "4:15",
      },
      {
        ...DEFAULT_THRESHOLD_STATE,
        metric: "POWER" as const,
        zoneModel: "5-zone" as const,
        powerProtocol: "8MIN" as const,
        avgPowerText: "290",
        avgHr20Text: "170",
      },
      {
        ...DEFAULT_THRESHOLD_STATE,
        metric: "PACE" as const,
        units: "metric" as const,
        zoneModel: "3-zone" as const,
        distanceText: "12",
        timeText: "50:00",
        avgHr20Text: "",
      },
    ];

    for (const input of cases) {
      const search = buildThresholdSearchParams(
        input,
        "?utm_source=garmin",
        true,
      );
      expect(search).toContain("utm_source=garmin");
      const restored = parseThresholdSearchParams(search);
      expect(restored.fromUrl).toBe(true);
      expect(restored.state.metric).toBe(input.metric);
      expect(restored.state.units).toBe(input.units);
      expect(restored.state.zoneModel).toBe(input.zoneModel);
      expect(restored.state.avgHr20Text).toBe(input.avgHr20Text);
      if (input.metric === "RACE") {
        expect(restored.state.racePreset).toBe(input.racePreset);
        expect(restored.state.raceTimeText).toBe(input.raceTimeText);
      } else if (input.metric === "HEART_RATE") {
        expect(restored.state.hrPaceText).toBe(input.hrPaceText);
      } else if (input.metric === "POWER") {
        expect(restored.state.powerProtocol).toBe(input.powerProtocol);
        expect(restored.state.avgPowerText).toBe(input.avgPowerText);
      } else {
        expect(restored.state.distanceText).toBe(input.distanceText);
        expect(restored.state.timeText).toBe(input.timeText);
      }
    }
  });
});

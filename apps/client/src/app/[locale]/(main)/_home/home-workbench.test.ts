import { describe, expect, it } from "vitest";
import {
  HOME_WORKBENCH_PRESET_IDS,
  buildHomeWorkbenchPreset,
  extractPreferredEnduranceSports,
  parseHomeWorkbenchConfig,
  resolveDefaultWorkbenchPreset,
  type HomeWorkbenchSectionTitleKey,
} from "@shared/home-workbench";

describe("resolveDefaultWorkbenchPreset", () => {
  it("defaults to running when preferredSports is empty or missing", () => {
    expect(resolveDefaultWorkbenchPreset(undefined)).toBe("running");
    expect(resolveDefaultWorkbenchPreset(null)).toBe("running");
    expect(resolveDefaultWorkbenchPreset([])).toBe("running");
    expect(resolveDefaultWorkbenchPreset(["", "  "])).toBe("running");
  });

  it("maps single sport selection to the matching preset", () => {
    expect(resolveDefaultWorkbenchPreset(["RUN"])).toBe("running");
    expect(resolveDefaultWorkbenchPreset(["CYCLING"])).toBe("cycling");
    expect(resolveDefaultWorkbenchPreset(["SWIM"])).toBe("swimming");
    expect(resolveDefaultWorkbenchPreset(["STRENGTH"])).toBe("strength");
  });

  it("ignores STRENGTH when endurance sports are also selected", () => {
    expect(resolveDefaultWorkbenchPreset(["RUN", "STRENGTH"])).toBe("running");
    expect(resolveDefaultWorkbenchPreset(["STRENGTH", "CYCLING"])).toBe(
      "cycling",
    );
    expect(resolveDefaultWorkbenchPreset(["SWIM", "STRENGTH"])).toBe(
      "swimming",
    );
  });

  it("selects triathlon when RUN, CYCLING, and SWIM are all selected", () => {
    expect(resolveDefaultWorkbenchPreset(["RUN", "CYCLING", "SWIM"])).toBe(
      "triathlon",
    );
    expect(
      resolveDefaultWorkbenchPreset(["SWIM", "STRENGTH", "RUN", "CYCLING"]),
    ).toBe("triathlon");
  });

  it("picks the sport with more recent 4-week duration when two endurance sports are selected", () => {
    expect(
      resolveDefaultWorkbenchPreset(["RUN", "CYCLING"], {
        RUN: 3600,
        CYCLING: 7200,
      }),
    ).toBe("cycling");

    expect(
      resolveDefaultWorkbenchPreset(["RUN", "CYCLING"], {
        RUN: 9000,
        CYCLING: 4500,
      }),
    ).toBe("running");

    expect(
      resolveDefaultWorkbenchPreset(["STRENGTH", "SWIM", "RUN"], {
        SWIM: 1800,
        RUN: 5400,
      }),
    ).toBe("running");

    expect(
      resolveDefaultWorkbenchPreset(["CYCLING", "SWIM"], {
        CYCLING: 0,
        SWIM: 2400,
      }),
    ).toBe("swimming");
  });

  it("falls back to preferredSports array order when two endurance sports have no or tied durations", () => {
    expect(resolveDefaultWorkbenchPreset(["CYCLING", "RUN"])).toBe("cycling");
    expect(resolveDefaultWorkbenchPreset(["SWIM", "RUN"], {})).toBe("swimming");
    expect(
      resolveDefaultWorkbenchPreset(["CYCLING", "RUN"], {
        CYCLING: 0,
        RUN: 0,
      }),
    ).toBe("cycling");
    expect(
      resolveDefaultWorkbenchPreset(["SWIM", "CYCLING"], {
        SWIM: 3600,
        CYCLING: 3600,
      }),
    ).toBe("swimming");
    expect(
      resolveDefaultWorkbenchPreset(["STRENGTH", "CYCLING", "SWIM"], undefined),
    ).toBe("cycling");
  });

  it("ignores durations for unselected sports and handles duplicates/casing", () => {
    expect(
      resolveDefaultWorkbenchPreset(["run", "RUN", "cycling"], {
        SWIM: 99999,
      }),
    ).toBe("running");
    expect(extractPreferredEnduranceSports(["strength", "run", "SWIM"])).toEqual([
      "RUN",
      "SWIM",
    ]);
  });
});

describe("buildHomeWorkbenchPreset", () => {
  it("preserves shared locked weekly load at top and recovery at bottom across all presets", () => {
    for (const presetId of HOME_WORKBENCH_PRESET_IDS) {
      const config = buildHomeWorkbenchPreset(presetId, "en");
      expect(config.presetId).toBe(presetId);

      const firstLeft = config.leftSections[0];
      expect(firstLeft?.lockedPreset).toBe("weekly_load");
      expect(firstLeft?.widgets).toEqual([
        { id: "w-weekly-load", type: "preset_weekly_load", span: 4 },
      ]);

      const lastLeft = config.leftSections[config.leftSections.length - 1];
      expect(lastLeft?.id).toBe("sec-recovery");
      expect(lastLeft?.titleKey).toBe("recoveryAndHealth");
      expect(lastLeft?.widgets.map((w) => w.metricKey)).toEqual([
        "sleep",
        "hrv",
        "restingHeartRate",
      ]);

      // English presets must never leak Chinese titles in left or right sections.
      for (const section of [...config.leftSections, ...config.rightSections]) {
        expect(section.title).not.toMatch(/[\u4e00-\u9fff]/);
      }
    }
  });

  it("builds the running preset with expected left and right sections", () => {
    const config = buildHomeWorkbenchPreset("running", "zh");
    expect(config.leftSections.map((s) => s.titleKey)).toEqual([
      undefined,
      "runningAbility",
      "zoneDistribution",
      "runningVolume",
      "fitnessCurve",
      "recoveryAndHealth",
    ]);
    expect(config.leftSections[1]?.widgets).toEqual([
      {
        id: "w-run-pace-curve",
        type: "deep_analytics",
        metricKey: "paceCurve",
        sportType: "RUN",
        span: 4,
      },
    ]);
    expect(
      config.leftSections[2]?.widgets.map((w) => [w.metricKey, w.sportType]),
    ).toEqual([
      ["paceZonesRun", "RUN"],
      ["hrZones", "RUN"],
    ]);
    expect(
      config.leftSections[3]?.widgets.map((w) => [w.metricKey, w.sportType]),
    ).toEqual([
      ["distance", "RUN"],
      ["duration", "RUN"],
    ]);
    expect(config.leftSections[4]?.widgets[0]?.metricKey).toBe("pmcCombined");

    expect(config.rightSections.map((s) => s.titleKey)).toEqual([
      "currentState",
      "runningThresholds",
      "thisWeek",
    ]);
    expect(config.rightSections[0]?.widgets.map((w) => w.metricKey)).toEqual([
      "ctl",
      "atl",
      "tsb",
      "acRatio",
      "monotony",
    ]);
    expect(
      config.rightSections[1]?.widgets.map((w) => [w.metricKey, w.sportType]),
    ).toEqual([
      ["tp", "RUN"],
      ["cs", "RUN"],
      ["aerobicThresholdPace", "RUN"],
      ["lthr", "RUN"],
    ]);
    expect(
      config.rightSections[2]?.widgets.map((w) => [w.metricKey, w.sportType]),
    ).toEqual([
      ["weekDistance", "RUN"],
      ["weekCount", "RUN"],
    ]);
  });

  it("builds the cycling preset with expected left and right sections", () => {
    const config = buildHomeWorkbenchPreset("cycling", "en");
    expect(config.leftSections.map((s) => s.titleKey)).toEqual([
      undefined,
      "powerAbility",
      "zoneDistribution",
      "cyclingVolume",
      "fitnessCurve",
      "recoveryAndHealth",
    ]);
    expect(
      config.leftSections[1]?.widgets.map((w) => [w.metricKey, w.sportType]),
    ).toEqual([
      ["powerCurve", "CYCLING"],
      ["powerProfile", "CYCLING"],
    ]);
    expect(
      config.leftSections[2]?.widgets.map((w) => [w.metricKey, w.sportType]),
    ).toEqual([
      ["powerZonesCycling", "CYCLING"],
      ["hrZones", "CYCLING"],
    ]);
    expect(
      config.leftSections[3]?.widgets.map((w) => [w.metricKey, w.sportType]),
    ).toEqual([
      ["duration", "CYCLING"],
      ["climb", "CYCLING"],
      ["power", "CYCLING"],
    ]);

    expect(config.rightSections.map((s) => s.titleKey)).toEqual([
      "currentState",
      "cyclingThresholds",
      "thisWeek",
    ]);
    expect(config.rightSections[0]?.widgets.map((w) => w.metricKey)).toEqual([
      "ctl",
      "atl",
      "tsb",
      "acRatio",
    ]);
    expect(
      config.rightSections[1]?.widgets.map((w) => [w.metricKey, w.sportType]),
    ).toEqual([
      ["ftp", "CYCLING"],
      ["cp", "CYCLING"],
      ["wPrime", "CYCLING"],
      ["pmax", "CYCLING"],
      ["weight", undefined],
    ]);
    expect(
      config.rightSections[2]?.widgets.map((w) => [w.metricKey, w.sportType]),
    ).toEqual([
      ["weekDuration", "CYCLING"],
      ["weekClimb", "CYCLING"],
    ]);
  });

  it("builds the swimming preset with expected left and right sections", () => {
    const config = buildHomeWorkbenchPreset("swimming", "en");
    expect(config.leftSections.map((s) => s.titleKey)).toEqual([
      undefined,
      "swimmingAbility",
      "zoneDistribution",
      "swimmingVolume",
      "fitnessCurve",
      "recoveryAndHealth",
    ]);
    expect(config.leftSections[1]?.widgets[0]).toMatchObject({
      type: "deep_analytics",
      metricKey: "paceCurve",
      sportType: "SWIM",
    });
    expect(config.leftSections[2]?.widgets[0]).toMatchObject({
      type: "sport_zones",
      metricKey: "paceZonesSwim",
      sportType: "SWIM",
    });
    expect(
      config.leftSections[3]?.widgets.map((w) => [w.metricKey, w.sportType]),
    ).toEqual([
      ["distance", "SWIM"],
      ["duration", "SWIM"],
      ["count", "SWIM"],
    ]);

    expect(config.rightSections[0]?.widgets.map((w) => w.metricKey)).toEqual([
      "ctl",
      "atl",
      "tsb",
    ]);
    expect(
      config.rightSections[1]?.widgets.map((w) => [w.metricKey, w.sportType]),
    ).toEqual([
      ["cs", "SWIM"],
      ["tp", "SWIM"],
      ["maxHeartRate", "SWIM"],
    ]);
    expect(
      config.rightSections[2]?.widgets.map((w) => [w.metricKey, w.sportType]),
    ).toEqual([
      ["weekDistance", "SWIM"],
      ["weekCount", "SWIM"],
    ]);
  });

  it("builds the triathlon preset with expected left and right sections", () => {
    const config = buildHomeWorkbenchPreset("triathlon", "en");
    expect(config.leftSections.map((s) => s.titleKey)).toEqual([
      undefined,
      "triathlonVolume",
      "fitnessCurve",
      "zoneDistribution",
      "recoveryAndHealth",
    ]);
    expect(
      config.leftSections[1]?.widgets.map((w) => [w.metricKey, w.sportType]),
    ).toEqual([
      ["duration", "SWIM"],
      ["duration", "CYCLING"],
      ["duration", "RUN"],
    ]);
    expect(config.leftSections[2]?.widgets[0]?.metricKey).toBe("pmcCombined");
    expect(
      config.leftSections[3]?.widgets.map((w) => [w.metricKey, w.sportType]),
    ).toEqual([
      ["powerZonesCycling", "CYCLING"],
      ["paceZonesRun", "RUN"],
      ["hrZones", "all"],
    ]);

    expect(config.rightSections[0]?.widgets.map((w) => w.metricKey)).toEqual([
      "ctl",
      "atl",
      "tsb",
      "acRatio",
      "restDays",
    ]);
    expect(
      config.rightSections[1]?.widgets.map((w) => [w.metricKey, w.sportType]),
    ).toEqual([
      ["ftp", "CYCLING"],
      ["tp", "RUN"],
      ["cs", "SWIM"],
    ]);
    expect(
      config.rightSections[2]?.widgets.map((w) => [w.metricKey, w.sportType]),
    ).toEqual([
      ["weekDuration", "all"],
      ["weekCount", "all"],
    ]);
  });

  it("keeps the strength preset intact with localized right column titles", () => {
    const config = buildHomeWorkbenchPreset("strength", "en");
    expect(config.leftSections[1]?.widgets.map((w) => w.metricKey)).toEqual([
      "totalVolumeKg",
      "sessions",
      "totalSets",
    ]);
    expect(config.rightSections[0]?.title).toBe("Current State");
    expect(config.rightSections[1]?.title).toBe("Strength Stats");
  });

  it("applies custom section title translator when provided", () => {
    const translate = (key: HomeWorkbenchSectionTitleKey) => `i18n:${key}`;
    const config = buildHomeWorkbenchPreset("running", "ja", translate);
    expect(config.leftSections[1]?.title).toBe("i18n:runningAbility");
    expect(config.rightSections[0]?.title).toBe("i18n:currentState");
  });
});

describe("parseHomeWorkbenchConfig", () => {
  it("preserves previously saved layouts without overwriting them", () => {
    const legacySaved = JSON.stringify({
      version: 1,
      presetId: "running",
      leftSections: [
        {
          id: "sec-weekly-load",
          title: "",
          lockedPreset: "weekly_load",
          widgets: [{ id: "w-weekly-load", type: "preset_weekly_load", span: 4 }],
        },
        {
          id: "sec-custom",
          title: "My Custom Running Board",
          widgets: [
            {
              id: "w-run-dist",
              type: "activity_chart",
              metricKey: "distance",
              sportType: "RUN",
              span: 2,
            },
          ],
        },
      ],
      rightSections: [
        {
          id: "rsec-state",
          title: "Current State",
          widgets: [
            { id: "rw-ctl", type: "fitness_stat", metricKey: "ctl", span: 1 },
          ],
        },
      ],
    });

    const parsed = parseHomeWorkbenchConfig(
      legacySaved,
      ["CYCLING", "SWIM"],
      "en",
      { recentSportDurations: { CYCLING: 9999, SWIM: 100 } },
    );
    expect(parsed.presetId).toBe("running");
    expect(parsed.leftSections[1]?.title).toBe("My Custom Running Board");
    expect(parsed.rightSections[0]?.widgets).toHaveLength(1);
  });

  it("applies recentSportDurations when no layout has been saved", () => {
    const parsed = parseHomeWorkbenchConfig(null, ["RUN", "CYCLING"], "en", {
      recentSportDurations: { RUN: 1200, CYCLING: 5400 },
    });
    expect(parsed.presetId).toBe("cycling");
  });
});

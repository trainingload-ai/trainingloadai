import { describe, expect, it } from "vitest";
import {
  HOME_WORKBENCH_PRESET_IDS,
  HOME_WORKBENCH_WIDGET_CATALOG,
  buildHomeWorkbenchPreset,
  deriveDefaultHomeWorkbenchPreset,
  extractPreferredEnduranceSports,
  getCustomizedHomeWorkbenchPresetIds,
  isHomeWorkbenchPresetCustomized,
  normalizeHomeSectionSpan,
  normalizeHomeWidgetSpan,
  parseHomeWorkbenchConfig,
  resetHomeWorkbenchPreset,
  resolveDefaultWorkbenchPreset,
  saveHomeWorkbenchConfig,
  switchHomeWorkbenchPreset,
  type HomeWorkbenchSectionTitleKey,
} from "@shared/home-workbench";
import { resolveLeftWidgetRenderSpan } from "./components/HomeWorkbenchLeftSections";

describe("deriveDefaultHomeWorkbenchPreset / resolveDefaultWorkbenchPreset", () => {
  it("defaults to running when preferredSports is empty, missing, or unrecognized", () => {
    expect(deriveDefaultHomeWorkbenchPreset(undefined)).toBe("running");
    expect(deriveDefaultHomeWorkbenchPreset(null)).toBe("running");
    expect(deriveDefaultHomeWorkbenchPreset([])).toBe("running");
    expect(deriveDefaultHomeWorkbenchPreset(["", "  "])).toBe("running");
    expect(deriveDefaultHomeWorkbenchPreset(["STRETCHING"])).toBe("running");
    expect(deriveDefaultHomeWorkbenchPreset(["UNKNOWN"])).toBe("running");
    expect(resolveDefaultWorkbenchPreset(undefined)).toBe("running");
  });

  it("maps single sport selection and aliases to the matching preset", () => {
    expect(deriveDefaultHomeWorkbenchPreset(["RUN"])).toBe("running");
    expect(deriveDefaultHomeWorkbenchPreset(["RUNNING"])).toBe("running");
    expect(deriveDefaultHomeWorkbenchPreset(["TRAIL_RUNNING"])).toBe("running");
    expect(deriveDefaultHomeWorkbenchPreset(["RUN", "TRAIL_RUNNING"])).toBe(
      "running",
    );
    expect(deriveDefaultHomeWorkbenchPreset(["CYCLING"])).toBe("cycling");
    expect(deriveDefaultHomeWorkbenchPreset(["RIDE"])).toBe("cycling");
    expect(deriveDefaultHomeWorkbenchPreset(["BIKE"])).toBe("cycling");
    expect(deriveDefaultHomeWorkbenchPreset(["SWIM"])).toBe("swimming");
    expect(deriveDefaultHomeWorkbenchPreset(["SWIMMING"])).toBe("swimming");
    expect(deriveDefaultHomeWorkbenchPreset(["STRENGTH"])).toBe("strength");
    expect(deriveDefaultHomeWorkbenchPreset(["GYM"])).toBe("strength");
    expect(deriveDefaultHomeWorkbenchPreset(["WEIGHT_TRAINING"])).toBe(
      "strength",
    );
    expect(deriveDefaultHomeWorkbenchPreset(["TRIATHLON"])).toBe("triathlon");
    expect(deriveDefaultHomeWorkbenchPreset(["MULTISPORT"])).toBe("triathlon");
  });

  it("maps any multi-sport selection (2 or more distinct sport categories) to triathlon", () => {
    expect(deriveDefaultHomeWorkbenchPreset(["RUN", "CYCLING"])).toBe(
      "triathlon",
    );
    expect(deriveDefaultHomeWorkbenchPreset(["CYCLING", "SWIM"])).toBe(
      "triathlon",
    );
    expect(deriveDefaultHomeWorkbenchPreset(["RUN", "SWIM"])).toBe("triathlon");
    expect(deriveDefaultHomeWorkbenchPreset(["RUN", "STRENGTH"])).toBe(
      "triathlon",
    );
    expect(deriveDefaultHomeWorkbenchPreset(["STRENGTH", "CYCLING"])).toBe(
      "triathlon",
    );
    expect(deriveDefaultHomeWorkbenchPreset(["SWIM", "STRENGTH"])).toBe(
      "triathlon",
    );
    expect(deriveDefaultHomeWorkbenchPreset(["RUN", "CYCLING", "SWIM"])).toBe(
      "triathlon",
    );
    expect(
      deriveDefaultHomeWorkbenchPreset(["SWIM", "STRENGTH", "RUN", "CYCLING"]),
    ).toBe("triathlon");
    expect(
      resolveDefaultWorkbenchPreset(["RUN", "CYCLING"], {
        RUN: 9000,
        CYCLING: 100,
      }),
    ).toBe("triathlon");
  });

  it("handles duplicates, whitespace, and mixed casing cleanly", () => {
    expect(deriveDefaultHomeWorkbenchPreset(["strength", " STRENGTH "])).toBe(
      "strength",
    );
    expect(
      deriveDefaultHomeWorkbenchPreset(["run", "RUN", "cycling"]),
    ).toBe("triathlon");
    expect(
      extractPreferredEnduranceSports(["strength", "run", "SWIM"]),
    ).toEqual(["RUN", "SWIM"]);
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
        { id: "w-weekly-load", type: "preset_weekly_load", span: 2 },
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
        span: 2,
      },
      {
        id: "w-run-best-distance",
        type: "deep_analytics",
        metricKey: "bestDistance",
        sportType: "RUN",
        span: 2,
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
    expect(config.leftSections[1]?.widgets[1]).toMatchObject({
      type: "deep_analytics",
      metricKey: "bestDistance",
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

  it("derives triathlon for multi-sport and strength for single strength when no cloud layout has been saved", () => {
    const multi = parseHomeWorkbenchConfig(null, ["RUN", "CYCLING"], "en");
    expect(multi.presetId).toBe("triathlon");

    const strength = parseHomeWorkbenchConfig(null, ["STRENGTH"], "en");
    expect(strength.presetId).toBe("strength");
  });

  it("enforces 1 (half) or 2 (full) widget spans across catalog and all presets", () => {
    for (const entry of HOME_WORKBENCH_WIDGET_CATALOG) {
      expect([1, 2]).toContain(entry.defaultSpan);
      for (const allowed of entry.allowedSpans) {
        expect([1, 2]).toContain(allowed);
      }
    }

    for (const presetId of HOME_WORKBENCH_PRESET_IDS) {
      const config = buildHomeWorkbenchPreset(presetId, "zh");
      expect(config.version).toBe(2);
      for (const section of config.leftSections) {
        if (section.widgets.length === 1) {
          expect(section.widgets[0]?.span).toBe(2);
        } else {
          for (const widget of section.widgets) {
            expect([1, 2]).toContain(widget.span);
          }
        }
      }
      for (const section of config.rightSections) {
        for (const widget of section.widgets) {
          expect(widget.span).toBe(1);
        }
      }
    }

    // Legacy saved 1-widget section with span 1 renders full width without mutating saved data.
    expect(
      resolveLeftWidgetRenderSpan({
        span: 1,
        sectionSpan: 2,
        widgetCount: 1,
        isEditing: false,
      }),
    ).toBe(2);
    // Legacy saved 3-widget section keeps each half-width widget at span 1 (max 2 per row in sm:grid-cols-2).
    expect(
      resolveLeftWidgetRenderSpan({
        span: 1,
        sectionSpan: 2,
        widgetCount: 3,
        isEditing: false,
      }),
    ).toBe(1);
  });

  it("normalizes arbitrary and legacy saved widget/section spans to 1 or 2", () => {
    // New 2-column scale normalization
    expect(normalizeHomeWidgetSpan(1)).toBe(1);
    expect(normalizeHomeWidgetSpan(2)).toBe(2);
    expect(normalizeHomeWidgetSpan(3)).toBe(2);
    expect(normalizeHomeWidgetSpan(4)).toBe(2);
    expect(normalizeHomeWidgetSpan(0.33)).toBe(1);
    expect(normalizeHomeWidgetSpan(0)).toBe(1);
    expect(normalizeHomeWidgetSpan(-2)).toBe(1);
    expect(normalizeHomeWidgetSpan(Number.NaN)).toBe(1);
    expect(normalizeHomeWidgetSpan(undefined)).toBe(1);

    // Legacy 4-column scale normalization
    expect(normalizeHomeWidgetSpan(4, true)).toBe(2);
    expect(normalizeHomeWidgetSpan(3, true)).toBe(2);
    expect(normalizeHomeWidgetSpan(2, true)).toBe(1);
    expect(normalizeHomeWidgetSpan(1, true)).toBe(1);
    expect(normalizeHomeWidgetSpan(0.5, true)).toBe(1);

    expect(normalizeHomeSectionSpan(1)).toBe(1);
    expect(normalizeHomeSectionSpan(2)).toBe(2);
    expect(normalizeHomeSectionSpan(4)).toBe(2);
    expect(normalizeHomeSectionSpan(2, true)).toBe(1);
    expect(normalizeHomeSectionSpan(4, true)).toBe(2);

    // Saved v1 layout migrates 4->2, 3->2, 2->1, 1->1 and section span 2->1, 4->2.
    const legacyV1 = JSON.stringify({
      version: 1,
      presetId: "cycling",
      leftSections: [
        {
          id: "sec-legacy",
          title: "Legacy",
          span: 4,
          widgets: [
            { id: "w1", type: "health_metric", metricKey: "sleep", span: 4 },
            { id: "w2", type: "activity_chart", metricKey: "duration", span: 2 },
            { id: "w3", type: "activity_chart", metricKey: "climb", span: 1 },
            { id: "w4", type: "activity_chart", metricKey: "power", span: 3 },
          ],
        },
        {
          id: "sec-half",
          title: "Half Section",
          span: 2,
          widgets: [
            { id: "w5", type: "activity_chart", metricKey: "distance", span: 2 },
          ],
        },
      ],
      rightSections: [
        {
          id: "rsec-1",
          title: "State",
          widgets: [
            { id: "rw-ctl", type: "fitness_stat", metricKey: "ctl", span: 4 },
          ],
        },
      ],
    });
    const parsedV1 = parseHomeWorkbenchConfig(legacyV1, ["CYCLING"], "en");
    expect(parsedV1.version).toBe(2);
    expect(parsedV1.leftSections[0]?.span).toBe(2);
    expect(parsedV1.leftSections[0]?.widgets.map((w) => w.span)).toEqual([
      2, 1, 1, 2,
    ]);
    expect(parsedV1.leftSections[1]?.span).toBe(1);
    expect(parsedV1.rightSections[0]?.widgets[0]?.span).toBe(1);

    // Saved v2 layout clamps out-of-range spans (e.g. 3 or 1/3) to nearest 1 or 2.
    const malformedV2 = JSON.stringify({
      version: 2,
      presetId: "running",
      leftSections: [
        {
          id: "sec-v2",
          title: "Custom",
          span: 3,
          widgets: [
            { id: "w1", type: "activity_chart", metricKey: "distance", span: 3 },
            { id: "w2", type: "activity_chart", metricKey: "duration", span: 0.33 },
          ],
        },
      ],
      rightSections: [
        {
          id: "rsec-v2",
          title: "State",
          widgets: [
            { id: "rw-atl", type: "fitness_stat", metricKey: "atl", span: 2 },
          ],
        },
      ],
    });
    const parsedV2 = parseHomeWorkbenchConfig(malformedV2, ["RUN"], "en");
    expect(parsedV2.leftSections[0]?.span).toBe(2);
    expect(parsedV2.leftSections[0]?.widgets.map((w) => w.span)).toEqual([2, 1]);
    expect(parsedV2.rightSections[0]?.widgets[0]?.span).toBe(1);
  });

  it("persists per-preset customizations across preset switches, reloads, legacy migration, and isolated resets", () => {
    const cyclingDefault = buildHomeWorkbenchPreset("cycling", "zh");
    const customizedCycling = saveHomeWorkbenchConfig(
      {
        ...cyclingDefault,
        leftSections: [
          ...cyclingDefault.leftSections,
          {
            id: "sec-cycling-custom",
            title: "我的骑行专项",
            span: 2,
            widgets: [
              {
                id: "w-custom-calories",
                type: "activity_chart",
                metricKey: "calories",
                sportType: "CYCLING",
                span: 2,
              },
            ],
          },
        ],
      },
      "zh",
    );

    expect(isHomeWorkbenchPresetCustomized(customizedCycling, "cycling", "zh")).toBe(true);
    expect(getCustomizedHomeWorkbenchPresetIds(customizedCycling, "zh")).toEqual(["cycling"]);

    // Switching to running loads default running preset without losing cycling snapshot
    const switchedToRunning = switchHomeWorkbenchPreset(
      customizedCycling,
      "running",
      "zh",
    );
    expect(switchedToRunning.presetId).toBe("running");
    expect(
      switchedToRunning.leftSections.some((s) => s.id === "sec-cycling-custom"),
    ).toBe(false);
    expect(
      isHomeWorkbenchPresetCustomized(switchedToRunning, "running", "zh"),
    ).toBe(false);
    expect(
      isHomeWorkbenchPresetCustomized(switchedToRunning, "cycling", "zh"),
    ).toBe(true);

    // Customize running preset too
    const customizedRunning = saveHomeWorkbenchConfig(
      {
        ...switchedToRunning,
        rightSections: [
          ...switchedToRunning.rightSections,
          {
            id: "rsec-run-extra",
            title: "跑步附加",
            widgets: [
              {
                id: "rw-run-steps",
                type: "health_metric",
                metricKey: "steps",
                span: 1,
              },
            ],
          },
        ],
      },
      "zh",
    );
    expect(getCustomizedHomeWorkbenchPresetIds(customizedRunning, "zh")).toEqual([
      "running",
      "cycling",
    ]);

    // Serialize + reload via parseHomeWorkbenchConfig
    const reloaded = parseHomeWorkbenchConfig(
      JSON.stringify(customizedRunning),
      ["RUN"],
      "zh",
    );
    expect(reloaded.presetId).toBe("running");
    expect(reloaded.rightSections.some((s) => s.id === "rsec-run-extra")).toBe(true);

    // Switch back to cycling -> restores user's customized cycling layout
    const backToCycling = switchHomeWorkbenchPreset(reloaded, "cycling", "zh");
    expect(backToCycling.presetId).toBe("cycling");
    expect(
      backToCycling.leftSections.some((s) => s.id === "sec-cycling-custom"),
    ).toBe(true);

    // Resetting cycling restores cycling factory default without touching running customization
    const resetCycling = resetHomeWorkbenchPreset(backToCycling, "cycling", "zh");
    expect(resetCycling.presetId).toBe("cycling");
    expect(
      resetCycling.leftSections.some((s) => s.id === "sec-cycling-custom"),
    ).toBe(false);
    expect(isHomeWorkbenchPresetCustomized(resetCycling, "cycling", "zh")).toBe(false);
    expect(isHomeWorkbenchPresetCustomized(resetCycling, "running", "zh")).toBe(true);

    const backToRunning = switchHomeWorkbenchPreset(resetCycling, "running", "zh");
    expect(
      backToRunning.rightSections.some((s) => s.id === "rsec-run-extra"),
    ).toBe(true);

    // Legacy single-layout JSON (without presetLayouts) migrates active customized preset cleanly
    const legacySingleJson = JSON.stringify({
      version: 2,
      presetId: "cycling",
      leftSections: customizedCycling.leftSections,
      rightSections: customizedCycling.rightSections,
    });
    const migrated = parseHomeWorkbenchConfig(legacySingleJson, ["RUN"], "en");
    expect(migrated.presetId).toBe("cycling");
    expect(isHomeWorkbenchPresetCustomized(migrated, "cycling", "en")).toBe(true);
    const migratedThenRun = switchHomeWorkbenchPreset(migrated, "running", "en");
    const migratedBackCycle = switchHomeWorkbenchPreset(
      migratedThenRun,
      "cycling",
      "en",
    );
    expect(
      migratedBackCycle.leftSections.some((s) => s.id === "sec-cycling-custom"),
    ).toBe(true);
  });

  it("exposes general and sport-specific heart rate zone options in the widget catalog", () => {
    const hrEntries = HOME_WORKBENCH_WIDGET_CATALOG.filter(
      (entry) =>
        entry.type === "sport_zones" && entry.metricKey.startsWith("hrZones"),
    );
    expect(
      hrEntries.map((entry) => [
        entry.metricKey,
        entry.sportType,
        entry.relevantSports,
      ]),
    ).toEqual([
      ["hrZones", "all", ["HEALTH"]],
      ["hrZonesRun", "RUN", ["RUN"]],
      ["hrZonesCycling", "CYCLING", ["CYCLING"]],
      ["hrZonesSwim", "SWIM", ["SWIM"]],
    ]);
  });

  it("splits speed and weekSpeed into explicit RUN, CYCLING, and SWIM catalog entries without unscoped all entries", () => {
    const speedEntries = HOME_WORKBENCH_WIDGET_CATALOG.filter(
      (entry) => entry.type === "activity_chart" && entry.metricKey === "speed",
    );
    expect(
      speedEntries.map((entry) => [
        entry.sportType,
        entry.relevantSports,
        Boolean(entry.supportsSportFilter),
      ]),
    ).toEqual([
      ["RUN", ["RUN"], false],
      ["CYCLING", ["CYCLING"], false],
      ["SWIM", ["SWIM"], false],
    ]);

    const weeklySpeedEntries = HOME_WORKBENCH_WIDGET_CATALOG.filter(
      (entry) => entry.type === "fitness_stat" && entry.metricKey === "weekSpeed",
    );
    expect(
      weeklySpeedEntries.map((entry) => [
        entry.sportType,
        entry.relevantSports,
        Boolean(entry.supportsSportFilter),
      ]),
    ).toEqual([
      ["RUN", ["RUN"], false],
      ["CYCLING", ["CYCLING"], false],
      ["SWIM", ["SWIM"], false],
    ]);
  });

  it("HOME-04: preserves explicit empty rightSections: [] across save, reload, and preset switching while falling back on missing/corrupted rightSections", () => {
    for (const presetId of HOME_WORKBENCH_PRESET_IDS) {
      const base = buildHomeWorkbenchPreset(presetId, "zh");
      const cleared = saveHomeWorkbenchConfig(
        { ...base, rightSections: [] },
        "zh",
      );
      const reloaded = parseHomeWorkbenchConfig(
        JSON.stringify(cleared),
        null,
        "zh",
      );
      expect(reloaded.rightSections).toEqual([]);

      // Switch to another preset, save/reload, then switch back — empty rightSections must survive!
      const otherPreset = presetId === "cycling" ? "running" : "cycling";
      const switched = switchHomeWorkbenchPreset(reloaded, otherPreset, "zh");
      const reloadedOther = parseHomeWorkbenchConfig(
        JSON.stringify(saveHomeWorkbenchConfig(switched, "zh")),
        null,
        "zh",
      );
      const switchedBack = switchHomeWorkbenchPreset(
        reloadedOther,
        presetId,
        "zh",
      );
      expect(switchedBack.rightSections).toEqual([]);
    }

    // Missing rightSections or corrupted non-empty array still falls back safely
    const base = buildHomeWorkbenchPreset("running", "zh");
    const missingRight = parseHomeWorkbenchConfig(
      JSON.stringify({
        version: 2,
        presetId: "running",
        leftSections: base.leftSections,
      }),
      null,
      "zh",
    );
    expect(missingRight.rightSections.length).toBeGreaterThan(0);

    const corruptedRight = parseHomeWorkbenchConfig(
      JSON.stringify({
        version: 2,
        presetId: "running",
        leftSections: base.leftSections,
        rightSections: [{ broken: true }],
      }),
      null,
      "zh",
    );
    expect(corruptedRight.rightSections.length).toBeGreaterThan(0);
  });

  it("configures powerProfile defaultSpan as 2 and registers RUN/SWIM bestDistance with legacy layout compatibility", () => {
    const powerProfileEntry = HOME_WORKBENCH_WIDGET_CATALOG.find(
      (entry) => entry.type === "deep_analytics" && entry.metricKey === "powerProfile",
    );
    expect(powerProfileEntry).toMatchObject({
      defaultSpan: 2,
      allowedSpans: [1, 2],
    });

    const bestDistanceEntries = HOME_WORKBENCH_WIDGET_CATALOG.filter(
      (entry) => entry.type === "deep_analytics" && entry.metricKey === "bestDistance",
    );
    expect(bestDistanceEntries).toEqual([
      expect.objectContaining({
        type: "deep_analytics",
        metricKey: "bestDistance",
        sportType: "RUN",
        defaultSpan: 1,
        allowedSpans: [1, 2],
        columns: ["left", "right"],
      }),
      expect.objectContaining({
        type: "deep_analytics",
        metricKey: "bestDistance",
        sportType: "SWIM",
        defaultSpan: 1,
        allowedSpans: [1, 2],
        columns: ["left", "right"],
      }),
    ]);

    // Legacy saved layout without bestDistance and with powerProfile span 1 deserializes cleanly
    const legacySaved = JSON.stringify({
      version: 2,
      presetId: "cycling",
      leftSections: [
        {
          id: "sec-weekly-load",
          title: "",
          lockedPreset: "weekly_load",
          widgets: [{ id: "w-weekly-load", type: "preset_weekly_load", span: 2 }],
        },
        {
          id: "sec-bike-power",
          titleKey: "powerAbility",
          title: "功率能力",
          widgets: [
            { id: "w-bike-power-profile", type: "deep_analytics", metricKey: "powerProfile", sportType: "CYCLING", span: 1 },
          ],
        },
      ],
      rightSections: [
        {
          id: "rsec-best-distance",
          title: "最佳距离",
          widgets: [
            { id: "rw-run-pr", type: "deep_analytics", metricKey: "bestDistance", sportType: "RUN", span: 1 },
          ],
        },
      ],
    });
    const parsed = parseHomeWorkbenchConfig(legacySaved, ["CYCLING"], "zh");
    expect(parsed.leftSections[1]?.widgets[0]).toMatchObject({
      metricKey: "powerProfile",
      span: 1,
    });
    expect(parsed.rightSections[0]?.widgets[0]).toMatchObject({
      type: "deep_analytics",
      metricKey: "bestDistance",
      sportType: "RUN",
      span: 1,
    });
  });
});

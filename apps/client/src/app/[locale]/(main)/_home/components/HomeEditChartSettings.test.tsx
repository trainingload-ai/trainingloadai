import { describe, expect, it } from "vitest";
import type { HomeWidgetItem } from "@shared/home-workbench";
import { editChartOptions } from "./home-chart-options";

function options(type: HomeWidgetItem["type"], metricKey: string, column: "left" | "right" = "left") {
  return editChartOptions({ id: "one", type, metricKey, sportType: "SWIM", span: 1 }, column);
}

describe("overview editor settings", () => {
  it("keeps the same single-widget sources as the chart's long-press menu", () => {
    expect(options("activity_chart", "duration")).toEqual({
      metric: "duration", compare: false, choices: ["duration", "distance", "count", "calories"],
    });
    expect(options("sport_zones", "paceZonesSwim")?.choices).toEqual(["hrZonesSwim", "paceZonesSwim"]);
    expect(options("activity_chart", "duration", "right")?.choices).toEqual(["duration"]);
    expect(options("strength_summary", "totalSets")?.compare).toBe(true);
    expect(options("fitness_stat", "weekDistance", "right")?.metric).toBe("distance");
  });
  it("omits unsupported shortcuts and never exposes a global source", () => {
    expect(options("health_metric", "sleep")).toBeUndefined();
    expect(options("health_metric", "hrv", "right")).toBeUndefined();
    expect(options("fitness_stat", "ctl", "right")).toBeUndefined();
    expect(options("fitness_stat", "weekPressure", "right")).toBeUndefined();
    expect(options("preset_weekly_load", "weekly_load")).toBeUndefined();
  });
});

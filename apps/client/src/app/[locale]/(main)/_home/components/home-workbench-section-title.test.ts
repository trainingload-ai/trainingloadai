import { describe, expect, it } from "vitest";
import {
  normalizeHomeSectionTitle,
  parseHomeWorkbenchConfig,
} from "@shared/home-workbench";

describe("normalizeHomeSectionTitle", () => {
  it("simplifies legacy verbose Deep Analytics titles in saved layouts", () => {
    expect(
      normalizeHomeSectionTitle(
        "深度分析（PMC / 功率曲线 / 功率画像 / 配速曲线 / 心率曲线）",
      ),
    ).toBe("深度分析");
    expect(normalizeHomeSectionTitle("深度分析（曲线 / 画像 / PMC）")).toBe(
      "深度分析",
    );
    expect(
      normalizeHomeSectionTitle("Deep Analytics (PMC / Power / Pace / HR)"),
    ).toBe("Deep Analytics");
    expect(normalizeHomeSectionTitle("深度分析")).toBe("深度分析");
    expect(normalizeHomeSectionTitle("跑步指标")).toBe("跑步指标");
  });

  it("normalizes legacy analytics section titles during parseHomeWorkbenchConfig", () => {
    const raw = JSON.stringify({
      version: 1,
      presetId: "triathlon",
      leftSections: [
        {
          id: "sec-analytics",
          title: "深度分析（PMC / 功率曲线 / 功率画像 / 配速曲线 / 心率曲线）",
          widgets: [{ id: "w-pmc", type: "deep_analytics", metricKey: "pmcCombined", span: 4 }],
        },
      ],
      rightSections: [],
    });

    const parsed = parseHomeWorkbenchConfig(raw, ["RUN"], "zh");
    expect(parsed.leftSections[0]?.title).toBe("深度分析");
  });
});

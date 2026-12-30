import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { formatElapsedSeconds, formatter } from "@/lib/utils";
import {
  PureZoneDistributionList,
  resolvePrimaryZoneKey,
  type PureZoneRow,
} from "./PureZoneDistributionList";

vi.mock("@/hooks/useChartPalette", () => ({
  useChartPalette: () => ({
    colors: {
      fitness: "var(--chart-1)",
      optimal: "var(--chart-2)",
      warning: "var(--chart-3)",
      danger: "var(--chart-4)",
      power: "var(--chart-5)",
    },
  }),
}));

describe("formatElapsedSeconds and elTimeS formatter", () => {
  it("formats durations under and over one hour without dropping hours", () => {
    expect(formatElapsedSeconds(0)).toBe("00:00");
    expect(formatElapsedSeconds(171)).toBe("02:51");
    expect(formatElapsedSeconds(2929)).toBe("48:49");
    expect(formatElapsedSeconds(3599)).toBe("59:59");
    expect(formatElapsedSeconds(3600)).toBe("1:00:00");
    expect(formatElapsedSeconds(5258)).toBe("1:27:38");
    expect(formatElapsedSeconds(10127)).toBe("2:48:47");
    expect(formatElapsedSeconds(90061)).toBe("25:01:01");

    expect(formatter("elTimeS", 5258)).toBe("1:27:38");
    expect(formatter("elTime", 5258 * 1000)).toBe("1:27:38");
  });
});

describe("resolvePrimaryZoneKey and PureZoneDistributionList", () => {
  const baseRows: PureZoneRow[] = [
    { key: "z1", name: "Z1", rangeLabel: "96–115 bpm", durationSec: 0, percent: 0 },
    { key: "z2", name: "Z2", rangeLabel: "116–134 bpm", durationSec: 2929, percent: 28.9 },
    { key: "z3", name: "Z3", rangeLabel: "135–154 bpm", durationSec: 5258, percent: 51.9 },
    { key: "z4", name: "Z4", rangeLabel: "155–173 bpm", durationSec: 1769, percent: 17.5 },
    { key: "z5", name: "Z5", rangeLabel: "174–250 bpm", durationSec: 171, percent: 1.7 },
  ];

  it("identifies the unique highest-percentage zone and skips ties or all-zero rows", () => {
    expect(resolvePrimaryZoneKey(baseRows)).toBe("z3");
    expect(
      resolvePrimaryZoneKey([
        { key: "z1", name: "Z1", rangeLabel: "", percent: 50 },
        { key: "z2", name: "Z2", rangeLabel: "", percent: 50 },
      ]),
    ).toBeNull();
    expect(
      resolvePrimaryZoneKey([
        { key: "z1", name: "Z1", rangeLabel: "", percent: 0 },
        { key: "z2", name: "Z2", rangeLabel: "", percent: 0 },
      ]),
    ).toBeNull();
  });

  it("highlights the dominant zone row and renders hour-bearing durations intact", () => {
    const { container } = render(
      <PureZoneDistributionList
        mode="distribution"
        rows={baseRows}
        labels={{
          zone: "区间",
          distribution: "占比分布",
          time: "时长",
          range: "范围",
        }}
      />,
    );

    const highlighted = container.querySelectorAll('[data-primary-zone="true"]');
    expect(highlighted).toHaveLength(1);
    expect(highlighted[0]).toHaveTextContent("Z3");
    expect(highlighted[0]).toHaveTextContent("1:27:38");
    expect(screen.getByText("48:49")).toBeVisible();
    expect(screen.getByText("02:51")).toBeVisible();
  });

  it("renders the supplied breakdown without interpreting the display order", () => {
    render(
      <PureZoneDistributionList
        mode="distribution"
        density="embedded"
        rows={baseRows}
        intensity={{ low: 8187, mid: 1769, high: 171, basis: null }}
        polarizationLabels={{
          estimated: "估算",
          variable: "按活动阈值",
          title: "强度极化分布",
          low: "低强度",
          mid: "中强度",
          high: "高强度",
        }}
        labels={{
          zone: "区间",
          distribution: "占比分布",
          time: "时长",
          range: "范围",
        }}
      />,
    );

    const strip = screen.getByTestId("zone-polarization-strip");
    expect(strip).toBeInTheDocument();
    expect(strip).toHaveTextContent("按活动阈值");
    expect(strip).toHaveTextContent("低强度81%");
    expect(strip).toHaveTextContent("中强度17%");
    expect(strip).toHaveTextContent("高强度2%");
    expect(strip).not.toHaveTextContent("Z1");
  });
});

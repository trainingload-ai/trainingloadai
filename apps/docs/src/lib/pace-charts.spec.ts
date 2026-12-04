import { describe, expect, it } from "vitest";
import { buildRaceChartRows, PACE_CHART_CONFIGS } from "./pace-charts";

describe("pace charts data", () => {
  it("builds half marathon rows from 1:10:00 to 3:15:00 with accurate 2:00:00 pace", () => {
    const rows = buildRaceChartRows("half-marathon");
    expect(rows).toHaveLength(26);
    expect(rows[0].finishTime).toBe("1:10:00");
    expect(rows.at(-1)?.finishTime).toBe("3:15:00");

    const sub2 = rows.find((r) => r.finishTime === "2:00:00")!;
    expect(sub2.pacePerKm).toBe("5:41");
    expect(sub2.pacePerMile).toBe("9:09");
    expect(sub2.isHighlight).toBe(true);
    expect(sub2.badge).toBe("Sub-2:00");
  });

  it("builds marathon rows from 2:30:00 to 5:45:00 with accurate Sub-3 and Sub-4 paces", () => {
    const rows = buildRaceChartRows("marathon");
    expect(rows).toHaveLength(40);
    expect(rows[0].finishTime).toBe("2:30:00");
    expect(rows.at(-1)?.finishTime).toBe("5:45:00");

    const sub3 = rows.find((r) => r.finishTime === "3:00:00")!;
    expect(sub3.pacePerKm).toBe("4:16");
    expect(sub3.pacePerMile).toBe("6:52");
    expect(sub3.splits[1]).toBe("1:30:00"); // halfway

    const sub4 = rows.find((r) => r.finishTime === "4:00:00")!;
    expect(sub4.pacePerKm).toBe("5:41");
    expect(sub4.pacePerMile).toBe("9:09");
    expect(sub4.splits[1]).toBe("2:00:00"); // halfway
  });

  it("builds 5K and 10K chart rows with accurate Sub-25 and 45:00 paces", () => {
    const fiveK = buildRaceChartRows("5k");
    expect(fiveK).toHaveLength(32);
    expect(fiveK[0].finishTime).toBe("14:00");
    expect(fiveK.at(-1)?.finishTime).toBe("45:00");
    expect(fiveK.find((r) => r.finishTime === "25:00")).toMatchObject({
      pacePerKm: "5:00",
      pacePerMile: "8:03",
      badge: "Sub-25",
    });

    const tenK = buildRaceChartRows("10k");
    expect(tenK.find((r) => r.finishTime === "45:00")).toMatchObject({
      pacePerKm: "4:30",
      pacePerMile: "7:15",
      badge: "45:00",
    });
    expect(tenK.find((r) => r.finishTime === "1:00:00")).toMatchObject({
      pacePerKm: "6:00",
      pacePerMile: "9:39",
      badge: "Sub-60",
    });
  });

  it("keeps metadata titles and descriptions within SEO display unit targets", () => {
    for (const cfg of Object.values(PACE_CHART_CONFIGS)) {
      expect(cfg.metadata.title.length).toBeGreaterThanOrEqual(50);
      expect(cfg.metadata.title.length).toBeLessThanOrEqual(60);
      expect(cfg.metadata.description.length).toBeGreaterThanOrEqual(150);
      expect(cfg.metadata.description.length).toBeLessThanOrEqual(160);
    }
  });
});

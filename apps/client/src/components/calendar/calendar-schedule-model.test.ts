import { describe, expect, it } from "vitest";
import type { CompetitionEvent } from "@/api/competition-events";
import {
  COMPETITION_GRADES,
  competitionImportanceGrade,
  competitionScheduleInput,
  scheduleDateCount,
  scheduleDates,
  scheduleMarkerNote,
} from "./calendar-schedule-model";

describe("shared calendar schedule values", () => {
  it("maps A through D from highest to lowest without changing stored importance", () => {
    expect(
      COMPETITION_GRADES.map((option) => [option.grade, option.importance]),
    ).toEqual([
      ["A", "CRITICAL"],
      ["B", "HIGH"],
      ["C", "MEDIUM"],
      ["D", "LOW"],
    ]);
    expect(competitionImportanceGrade("HIGH")).toBe("B");
  });

  it("uses inclusive day ranges, including leap days, and rejects reversed or invalid dates", () => {
    expect(scheduleDates("2028-02-28", "2028-03-01")).toEqual([
      "2028-02-28",
      "2028-02-29",
      "2028-03-01",
    ]);
    expect(scheduleDateCount("2026-02-29", "2026-03-01")).toBeNull();
    expect(scheduleDates("2026-12-09", "2026-12-07")).toEqual([]);
    expect(scheduleDates("2026-01-01", "2026-12-31")).toEqual([]);
    expect(scheduleDateCount("2026-01-01", "2026-12-31")).toBe(365);
  });

  it("preserves a marker title when it also has a description", () => {
    expect(scheduleMarkerNote("休息日", "拉伸和放松", "休息日")).toBe(
      "休息日\n拉伸和放松",
    );
    expect(scheduleMarkerNote("休息日", "", "休息日")).toBeNull();
  });

  it("creates a day-level event and preserves hidden legacy fields when editing", () => {
    const form = {
      title: " Spring race ",
      startDate: "2026-12-08",
      endDate: "2026-12-08",
      sportType: "RUN" as const,
      importance: "CRITICAL" as const,
      description: " Notes ",
    };
    expect(competitionScheduleInput(form, null)).toMatchObject({
      title: "Spring race",
      endDate: null,
      startTimeMinute: null,
      importance: "CRITICAL",
      notes: "Notes",
      goalType: "FINISH",
    });
    const existing = {
      sportType: "RUN",
      sportDefinitionCode: "ROAD_RUNNING",
      distanceMeters: 42195,
      location: "Existing location",
      goalType: "TARGET_TIME",
      targetTimeSeconds: 14400,
      startTimeMinute: 480,
      timezone: "Asia/Shanghai",
    } as CompetitionEvent;
    expect(competitionScheduleInput(form, existing)).toMatchObject({
      distanceMeters: 42195,
      location: "Existing location",
      goalType: "TARGET_TIME",
      targetTimeSeconds: 14400,
      sportDefinitionCode: "ROAD_RUNNING",
    });
    expect(
      competitionScheduleInput({ ...form, sportType: "CYCLING" }, existing)
        .sportDefinitionCode,
    ).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import type { CompetitionEvent } from "@/api/competition-events";
import {
  extractAthleteMemorySummary,
  selectPrimaryUpcomingCompetition,
} from "./training-goals-summary";

function makeCompetition(
  id: string,
  startDate: string,
  overrides: Partial<CompetitionEvent> = {},
): CompetitionEvent {
  return {
    id,
    title: id,
    sportType: "RUN",
    sportDefinitionCode: null,
    sportDefinition: null,
    distanceMeters: 42195,
    startDate,
    endDate: null,
    startTimeMinute: null,
    timezone: null,
    importance: "HIGH",
    goalType: "TARGET_TIME",
    targetTimeSeconds: 11700,
    location: null,
    notes: null,
    status: "PLANNED",
    source: "MANUAL",
    version: 1,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

describe("extractAthleteMemorySummary", () => {
  it("extracts up to 3 long-term goal and constraint bullets", () => {
    const md = `# Athlete Memory

## Training background
- Running for 5 years

## Current goals
- **Wuxi Marathon** sub-3:15
- Build half-marathon threshold

## Preferences and regular constraints
- Weekday sessions capped at 60 min
- Saturday fixed family rest day

## Recent context
- Slept 6h yesterday
`;
    expect(extractAthleteMemorySummary(md, 3)).toEqual([
      "Wuxi Marathon sub-3:15",
      "Weekday sessions capped at 60 min",
      "Saturday fixed family rest day",
    ]);
  });

  it("strips machine metadata and excludes temporary valid-until entries", () => {
    const md = `# Athlete memory
## Current goals
- Sub-3:15 at Wuxi Marathon (reported 2026-12-09T03:16:51Z)
- Recover from mild calf tightness (reported 2026-12-09T03:16:51Z) (valid until 2026-12-19T03:16:51Z)
## Preferences and regular constraints
- Max 60 min on weekdays [source: onboarding]
- Temporary travel schedule (review after 2026-12-20)
`;
    expect(extractAthleteMemorySummary(md, 3)).toEqual([
      "Sub-3:15 at Wuxi Marathon",
      "Max 60 min on weekdays",
    ]);
  });
});

describe("selectPrimaryUpcomingCompetition", () => {
  it("picks highest-importance upcoming PLANNED competition", () => {
    const events = [
      makeCompetition("past-a", "2026-11-10", { importance: "CRITICAL" }),
      makeCompetition("cancelled-a", "2027-01-10", {
        importance: "CRITICAL",
        status: "CANCELLED",
      }),
      makeCompetition("soon-b", "2027-01-20", { importance: "HIGH" }),
      makeCompetition("wuxi-a", "2027-03-21", { importance: "CRITICAL" }),
    ];
    const primary = selectPrimaryUpcomingCompetition(events, "2026-12-11");
    expect(primary?.event.id).toBe("wuxi-a");
    expect(primary?.countdownDays).toBe(100);
  });
});

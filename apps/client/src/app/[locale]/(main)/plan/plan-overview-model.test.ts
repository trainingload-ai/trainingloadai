import { describe, expect, it } from "vitest";
import type { CalendarWorkingDraft } from "@shared/plan-calendar-draft";
import type { CompetitionEvent } from "@/api/competition-events";
import type { PlanWorkout } from "@/api/plans";
import {
  buildPastWeeksSummaries,
  buildTwoWeekPlanModel,
  extractAthleteMemorySummary,
  selectPrimaryUpcomingCompetition,
} from "./plan-overview-model";

function makeWorkout(
  id: string,
  scheduledDate: string,
  overrides: Partial<PlanWorkout> = {},
): PlanWorkout {
  return {
    id,
    planId: "plan-1",
    dayOffset: 0,
    weekIndex: 1,
    dayIndex: 1,
    sessionIndex: 1,
    scheduledDate,
    name: id,
    text: id,
    notes: null,
    sportType: "RUN",
    structureKind: "FREEFORM",
    dslVersion: 1,
    structure: { kind: "FREEFORM", version: 1, text: id },
    summary: { kind: "FREEFORM", durationSeconds: 2700, hardSession: null },
    status: "PLANNED",
    estimatedLoad: 50,
    links: [],
    ...overrides,
  };
}

function makeCompetition(
  id: string,
  startDate: string,
  importance: CompetitionEvent["importance"],
  status: CompetitionEvent["status"] = "PLANNED",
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
    importance,
    goalType: "TARGET_TIME",
    targetTimeSeconds: 11700,
    location: null,
    notes: null,
    status,
    source: "MANUAL",
    version: 1,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
  };
}

describe("extractAthleteMemorySummary", () => {
  it("extracts up to 3 balanced bullets from Current goals and Preferences and regular constraints", () => {
    const markdown = `# Athlete memory

## Training background
- Running for 4 years

## Current goals
- **Wuxi Marathon** sub-3:15, 55-65 km/week (source: chat)
- Keep injury-free through winter

## Preferences and regular constraints
- Tue/Thu morning runs <= 60 min
- Saturday is fixed family rest day
- Wednesday optional 25m strength
`;

    expect(extractAthleteMemorySummary(markdown)).toEqual([
      "Wuxi Marathon sub-3:15, 55-65 km/week",
      "Tue/Thu morning runs <= 60 min",
      "Saturday is fixed family rest day",
    ]);
  });

  it("strips reported timestamps and filters out temporary valid-until memories", () => {
    const markdown = `# Athlete memory

## Current goals
- Business trip in Beijing next week (reported 2026-12-09T03:16:51Z) (valid until 2026-12-19T03:16:51Z)
- Run a sub-3:15 marathon in spring (reported 2026-12-09T03:16:51Z)

## Preferences and regular constraints
- Left calf slightly tight (review after 2026-12-15T00:00:00Z)
- Keep Saturday as a fixed family rest day (reported 2026-12-01T08:00:00Z) (2026-12-01)
- Prefer morning runs under 60 min on weekdays [source: chat]

## Recent context
- Slept 7.5h last night
`;

    expect(extractAthleteMemorySummary(markdown)).toEqual([
      "Run a sub-3:15 marathon in spring",
      "Keep Saturday as a fixed family rest day",
      "Prefer morning runs under 60 min on weekdays",
    ]);
  });

  it("supports Chinese headings and returns empty array when nothing matches", () => {
    const zhDoc = `## 当前目标
- 备战无锡全马 3:15
## 偏好与约束
- 周六固定休息`;
    expect(extractAthleteMemorySummary(zhDoc)).toEqual([
      "备战无锡全马 3:15",
      "周六固定休息",
    ]);
    expect(extractAthleteMemorySummary("# Empty\n## Recent context\n- Feeling fine")).toEqual([]);
    expect(extractAthleteMemorySummary("")).toEqual([]);
  });
});

describe("selectPrimaryUpcomingCompetition", () => {
  it("picks highest importance first and earliest date on ties", () => {
    const picked = selectPrimaryUpcomingCompetition(
      [
        makeCompetition("past-a", "2026-12-01", "CRITICAL"),
        makeCompetition("cancelled-a", "2026-12-20", "CRITICAL", "CANCELLED"),
        makeCompetition("b-race", "2027-01-10", "HIGH"),
        makeCompetition("a-race-later", "2027-05-01", "CRITICAL"),
        makeCompetition("a-race-sooner", "2027-03-21", "CRITICAL"),
      ],
      "2026-12-11",
    );

    expect(picked?.event.id).toBe("a-race-sooner");
    expect(picked?.countdownDays).toBe(100);
  });
});

describe("buildTwoWeekPlanModel", () => {
  it("computes scheduledThrough from >= today workouts and merges trailing unscheduled days", () => {
    const workouts: PlanWorkout[] = [
      makeWorkout("mon", "2026-12-07", {
        status: "DONE",
        links: [
          {
            id: "l-1",
            planId: "plan-1",
            planWorkoutId: "mon",
            activityId: 101,
            source: "AUTO",
            role: "PRIMARY",
            linkedAt: "2026-12-07T08:00:00Z",
            unlinkedAt: null,
            actualLoad: 52,
          },
        ],
      }),
      makeWorkout("fri-today", "2026-12-11"),
      makeWorkout("next-thu", "2026-12-17"),
    ];

    const model = buildTwoWeekPlanModel({
      workouts,
      todayKey: "2026-12-11",
    });

    expect(model.scheduledThrough).toBe("2026-12-17");
    expect(model.thisWeek.unscheduledDateKeys).toEqual([]);
    expect(model.nextWeek.unscheduledDateKeys).toEqual([
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
    expect(model.nextWeek.segments).toHaveLength(5);
    expect(model.nextWeek.segments[4]).toEqual({
      kind: "unscheduled",
      dateKeys: ["2026-12-18", "2026-12-19", "2026-12-20"],
      span: 3,
    });
  });

  it("projects read-only PlanCalendarDraft edits and conflict counts onto target days", () => {
    const existing = makeWorkout("tue-next", "2026-12-15");
    const addedPreview = makeWorkout("cand-1", "2026-12-12", {
      name: "Foot mobility",
      sportType: "STRETCHING",
      estimatedLoad: 8,
    });
    const draft: CalendarWorkingDraft = {
      id: "draft-1",
      planId: "plan-1",
      title: "Draft",
      revision: 1,
      stage: "READY",
      edits: [
        {
          kind: "ADD",
          candidateKey: "cand-1",
          targetDate: "2026-12-12",
          workout: {
            name: "Foot mobility",
            sportType: "STRETCHING",
            definition: {
              kind: "FREEFORM",
              version: 1,
              source: "TEXT",
              text: "15m mobility",
            },
          },
        },
      ],
      workouts: {},
      afterWorkouts: { "cand-1": addedPreview },
      calendarContext: {
        markers: [],
        competitions: [],
        conflicts: [{ date: "2026-12-12", kind: "REST" }],
      },
      progress: { completed: 1, total: 1 },
      updatedAt: "2026-12-11T08:00:00Z",
    };

    const model = buildTwoWeekPlanModel({
      workouts: [existing],
      todayKey: "2026-12-11",
      pendingDrafts: [draft],
      pendingEntityProposalCount: 1,
    });

    expect(model.pending).toEqual({
      totalChanges: 2,
      scheduleEditCount: 1,
      entityProposalCount: 1,
      conflictCount: 1,
    });
    const sat = model.thisWeek.days.find((d) => d.dateKey === "2026-12-12");
    expect(sat?.pendingItems).toHaveLength(1);
    expect(sat?.pendingItems[0]).toMatchObject({
      kind: "ADD",
      name: "Foot mobility",
      conflictKind: "REST",
    });
  });
});

describe("buildPastWeeksSummaries", () => {
  it("groups past weeks newest-first with linked-only completion and load", () => {
    const workouts: PlanWorkout[] = [
      makeWorkout("w-prev-1", "2026-12-01", {
        status: "DONE",
        estimatedLoad: 60,
        links: [
          {
            id: "l-1",
            planId: "plan-1",
            planWorkoutId: "w-prev-1",
            activityId: 1,
            source: "AUTO",
            role: "PRIMARY",
            linkedAt: "2026-12-01T08:00:00Z",
            unlinkedAt: null,
            actualLoad: 65,
          },
        ],
      }),
      makeWorkout("w-prev-2", "2026-12-03", {
        status: "DONE", // unlinked DONE -> must not count as completed!
        estimatedLoad: 40,
        links: [],
      }),
      makeWorkout("w-this", "2026-12-08", { status: "DONE", estimatedLoad: 50 }),
    ];

    const past = buildPastWeeksSummaries({
      workouts,
      thisWeekStart: "2026-12-07",
    });

    expect(past).toHaveLength(1);
    expect(past[0]).toMatchObject({
      weekStart: "2026-11-30",
      weekEnd: "2026-12-06",
      plannedCount: 2,
      completedCount: 1,
      completionRate: 50,
      plannedLoad: 100,
      actualLoad: 65,
    });
    expect(past[0].days).toHaveLength(7);
    expect(
      past[0].days.find((d) => d.dateKey === "2026-12-01")?.workouts,
    ).toHaveLength(1);
    expect(
      past[0].days.find((d) => d.dateKey === "2026-12-02")?.workouts,
    ).toHaveLength(0);
    expect(
      past[0].days.find((d) => d.dateKey === "2026-12-03")?.workouts,
    ).toHaveLength(1);
  });
});

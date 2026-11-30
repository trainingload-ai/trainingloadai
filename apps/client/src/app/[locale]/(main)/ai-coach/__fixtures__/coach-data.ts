import dayjs from "dayjs";
import type { PlanWorkout } from "@/api/plans";
import type { TrainingVisualizationV1 } from "@shared/training-visualization";
import type { CoachHealthVisualization } from "@shared/ai-coach-schema";

const previewStart = "2026-11-30";

export const workoutFixtures: PlanWorkout[] = Array.from(
  { length: 36 },
  (_, index) => {
    const week = Math.floor(index / 3);
    const day = [2, 3, 5][index % 3];
    const minutes = [30, 35, 45][index % 3] + week;
    const blocks = [
      { type: "warmup", steps: [{ duration: 300, power: 0.5 }] },
      { type: "work", steps: [{ duration: (minutes - 10) * 60, power: 0.65 }] },
      { type: "cooldown", steps: [{ duration: 300, power: 0.45 }] },
    ];
    return {
      id: `preview-workout-${index + 1}`,
      planId: "preview-plan",
      revision: 1,
      weekIndex: week + 1,
      dayIndex: day + 1,
      dayOffset: week * 7 + day,
      sessionIndex: 1,
      scheduledDate: dayjs(previewStart)
        .add(week * 7 + day, "day")
        .format("YYYY-MM-DD"),
      name: ["轻松跑 · 有氧基础", "轻松骑 · 恢复训练", "长距离轻松跑"][
        index % 3
      ],
      notes: `热身 5 分钟，主训练保持轻松强度，最后放松 5 分钟。总时长 ${minutes} 分钟。`,
      text: `warmup 5m\nwork ${minutes - 10}m\ncooldown 5m`,
      sportType: index % 3 === 1 ? "CYCLING" : "RUN",
      structureKind: "ENDURANCE",
      dslVersion: 1,
      structure: { kind: "ENDURANCE", version: 1, blocks },
      blocks,
      summary: {
        kind: "ENDURANCE",
        durationSeconds: minutes * 60,
        hardSession: false,
      },
      estimatedLoad: minutes * 0.75,
      status: "PLANNED",
      capabilities: { edit: true, delete: true, postpone: true, skip: true },
    } as PlanWorkout;
  },
);

export const trainingChartFixture: TrainingVisualizationV1 = {
  kind: "training_visualization",
  schemaVersion: 1,
  title: "近 14 天训练负荷",
  intent: "TREND",
  view: "LINE",
  x: { key: "label", type: "TIME" },
  series: [{ key: "DAILY_LOAD", unit: "load" }],
  rows: Array.from({ length: 14 }, (_, i) => ({
    key: `day-${i}`,
    label: dayjs(previewStart)
      .subtract(13 - i, "day")
      .format("YYYY-MM-DD"),
    values: { DAILY_LOAD: [24, 42, 0, 36, 28, 55, 0][i % 7] },
  })),
  summary: { DAILY_LOAD: 370 },
  provenance: {
    source: "PMC",
    from: dayjs(previewStart).subtract(13, "day").format("YYYY-MM-DD"),
    to: previewStart,
    timezone: "Asia/Shanghai",
    groupBy: "DAY",
    sportTypes: [],
    complete: true,
    truncated: false,
    coverage: { DAILY_LOAD: 1 },
    fingerprint: "preview-chart",
  },
};

export const healthFixture: CoachHealthVisualization = {
  kind: "coach_health_visualization",
  schemaVersion: 1,
  observedAt: new Date().toISOString(),
  fingerprint: "preview-health",
  scope: {
    metric: "restingHeartRate",
    mode: "TREND",
    from: dayjs(previewStart).subtract(6, "day").format("YYYY-MM-DD"),
    to: previewStart,
    provider: "GARMIN",
  },
  value: 54,
  date: previewStart,
  knownDays: 7,
  chart: {
    key: "restingHeartRate",
    chartKind: "line",
    latestDate: previewStart,
    latestValue: 54,
    latestUnit: "bpm",
    provider: "GARMIN",
    points: Array.from({ length: 7 }, (_, i) => ({
      date: dayjs(previewStart)
        .subtract(6 - i, "day")
        .format("YYYY-MM-DD"),
      value: [58, 56, 55, 57, 54, 55, 54][i],
    })),
  },
};

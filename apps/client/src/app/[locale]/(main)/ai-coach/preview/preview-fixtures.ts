import dayjs from "dayjs";
import type { TrainingPlanDetail, PlanWorkout } from "@/api/plans";
import type { CoachPlanDraft } from "@/lib/coach-plan-draft";
import type { CoachPlanGeneration } from "@shared/coach-plan-generation";
import type { CalendarWorkingDraft } from "@shared/plan-calendar-draft";
import type { TrainingVisualizationV1 } from "@shared/training-visualization";
import type { CoachHealthVisualization } from "@shared/ai-coach-schema";

// Development gallery fixtures are independent of the signed-in athlete.
export const previewStart = dayjs()
  .startOf("week")
  .add(1, "day")
  .format("YYYY-MM-DD");
export const previewDescription = `这份 12 周计划以建立稳定的训练习惯和有氧基础为目标。每周安排三次训练，单次包含热身、主训练和放松，保持能完整说一句话的轻松强度。

第 1–4 周：逐步适应，从走跑结合过渡到连续慢跑，第 4 周安排减量。
第 5–8 周：稳定增加轻松训练时长，加入少量短节奏练习；第 8 周减少训练量。
第 9–12 周：巩固已有能力，最长轻松跑控制在 50 分钟，最后一周充分恢复。

周二和周五固定休息。遇到加班或出行时，可以先移动课程并保存，再由教练评估恢复间隔与周训练量。`;

export const previewWorkouts: PlanWorkout[] = Array.from(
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

export const previewPlan: TrainingPlanDetail = {
  id: "preview-plan",
  userId: "preview-athlete",
  title: "12 周有氧基础计划",
  description: previewDescription,
  sourceType: "AI",
  status: "ACTIVE",
  periodWeeks: 12,
  startDate: previewStart,
  endDate: dayjs(previewStart).add(83, "day").format("YYYY-MM-DD"),
  currentWeekIndex: 1,
  currentDayIndex: 1,
  createdAt: previewStart,
  updatedAt: previewStart,
  workouts: previewWorkouts,
};
export const previewDraft: CoachPlanDraft = {
  title: previewPlan.title,
  description: previewDescription,
  periodWeeks: 12,
  workouts: previewWorkouts.map((workout) => ({
    weekIndex: workout.weekIndex,
    dayIndex: workout.dayIndex,
    sessionIndex: 1,
    name: workout.name ?? undefined,
    notes: workout.notes ?? undefined,
    sportType: workout.sportType,
    text: workout.text,
    structureKind: workout.structureKind,
    structure: workout.structure,
    summary: workout.summary,
    blocks: workout.blocks,
  })),
};
export function previewGeneration(completed: number): CoachPlanGeneration {
  return {
    version: 1,
    assessmentId: "preview-assessment",
    periodWeeks: 12,
    completedThroughWeek: completed,
    startDate: previewStart,
    calendarTimeZone: "Asia/Shanghai",
    draft: {
      ...previewDraft,
      workouts: previewDraft.workouts.filter(
        (workout) => workout.weekIndex <= completed,
      ),
    },
  };
}

export const previewChart: TrainingVisualizationV1 = {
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

export const previewHealth: CoachHealthVisualization = {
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

const activityEntries = [
  {
    title: "晨间轻松跑",
    sportType: "RUN",
    days: 0,
    distance: 7200,
    duration: 2700,
    load: 42,
  },
  {
    title: "周末有氧骑行",
    sportType: "CYCLING",
    days: 1,
    distance: 28500,
    duration: 4200,
    load: 55,
  },
  {
    title: "泳池技术练习",
    sportType: "SWIM",
    days: 3,
    distance: 1200,
    duration: 2100,
    load: 28,
  },
  {
    title: "轻松跑与放松",
    sportType: "RUN",
    days: 5,
    distance: 5100,
    duration: 2100,
    load: 36,
  },
  {
    title: "耐力骑行",
    sportType: "CYCLING",
    days: 7,
    distance: 22000,
    duration: 3600,
    load: 42,
  },
];
const previewActivities = activityEntries.map(({ days, ...entry }, index) => ({
  ...entry,
  id: index + 1,
  hashId: `preview-activity-${index + 1}`,
  startTime: `${dayjs(previewStart).subtract(days, "day").format("YYYY-MM-DD")}T06:30:00+08:00`,
  timezone: "Asia/Shanghai",
  status: "READY",
  note: null,
  providers: ["GARMIN"],
  primaryProvider: "GARMIN",
  thirdPartyMappings: [],
}));

function calendarDraft(planId: string): CalendarWorkingDraft {
  const workout = previewWorkouts[0];
  return {
    id: `draft-${planId}`,
    planId,
    title: previewPlan.title,
    revision: 1,
    stage: planId === "preview-ready" ? "READY" : "EDITING",
    edits: [
      {
        kind: "UPDATE",
        workoutId: workout.id,
        expectedRevision: 1,
        targetDate: dayjs(workout.scheduledDate)
          .add(1, "day")
          .format("YYYY-MM-DD"),
        intent: "MOVE",
      },
    ],
    workouts: Object.fromEntries(
      previewWorkouts.map((w) => [w.id, { ...w, planId }]),
    ),
    progress: { completed: 1, total: 1 },
    updatedAt: new Date().toISOString(),
    ...(planId === "preview-ready"
      ? {
          review: {
            adjustmentId: "preview-review",
            versionId: "preview-version",
            revision: 1,
            coachAssessmentComplete: true,
          },
        }
      : {}),
  };
}

/** Every API call in this development page is answered in memory, including writes. */
export function installPreviewTransport(onRequest: (path: string) => void) {
  const original = window.fetch;
  const drafts = new Map<string, CalendarWorkingDraft>();
  const plan = structuredClone(previewPlan);
  let independent = {
    id: "preview-independent",
    state: "READY",
    revision: 1,
    workoutId: null as string | null,
    workout: {
      ...structuredClone(previewWorkouts[0]),
      definition: {
        kind: "ENDURANCE",
        version: 1,
        source: "STRUCTURE",
        structure: previewWorkouts[0].structure,
      },
    },
  };
  window.fetch = async (input, init) => {
    const url = new URL(
      input instanceof Request ? input.url : String(input),
      window.location.href,
    );
    if (!url.pathname.startsWith("/api/")) return original(input, init);
    const path = url.pathname.replace(/^\/api\/(?:proxy\/)?/, "/");
    onRequest(path);
    const method =
      init?.method ?? (input instanceof Request ? input.method : "GET");
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    if (path === "/activities/timeline") {
      return Response.json({
        items: previewActivities
          .filter(
            (activity) =>
              !url.searchParams.get("sportType") ||
              url.searchParams.get("sportType") === activity.sportType,
          )
          .map((activity) => ({ kind: "activity", activity })),
        nextCursor: null,
        totalActivities: previewActivities.length,
      });
    }

    if (path === "/api/access/features")
      return Response.json({
        schemaVersion: 1,
        features: Object.fromEntries(
          [
            "ai.coach",
            "ai.activityReview",
            "ai.periodReview",
            "ai.todaySuggestion",
            "ai.planAdvice",
          ].map((key) => [key, { allowed: false, reason: "FEATURE_DISABLED" }]),
        ),
      });
    let data: unknown;
    if (path.includes("calendar-working-draft")) {
      const id = path.split("/")[2];
      if (!id || (id === "preview-plan" && method === "GET" && !drafts.has(id)))
        data = path === "/calendar-working-drafts" ? [] : null;
      else {
        const current = drafts.get(id) ?? calendarDraft(id);
        if (id === "preview-plan" && !drafts.has(id)) current.edits = [];
        if (method !== "GET") {
          current.revision++;
          if (body.edits) {
            current.edits = [
              ...current.edits.filter(
                (edit) =>
                  !body.edits.some(
                    (next: { workoutId?: string }) =>
                      "workoutId" in edit && next.workoutId === edit.workoutId,
                  ),
              ),
              ...body.edits,
            ];
            current.stage = "EDITING";
          }
          if (path.endsWith("/undo"))
            current.edits = current.edits.filter(
              (edit) =>
                !("workoutId" in edit) ||
                !body.workoutIds?.includes(edit.workoutId),
            );
          if (path.endsWith("/review")) current.stage = "READY";
          if (path.endsWith("/confirm")) current.stage = "APPLIED";
          if (method === "DELETE") current.stage = "DISCARDED";
          drafts.set(id, current);
        }
        drafts.set(id, current);
        data =
          method === "GET" && ["APPLIED", "DISCARDED"].includes(current.stage)
            ? null
            : current;
      }
    } else if (path.includes("scheduled-workouts"))
      data = { inPlan: previewWorkouts, independent: [] };
    else if (/\/plans\/[^/]+\/workouts\//.test(path))
      data = {
        workout:
          previewWorkouts.find((w) => path.endsWith(w.id)) ??
          previewWorkouts[0],
      };
    else if (path.includes("independent-drafts")) {
      if (method !== "GET") {
        independent.revision++;
        if (body.workout)
          independent.workout = { ...independent.workout, ...body.workout };
        independent.state =
          body.action === "CONFIRM"
            ? "APPLIED"
            : body.action === "DISCARD"
              ? "DISCARDED"
              : "READY";
        independent.workoutId =
          independent.state === "APPLIED" ? "preview-created-workout" : null;
      }
      data = independent;
    } else if (path.includes("/workout/parse")) {
      const definition = {
        kind: "ENDURANCE",
        version: 1,
        text: previewWorkouts[0].text,
        structure: previewWorkouts[0].structure,
        summary: previewWorkouts[0].summary,
        warnings: [],
      };
      data = path.endsWith("parse-text")
        ? previewWorkouts[0].blocks
        : path.endsWith("parse-definitions")
          ? { definitions: (body.definitions ?? []).map(() => definition) }
          : { definition };
    } else if (path.includes("/charts/")) {
      if (path.includes("/coach/"))
        data = path.includes("health") ? previewHealth : previewChart;
      else if (path.includes("/activity")) {
        const metric = url.searchParams.get("metric") ?? "heartRate";
        data = {
          rows: Array.from({ length: 60 }, (_, i) => ({
            time: dayjs(previewStart)
              .add(i * 30, "second")
              .toISOString(),
            distance: i * 80,
            [metric]:
              metric === "speed"
                ? 2.8 + Math.sin(i / 4) * 0.3
                : 135 + Math.sin(i / 4) * 12,
          })),
          metadata: { avg: "140", max: "158" },
        };
      } else
        data = Array.from({ length: 30 }, (_, i) => ({
          time: dayjs()
            .subtract(29 - i, "day")
            .toISOString(),
          value: 30 + (i % 8),
          sum: 30 + (i % 8),
        }));
    } else if (/\/plans\/[^/]+/.test(path)) {
      if (path.endsWith("/pause")) plan.status = "PAUSED";
      if (path.endsWith("/activate")) plan.status = "ACTIVE";
      if (path.endsWith("/complete")) plan.status = "COMPLETED";
      if (path.endsWith("/cancel")) plan.status = "CANCELLED";
      data = path.endsWith("/summary") ? {} : { plan };
    } else if (/\/activities\/[^/]+/.test(path)) {
      const activity =
        previewActivities.find(
          (item) => item.hashId === path.split("/").at(-1),
        ) ?? previewActivities[0];
      data = {
        ...activity,
        activityName: activity.title,
        processingStatus: "READY",
        movingTime: activity.duration,
        averageSpeed: activity.distance / activity.duration,
        avgHeartRate: 142,
        maxHeartRate: 158,
        averageCadence: 170,
      };
    } else if (path.includes("/pmc/data"))
      data = Array.from({ length: 90 }, (_, i) => ({
        date: dayjs()
          .subtract(89 - i, "day")
          .format("YYYY-MM-DD"),
        value: 30 + (i % 8),
        ctl: 28 + i / 20,
        atl: 34 + Math.sin(i / 4) * 6,
        tsb: -6 - Math.sin(i / 4) * 6,
        running: 25,
        cycling: 8,
        swimming: 0,
      }));
    else if (path.includes("health")) data = { current: [], previous: [] };
    else if (
      path.includes("sport") ||
      path.includes("zones") ||
      path.includes("pairs") ||
      path.includes("history")
    )
      data = [];
    else if (
      path.includes("settings") ||
      path.includes("profile") ||
      path.includes("config")
    )
      data = {};
    else data = [];
    return new Response(JSON.stringify({ success: true, data }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  return () => {
    window.fetch = original;
  };
}

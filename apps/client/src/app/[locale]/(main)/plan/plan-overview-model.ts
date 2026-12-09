import { addCalendarDays, isCalendarDate } from "@shared/plan-calendar";
import type { CalendarWorkingDraft } from "@shared/plan-calendar-draft";
import type { CalendarDayMarker } from "@/api/calendar-markers";
import type {
  CompetitionEvent,
  CompetitionImportance,
} from "@/api/competition-events";
import type { PlanWorkout } from "@/api/plans";
import { calendarWorkingProjection } from "@/app/[locale]/(main)/calendar/components/calendar-working-draft-model";
import {
  computeLinkedWorkoutMetrics,
  computeScheduledThroughDate,
  getNaturalWeekDateKeys,
  getWorkoutPrimaryActualLoad,
  isLinkedCompletedWorkout,
  resolveWorkoutLocalDateKey,
  toLocalCalendarDateKey,
} from "@/lib/linked-workout-metrics";

const GOAL_HEADING_RE =
  /^(?:current\s+goals?|training\s+goals?|goals?|当前目标|训练目标|目标)(?:\s|$|[：:（(])/i;
const CONSTRAINT_HEADING_RE =
  /^(?:preferences\s+and\s+regular\s+constraints|regular\s+constraints|training\s+preferences|preferences|constraints|训练偏好与常规约束|偏好与约束|训练偏好|常规约束|时间约束|约束)(?:\s|$|[：:（(])/i;
const HEADING_RE = /^#{1,6}\s+(.+?)\s*#*\s*$/;
const BULLET_RE = /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/;
const PLACEHOLDER_RE = /^(?:none|n\/a|tbd|null|无|暂无|-|—|\.+)$/i;

/**
 * Temporary/short-term memories carry an explicit expiry (`valid until ...`)
 * or unresolved review tag and should not appear as long-term training goals.
 */
const TEMPORARY_MEMORY_RE =
  /(?:\(\s*(?:valid\s+until|valid_until|expires?|review\s+after)\b[^)]*\)|\[\s*(?:valid\s+until|valid_until|expires?|review\s+after)\b[^\]]*\]|status\s+needs\s+confirmation)/i;

const METADATA_PAREN_RE =
  /\s*(?:\(\s*(?:reported|updated|recorded|observed|added|noted|confirmed|as\s+of|since|source|ref|from|user[- ]edited|edited)\b[^)]*\)|\[\s*(?:reported|updated|source|ref|as\s+of)\b[^\]]*\]|\(\s*\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?\s*\)|_\([^)]*\)_)/gi;

function cleanMarkdownInline(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(METADATA_PAREN_RE, "")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?，。；：！？])/g, "$1")
    .trim();
}

/**
 * Extract up to `maxItems` concise long-term goal & preference bullets from `athlete.md`.
 * Filters out temporary memories carrying `valid until` / expiry metadata and strips
 * machine metadata such as `(reported ...)` timestamps.
 */
export function extractAthleteMemorySummary(
  markdown: string | null | undefined,
  maxItems = 3,
): string[] {
  if (!markdown || maxItems <= 0) return [];

  const goals: string[] = [];
  const constraints: string[] = [];
  let section: "goals" | "constraints" | null = null;

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const headingMatch = HEADING_RE.exec(line);
    if (headingMatch) {
      const heading = cleanMarkdownInline(headingMatch[1]);
      if (GOAL_HEADING_RE.test(heading)) {
        section = "goals";
      } else if (CONSTRAINT_HEADING_RE.test(heading)) {
        section = "constraints";
      } else {
        section = null;
      }
      continue;
    }

    if (!section) continue;
    const bulletMatch = BULLET_RE.exec(rawLine);
    if (!bulletMatch) continue;

    // Exclude temporary/short-term items carrying valid-until / expiry metadata.
    if (TEMPORARY_MEMORY_RE.test(bulletMatch[1])) continue;

    const cleaned = cleanMarkdownInline(bulletMatch[1]);
    if (!cleaned || PLACEHOLDER_RE.test(cleaned)) continue;

    const target = section === "goals" ? goals : constraints;
    if (!target.includes(cleaned)) {
      target.push(cleaned);
    }
  }

  const combined: string[] = [];
  const pushUnique = (item: string | undefined) => {
    if (!item || combined.length >= maxItems || combined.includes(item)) return;
    combined.push(item);
  };

  // Prioritize at least one goal first, then regular constraints, then fill remaining slots.
  pushUnique(goals[0]);
  for (const item of constraints) {
    if (combined.length >= maxItems) break;
    pushUnique(item);
  }
  for (const item of goals.slice(1)) {
    if (combined.length >= maxItems) break;
    pushUnique(item);
  }

  return combined;
}

const IMPORTANCE_RANK: Record<CompetitionImportance, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

export type PrimaryUpcomingCompetition = {
  event: CompetitionEvent;
  countdownDays: number;
};

/**
 * Pick the highest-priority upcoming PLANNED competition on or after `todayKey`,
 * breaking ties by earliest start date.
 */
export function selectPrimaryUpcomingCompetition(
  events: readonly CompetitionEvent[] | null | undefined,
  todayKey: string,
): PrimaryUpcomingCompetition | null {
  if (!events?.length || !isCalendarDate(todayKey)) return null;

  const candidates = events
    .filter((event) => {
      if (event.status !== "PLANNED") return false;
      const start = event.startDate.slice(0, 10);
      return isCalendarDate(start) && start >= todayKey;
    })
    .sort((a, b) => {
      const rankDiff =
        (IMPORTANCE_RANK[b.importance] ?? 0) -
        (IMPORTANCE_RANK[a.importance] ?? 0);
      if (rankDiff !== 0) return rankDiff;
      return a.startDate.slice(0, 10).localeCompare(b.startDate.slice(0, 10));
    });

  const primary = candidates[0];
  if (!primary) return null;

  const start = primary.startDate.slice(0, 10);
  const diffMs =
    Date.parse(`${start}T00:00:00Z`) - Date.parse(`${todayKey}T00:00:00Z`);
  return {
    event: primary,
    countdownDays: Math.max(0, Math.round(diffMs / 86_400_000)),
  };
}

export type TwoWeekWorkoutItem = {
  id: string;
  workout: PlanWorkout;
  plannedLoad: number;
  actualLoad: number;
  linkedDone: boolean;
  replacedByPending: boolean;
  removedByPending: boolean;
};

export type TwoWeekPendingItem = {
  id: string;
  kind: "ADD" | "UPDATE" | "DELETE" | "SKIP";
  workout: PlanWorkout;
  name: string;
  sportType: PlanWorkout["sportType"];
  durationSeconds: number | null;
  plannedLoad: number | null;
  conflictKind: "REST" | "SICK" | "INJURED" | "VACATION" | "COMPETITION" | null;
  conflictTitle: string | null;
};

export type TwoWeekDayModel = {
  dateKey: string;
  state: "past" | "today" | "future";
  workouts: TwoWeekWorkoutItem[];
  marker: CalendarDayMarker | null;
  pendingItems: TwoWeekPendingItem[];
  unscheduled: boolean;
};

export type TwoWeekGridSegment =
  | { kind: "day"; day: TwoWeekDayModel }
  | { kind: "unscheduled"; dateKeys: string[]; span: number };

export type TwoWeekRowModel = {
  startDate: string;
  endDate: string;
  dateKeys: string[];
  days: TwoWeekDayModel[];
  segments: TwoWeekGridSegment[];
  unscheduledDateKeys: string[];
};

export type PendingChangesOverview = {
  totalChanges: number;
  scheduleEditCount: number;
  entityProposalCount: number;
  conflictCount: number;
};

export type TwoWeekPlanModel = {
  thisWeek: TwoWeekRowModel;
  nextWeek: TwoWeekRowModel;
  scheduledThrough: string | null;
  upcomingMarkers: CalendarDayMarker[];
  pending: PendingChangesOverview;
};

function buildWeekRow(
  dateKeys: string[],
  dayMap: Map<string, TwoWeekDayModel>,
): TwoWeekRowModel {
  const days = dateKeys.map((dateKey) => dayMap.get(dateKey)!);
  const segments: TwoWeekGridSegment[] = [];
  const unscheduledDateKeys: string[] = [];

  for (const day of days) {
    if (day.unscheduled) {
      unscheduledDateKeys.push(day.dateKey);
      const last = segments[segments.length - 1];
      if (last && last.kind === "unscheduled") {
        last.dateKeys.push(day.dateKey);
        last.span += 1;
      } else {
        segments.push({
          kind: "unscheduled",
          dateKeys: [day.dateKey],
          span: 1,
        });
      }
    } else {
      segments.push({ kind: "day", day });
    }
  }

  return {
    startDate: dateKeys[0] ?? "",
    endDate: dateKeys[dateKeys.length - 1] ?? "",
    dateKeys,
    days,
    segments,
    unscheduledDateKeys,
  };
}

export function buildTwoWeekPlanModel(input: {
  workouts: readonly PlanWorkout[] | null | undefined;
  todayKey: string;
  planStartDate?: string | null;
  timeZone?: string | null;
  markers?: readonly CalendarDayMarker[] | null;
  pendingDrafts?: readonly CalendarWorkingDraft[] | null;
  pendingEntityProposalCount?: number;
}): TwoWeekPlanModel {
  const {
    workouts,
    todayKey,
    planStartDate,
    timeZone,
    markers = [],
    pendingDrafts = [],
    pendingEntityProposalCount = 0,
  } = input;

  const thisWeekDateKeys = getNaturalWeekDateKeys(todayKey);
  const nextWeekAnchor = thisWeekDateKeys[0]
    ? addCalendarDays(thisWeekDateKeys[0], 7)
    : todayKey;
  const nextWeekDateKeys = getNaturalWeekDateKeys(nextWeekAnchor);
  const allDateKeys = [...thisWeekDateKeys, ...nextWeekDateKeys];
  const dateSet = new Set(allDateKeys);

  const scheduledThrough = computeScheduledThroughDate(workouts, todayKey, {
    planStartDate,
    timeZone,
  });

  // Project active pending drafts (read-only) onto the 14-day grid.
  const pendingByDate = new Map<string, TwoWeekPendingItem[]>();
  const replacedWorkoutIds = new Set<string>();
  const removedWorkoutIds = new Set<string>();
  let scheduleEditCount = 0;
  const conflictKeys = new Set<string>();

  for (const draft of pendingDrafts ?? []) {
    if (!draft.edits.length || ["APPLIED", "DISCARDED"].includes(draft.stage)) {
      continue;
    }
    scheduleEditCount += draft.edits.length;
    const conflictsByDate = new Map<
      string,
      { kind: TwoWeekPendingItem["conflictKind"]; title: string | null }
    >();
    for (const conflict of draft.calendarContext?.conflicts ?? []) {
      const cDate = conflict.date.slice(0, 10);
      conflictKeys.add(`${cDate}:${conflict.kind}`);
      if (!conflictsByDate.has(cDate)) {
        conflictsByDate.set(cDate, {
          kind: conflict.kind,
          title: conflict.title ?? null,
        });
      }
    }

    const projection = calendarWorkingProjection(draft);
    if (!projection) continue;

    for (const [id, entry] of Object.entries(projection.entries)) {
      if (entry.kind === "ADD") {
        const targetDate = toLocalCalendarDateKey(
          entry.after.scheduledDate,
          timeZone,
        );
        if (!targetDate || !dateSet.has(targetDate)) continue;
        const conflict = conflictsByDate.get(targetDate);
        const list = pendingByDate.get(targetDate) ?? [];
        list.push({
          id,
          kind: "ADD",
          workout: entry.after,
          name: entry.after.name?.trim() || entry.after.notes?.trim() || "",
          sportType: entry.after.sportType,
          durationSeconds: entry.after.summary?.durationSeconds ?? null,
          plannedLoad:
            typeof entry.after.estimatedLoad === "number" &&
            Number.isFinite(entry.after.estimatedLoad)
              ? Math.round(entry.after.estimatedLoad)
              : null,
          conflictKind: conflict?.kind ?? null,
          conflictTitle: conflict?.title ?? null,
        });
        pendingByDate.set(targetDate, list);
      } else if (entry.kind === "UPDATE") {
        replacedWorkoutIds.add(entry.before.id);
        const targetDate = toLocalCalendarDateKey(
          entry.after.scheduledDate,
          timeZone,
        );
        if (!targetDate || !dateSet.has(targetDate)) continue;
        const conflict = conflictsByDate.get(targetDate);
        const list = pendingByDate.get(targetDate) ?? [];
        list.push({
          id,
          kind: "UPDATE",
          workout: entry.after,
          name: entry.after.name?.trim() || entry.after.notes?.trim() || "",
          sportType: entry.after.sportType,
          durationSeconds: entry.after.summary?.durationSeconds ?? null,
          plannedLoad:
            typeof entry.after.estimatedLoad === "number" &&
            Number.isFinite(entry.after.estimatedLoad)
              ? Math.round(entry.after.estimatedLoad)
              : null,
          conflictKind: conflict?.kind ?? null,
          conflictTitle: conflict?.title ?? null,
        });
        pendingByDate.set(targetDate, list);
      } else {
        removedWorkoutIds.add(entry.before.id);
        const origDate = resolveWorkoutLocalDateKey(entry.before, {
          planStartDate,
          timeZone,
        });
        if (!origDate || !dateSet.has(origDate)) continue;
        const list = pendingByDate.get(origDate) ?? [];
        list.push({
          id,
          kind: entry.kind,
          workout: entry.before,
          name: entry.before.name?.trim() || entry.before.notes?.trim() || "",
          sportType: entry.before.sportType,
          durationSeconds: entry.before.summary?.durationSeconds ?? null,
          plannedLoad:
            typeof entry.before.estimatedLoad === "number" &&
            Number.isFinite(entry.before.estimatedLoad)
              ? Math.round(entry.before.estimatedLoad)
              : null,
          conflictKind: null,
          conflictTitle: null,
        });
        pendingByDate.set(origDate, list);
      }
    }
  }

  const markerByDate = new Map<string, CalendarDayMarker>();
  for (const marker of markers ?? []) {
    const key = marker.date.slice(0, 10);
    if (!markerByDate.has(key)) {
      markerByDate.set(key, marker);
    }
  }

  const workoutsByDate = new Map<string, PlanWorkout[]>();
  for (const workout of workouts ?? []) {
    if (workout.status === "MOVED" || workout.id.startsWith("original:")) {
      continue;
    }
    const dateKey = resolveWorkoutLocalDateKey(workout, {
      planStartDate,
      timeZone,
    });
    if (!dateKey || !dateSet.has(dateKey)) continue;
    const list = workoutsByDate.get(dateKey) ?? [];
    list.push(workout);
    workoutsByDate.set(dateKey, list);
  }

  const dayMap = new Map<string, TwoWeekDayModel>();
  for (const dateKey of allDateKeys) {
    const state: TwoWeekDayModel["state"] =
      dateKey < todayKey ? "past" : dateKey === todayKey ? "today" : "future";
    const dayWorkouts = (workoutsByDate.get(dateKey) ?? [])
      .slice()
      .sort((a, b) => (a.sessionIndex ?? 1) - (b.sessionIndex ?? 1))
      .map((workout): TwoWeekWorkoutItem => {
        const plannedLoad =
          typeof workout.estimatedLoad === "number" &&
          Number.isFinite(workout.estimatedLoad) &&
          workout.estimatedLoad > 0
            ? Math.round(workout.estimatedLoad)
            : 0;
        const actualLoad = Math.round(getWorkoutPrimaryActualLoad(workout));
        return {
          id: workout.id,
          workout,
          plannedLoad,
          actualLoad,
          linkedDone: isLinkedCompletedWorkout(workout),
          replacedByPending: replacedWorkoutIds.has(workout.id),
          removedByPending: removedWorkoutIds.has(workout.id),
        };
      });
    const pendingItems = pendingByDate.get(dateKey) ?? [];
    const beyondHorizon = scheduledThrough
      ? dateKey > scheduledThrough
      : dateKey >= todayKey;
    const unscheduled =
      beyondHorizon && dayWorkouts.length === 0 && pendingItems.length === 0;

    dayMap.set(dateKey, {
      dateKey,
      state,
      workouts: dayWorkouts,
      marker: markerByDate.get(dateKey) ?? null,
      pendingItems,
      unscheduled,
    });
  }

  const upcomingMarkers = (markers ?? [])
    .filter((marker) => {
      const key = marker.date.slice(0, 10);
      return key >= todayKey && dateSet.has(key);
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    thisWeek: buildWeekRow(thisWeekDateKeys, dayMap),
    nextWeek: buildWeekRow(nextWeekDateKeys, dayMap),
    scheduledThrough,
    upcomingMarkers,
    pending: {
      totalChanges: scheduleEditCount + pendingEntityProposalCount,
      scheduleEditCount,
      entityProposalCount: pendingEntityProposalCount,
      conflictCount: conflictKeys.size,
    },
  };
}

export type PastWeekSummary = {
  weekStart: string;
  weekEnd: string;
  plannedCount: number;
  completedCount: number;
  completionRate: number;
  plannedLoad: number;
  actualLoad: number;
  days: TwoWeekDayModel[];
};

/**
 * Aggregate historical weeks strictly before `thisWeekStart` using the unified
 * linked-only calculation. Sorted newest week first.
 */
export function buildPastWeeksSummaries(input: {
  workouts: readonly PlanWorkout[] | null | undefined;
  thisWeekStart: string;
  planStartDate?: string | null;
  timeZone?: string | null;
  markers?: readonly CalendarDayMarker[] | null;
}): PastWeekSummary[] {
  const { workouts, thisWeekStart, planStartDate, timeZone, markers = [] } =
    input;
  if (!workouts?.length || !isCalendarDate(thisWeekStart)) return [];

  const markerByDate = new Map<string, CalendarDayMarker>();
  for (const marker of markers ?? []) {
    const key = marker.date.slice(0, 10);
    if (!markerByDate.has(key)) {
      markerByDate.set(key, marker);
    }
  }

  const buckets = new Map<string, PlanWorkout[]>();
  for (const workout of workouts) {
    if (workout.status === "MOVED" || workout.id.startsWith("original:")) {
      continue;
    }
    const dateKey = resolveWorkoutLocalDateKey(workout, {
      planStartDate,
      timeZone,
    });
    if (!dateKey || dateKey >= thisWeekStart) continue;
    const weekStart = getNaturalWeekDateKeys(dateKey)[0];
    if (!weekStart) continue;
    const list = buckets.get(weekStart) ?? [];
    list.push(workout);
    buckets.set(weekStart, list);
  }

  return [...buckets.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([weekStart, weekWorkouts]) => {
      const dateKeys = getNaturalWeekDateKeys(weekStart);
      const metrics = computeLinkedWorkoutMetrics({
        workouts: weekWorkouts,
        dateKeys,
        planStartDate,
        timeZone,
      });

      const workoutsByDate = new Map<string, PlanWorkout[]>();
      for (const workout of weekWorkouts) {
        const key = resolveWorkoutLocalDateKey(workout, {
          planStartDate,
          timeZone,
        });
        if (!key) continue;
        const list = workoutsByDate.get(key) ?? [];
        list.push(workout);
        workoutsByDate.set(key, list);
      }

      const days: TwoWeekDayModel[] = dateKeys.map((dateKey) => {
        const dayWorkouts = (workoutsByDate.get(dateKey) ?? [])
          .slice()
          .sort((a, b) => (a.sessionIndex ?? 1) - (b.sessionIndex ?? 1))
          .map((workout): TwoWeekWorkoutItem => {
            const plannedLoad =
              typeof workout.estimatedLoad === "number" &&
              Number.isFinite(workout.estimatedLoad) &&
              workout.estimatedLoad > 0
                ? Math.round(workout.estimatedLoad)
                : 0;
            const actualLoad = Math.round(getWorkoutPrimaryActualLoad(workout));
            return {
              id: workout.id,
              workout,
              plannedLoad,
              actualLoad,
              linkedDone: isLinkedCompletedWorkout(workout),
              replacedByPending: false,
              removedByPending: false,
            };
          });
        return {
          dateKey,
          state: "past",
          workouts: dayWorkouts,
          marker: markerByDate.get(dateKey) ?? null,
          pendingItems: [],
          unscheduled: false,
        };
      });

      return {
        weekStart,
        weekEnd: dateKeys[6] ?? weekStart,
        plannedCount: metrics.plannedCount,
        completedCount: metrics.completedCount,
        completionRate: metrics.completionRate ?? 0,
        plannedLoad: Math.round(metrics.plannedLoad),
        actualLoad: Math.round(metrics.actualLoad),
        days,
      };
    });
}

import { Injectable } from '@nestjs/common';
import { AiUsageKind } from '@prisma/client';
import type { TodaySuggestionTriggerReason } from '@shared/ai-today-suggestion-contract';
import {
  appLocaleEnglishName,
  resolveSupportedLocale,
} from '@/utils/locale.util';
import { AiService } from '../ai.service';
import { stableJson } from '../core/ai-common.util';
import { CoachTaskResultValidationError } from '../core/coach-task-result-error';
import {
  TODAY_SUGGESTION_DRAFT_LIMITS as LIMITS,
  todaySuggestionHasExpectedScript,
  validateTodaySuggestionDraftForProjection,
} from './today-suggestion-draft.validator';
import { addCalendarDays } from '@shared/plan-calendar';
import {
  computeActivityStreakSummary,
  dayOfWeekLabel,
  relativeDayAnchor,
  resolveActivityLocalYmd,
  resolveWorkoutExecutionState,
} from '../core/calendar-facts.util';
import {
  classifyActivityEnvironmentFromRow,
  classifyTimeOfDayFromLocalTime,
  formatActivityTemporalFactsFromRow,
  resolveActivityEffectiveTimezoneFromRow,
  type ActivityTemporalRow,
} from '@/timezone/activity-temporal.util';
import { resolveEffectiveAiSportType } from '../core/ai-activity-sport.util';
import type { ActivityIntensityFacts } from '../core/activity-intensity-facts';
import type {
  TodaySuggestionAgentRun,
  TodaySuggestionConstraintProjection,
  TodaySuggestionRecentChatDigest,
  TodaySuggestionRecentChatTurn,
  TodaySuggestionWorkoutFact,
} from './today-suggestion.types';

export const TODAY_SUGGESTION_ALLOWED_TOOLS = [
  'activity.recent',
  'activity.day_view',
  'activity.byHashId',
  'training.readiness',
  'training.data_coverage',
  'health.summary',
  'calendar.day_markers.list',
  'plan.schedule_view',
  'competition.events.list',
  'coach_task_submit_result',
] as const;

const DAY_OF_WEEK_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

const INTERNAL_OR_NOISE_CONSTRAINTS = new Set([
  'NO_ACTIVE_PLAN',
  'AI_DISABLED',
  'ACCESS_DENIED',
  'ACTIVITY_PROCESSING_PENDING',
  'WAITING_FOR_DATA',
]);

const NORMAL_ATHLETE_STATES = new Set(['READY', 'BALANCED', 'NORMAL', 'FRESH']);
const SEED_RECENT_CHAT_MAX_SESSIONS = 2;
const SEED_RECENT_CHAT_MAX_TURNS_PER_SESSION = 4;
const SEED_RECENT_CHAT_MAX_TURN_CHARS = 180;
const SEED_RECENT_CHAT_TOTAL_TURNS_CHAR_BUDGET = 800;
const SEED_RECENT_CHAT_MIN_PARTIAL_TURN_CHARS = 40;

function truncateBoundedText(raw: string, maxChars: number): string {
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;
  if (maxChars <= 1) return normalized.slice(0, Math.max(0, maxChars));
  return `${normalized.slice(0, maxChars - 1).trimEnd()}…`;
}

function compactRecentChatDigest(
  digest: TodaySuggestionRecentChatDigest[] | undefined,
): TodaySuggestionRecentChatDigest[] {
  if (!Array.isArray(digest) || digest.length === 0) return [];
  let remainingTurnBudget = SEED_RECENT_CHAT_TOTAL_TURNS_CHAR_BUDGET;
  const compacted: TodaySuggestionRecentChatDigest[] = [];

  for (const item of digest.slice(0, SEED_RECENT_CHAT_MAX_SESSIONS)) {
    const title = item.title?.trim().slice(0, 80) || undefined;
    const summary = item.summary?.trim().slice(0, 240) || undefined;
    const rawTurns = Array.isArray(item.recentTurns) ? item.recentTurns : [];

    const keptNewestFirst: TodaySuggestionRecentChatTurn[] = [];
    if (rawTurns.length > 0 && remainingTurnBudget > 0) {
      // Preserve the newest tail turns first within the total budget.
      for (let i = rawTurns.length - 1; i >= 0; i -= 1) {
        if (keptNewestFirst.length >= SEED_RECENT_CHAT_MAX_TURNS_PER_SESSION) {
          break;
        }
        const turn = rawTurns[i];
        if (!turn || (turn.role !== 'USER' && turn.role !== 'ASSISTANT')) {
          continue;
        }
        const boundedText = truncateBoundedText(
          String(turn.text ?? ''),
          SEED_RECENT_CHAT_MAX_TURN_CHARS,
        );
        if (!boundedText) continue;
        const createdAt = String(turn.createdAt ?? '').trim();
        if (boundedText.length <= remainingTurnBudget) {
          keptNewestFirst.push({
            role: turn.role,
            text: boundedText,
            createdAt,
          });
          remainingTurnBudget -= boundedText.length;
          continue;
        }
        if (remainingTurnBudget >= SEED_RECENT_CHAT_MIN_PARTIAL_TURN_CHARS) {
          const partialText = truncateBoundedText(
            boundedText,
            remainingTurnBudget,
          );
          if (partialText) {
            keptNewestFirst.push({
              role: turn.role,
              text: partialText,
              createdAt,
            });
            remainingTurnBudget -= partialText.length;
          }
        }
        break;
      }
    }

    const recentTurns = keptNewestFirst.length
      ? keptNewestFirst.reverse()
      : undefined;
    if (!title && !summary && !recentTurns?.length) continue;

    compacted.push({
      ...(title ? { title } : {}),
      ...(summary ? { summary } : {}),
      updatedAt: String(item.updatedAt ?? ''),
      ...(recentTurns?.length ? { recentTurns } : {}),
    });
  }

  return compacted;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function dayOfWeekFromYmd(ymd: string): string {
  const parsed = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return 'Unknown';
  return DAY_OF_WEEK_NAMES[parsed.getUTCDay()] ?? 'Unknown';
}

function partOfDayFromLocalTime(localTime: string | undefined): string {
  return classifyTimeOfDayFromLocalTime(localTime);
}

function compactWorkout(workout: TodaySuggestionWorkoutFact) {
  const plannedDurationMinutes =
    typeof workout.plannedDurationSeconds === 'number' &&
    Number.isFinite(workout.plannedDurationSeconds) &&
    workout.plannedDurationSeconds > 0
      ? Math.round(workout.plannedDurationSeconds / 60)
      : undefined;
  return {
    id: workout.id,
    name: workout.name,
    sportType: workout.sportType,
    status: workout.status,
    ...(plannedDurationMinutes ? { plannedDurationMinutes } : {}),
    ...(workout.linkedActivityCount > 0
      ? { linkedActivityCount: workout.linkedActivityCount }
      : {}),
  };
}

function compactActivity(
  raw: Record<string, unknown>,
  timezone: string,
  anchorLocalDate: string,
  linkedWorkoutName?: string,
) {
  const durationMinutes =
    typeof raw.durationMinutes === 'number' &&
    Number.isFinite(raw.durationMinutes)
      ? Math.round(raw.durationMinutes)
      : undefined;
  const distanceKm =
    typeof raw.distanceKm === 'number' && Number.isFinite(raw.distanceKm)
      ? Math.round(raw.distanceKm * 100) / 100
      : undefined;
  const avgHeartRate =
    typeof raw.avgHeartRate === 'number' && Number.isFinite(raw.avgHeartRate)
      ? Math.round(raw.avgHeartRate)
      : undefined;
  const avgPower =
    typeof raw.avgPower === 'number' && Number.isFinite(raw.avgPower)
      ? Math.round(raw.avgPower)
      : undefined;
  const sessionRpe =
    typeof raw.sessionRpe === 'number' && Number.isFinite(raw.sessionRpe)
      ? raw.sessionRpe
      : undefined;
  const actualLoad =
    typeof raw.actualLoad === 'number' && Number.isFinite(raw.actualLoad)
      ? Math.round(raw.actualLoad * 10) / 10
      : undefined;
  const rawIntensityFacts = asRecord(raw.intensityFacts);
  const intensityFacts =
    rawIntensityFacts && Object.keys(rawIntensityFacts).length > 0
      ? (rawIntensityFacts as ActivityIntensityFacts)
      : undefined;
  const rawSportType =
    typeof raw.sportType === 'string' && raw.sportType ? raw.sportType : null;
  const rawSportDefinitionCode =
    typeof raw.sportDefinitionCode === 'string' &&
    raw.sportDefinitionCode.trim()
      ? raw.sportDefinitionCode.trim()
      : null;
  const rawTitle =
    typeof raw.title === 'string' && raw.title.trim()
      ? raw.title.trim()
      : typeof raw.activityName === 'string' && raw.activityName.trim()
        ? raw.activityName.trim()
        : null;
  const rawSubSport =
    typeof raw.subSport === 'number' && Number.isInteger(raw.subSport)
      ? raw.subSport
      : null;
  const rawStartLat =
    typeof raw.startLat === 'number' && Number.isFinite(raw.startLat)
      ? raw.startLat
      : null;
  const rawStartLng =
    typeof raw.startLng === 'number' && Number.isFinite(raw.startLng)
      ? raw.startLng
      : null;
  const effectiveSportType =
    rawSportType || rawSportDefinitionCode
      ? resolveEffectiveAiSportType(rawSportType, rawSportDefinitionCode)
      : undefined;
  const temporalRow: ActivityTemporalRow = {
    sportType: rawSportType,
    sportDefinitionCode: rawSportDefinitionCode,
    subSport: rawSubSport,
    activityName: rawTitle,
    startTime: typeof raw.startTime === 'string' ? raw.startTime : null,
    timezone: typeof raw.timezone === 'string' ? raw.timezone : null,
    startLat: rawStartLat,
    startLng: rawStartLng,
    environment: typeof raw.environment === 'string' ? raw.environment : null,
    metadata: raw.metadata,
    activitySources: Array.isArray(raw.activitySources)
      ? (raw.activitySources as ActivityTemporalRow['activitySources'])
      : undefined,
  };
  const envClassification = classifyActivityEnvironmentFromRow(temporalRow);
  const effectiveTimezone = resolveActivityEffectiveTimezoneFromRow(
    temporalRow,
    timezone,
  );
  const temporal = formatActivityTemporalFactsFromRow(temporalRow, {
    athleteTimezone: timezone,
    anchorLocalDate,
  });
  const localDate =
    temporal?.localDate ??
    resolveActivityLocalYmd(
      {
        activityDate:
          typeof raw.activityDate === 'string' ? raw.activityDate : null,
        localDate: typeof raw.localDate === 'string' ? raw.localDate : null,
        startTime: typeof raw.startTime === 'string' ? raw.startTime : null,
        timezone: effectiveTimezone,
      },
      timezone,
    );
  return {
    ...(typeof raw.hashId === 'string' && raw.hashId
      ? { hashId: raw.hashId }
      : {}),
    ...(rawTitle ? { title: rawTitle } : {}),
    ...(effectiveSportType ? { sportType: effectiveSportType } : {}),
    ...(rawSportDefinitionCode
      ? { sportDefinitionCode: rawSportDefinitionCode }
      : {}),
    ...(envClassification.isIndoorOrVirtual
      ? { environment: envClassification.environment }
      : {}),
    ...(temporal
      ? {
          localDate: temporal.localDate,
          dayOfWeek: temporal.dayOfWeek,
          localTime: temporal.localTime,
          localDateTime: temporal.localDateTime,
          localTimeOfDay: temporal.localTimeOfDay,
          timezone: temporal.timezone,
          ...(temporal.relativeDay
            ? { relativeDay: temporal.relativeDay }
            : {}),
        }
      : localDate
        ? { localDate, dayOfWeek: dayOfWeekLabel(localDate).dayOfWeek }
        : {}),
    ...(durationMinutes !== undefined ? { durationMinutes } : {}),
    ...(distanceKm !== undefined ? { distanceKm } : {}),
    ...(avgHeartRate !== undefined ? { avgHeartRate } : {}),
    ...(avgPower !== undefined ? { avgPower } : {}),
    ...(sessionRpe !== undefined ? { sessionRpe } : {}),
    ...(actualLoad !== undefined ? { actualLoad } : {}),
    ...(intensityFacts ? { intensityFacts } : {}),
    ...(linkedWorkoutName ? { linkedWorkoutName } : {}),
  };
}

function collectLatestActivities(
  projection: TodaySuggestionConstraintProjection,
  limit = 7,
) {
  const light = asRecord(projection.lightContext);
  const timezone = projection.timezone ?? 'UTC';
  const todayList = Array.isArray(light?.todayActivities)
    ? light.todayActivities
    : [];
  const recentList = Array.isArray(light?.recentActivities)
    ? light.recentActivities
    : [];

  const linkedNameByHash = new Map<string, string>();
  const sharedTrainingFacts = asRecord(
    asRecord(asRecord(light?.sharedFacts)?.training)?.facts,
  );
  const sharedDay = asRecord(sharedTrainingFacts?.day);
  const sharedLinked = Array.isArray(sharedDay?.linkedActivities)
    ? sharedDay.linkedActivities
    : [];
  for (const item of sharedLinked) {
    const rec = asRecord(item);
    const hashId = typeof rec?.hashId === 'string' ? rec.hashId : '';
    const linked = asRecord(rec?.linkedPlanWorkout);
    const workoutName =
      typeof linked?.name === 'string' && linked.name.trim()
        ? linked.name.trim()
        : undefined;
    if (hashId && workoutName) linkedNameByHash.set(hashId, workoutName);
  }
  for (const item of todayList) {
    const rec = asRecord(item);
    const hashId = typeof rec?.hashId === 'string' ? rec.hashId : '';
    const linked = asRecord(rec?.linkedPlanWorkout);
    const workoutName =
      typeof linked?.name === 'string' && linked.name.trim()
        ? linked.name.trim()
        : undefined;
    if (hashId && workoutName && !linkedNameByHash.has(hashId)) {
      linkedNameByHash.set(hashId, workoutName);
    }
  }

  const seen = new Set<string>();
  const merged: Array<ReturnType<typeof compactActivity>> = [];
  for (const rawItem of [...todayList, ...recentList]) {
    const rec = asRecord(rawItem);
    if (!rec) continue;
    const hashId = typeof rec.hashId === 'string' ? rec.hashId : '';
    if (hashId && seen.has(hashId)) continue;
    if (hashId) seen.add(hashId);
    merged.push(
      compactActivity(
        rec,
        timezone,
        projection.date,
        hashId ? linkedNameByHash.get(hashId) : undefined,
      ),
    );
    if (merged.length >= limit) break;
  }
  return merged;
}

function computeSeedRecentTrainingStreak(
  projection: TodaySuggestionConstraintProjection,
) {
  const light = asRecord(projection.lightContext);
  const timezone = projection.timezone ?? 'UTC';
  const todayList = Array.isArray(light?.todayActivities)
    ? light.todayActivities
    : [];
  const recentList = Array.isArray(light?.recentActivities)
    ? light.recentActivities
    : [];
  const seen = new Set<string>();
  const items: Array<{
    sportType?: string | null;
    activityDate?: string | null;
    localDate?: string | null;
    startTime?: string | null;
    timezone?: string | null;
  }> = [];
  for (const rawItem of [...todayList, ...recentList]) {
    const rec = asRecord(rawItem);
    if (!rec) continue;
    const hashId = typeof rec.hashId === 'string' ? rec.hashId : '';
    if (hashId && seen.has(hashId)) continue;
    if (hashId) seen.add(hashId);
    items.push({
      sportType: resolveEffectiveAiSportType(
        typeof rec.sportType === 'string' ? rec.sportType : null,
        typeof rec.sportDefinitionCode === 'string'
          ? rec.sportDefinitionCode
          : null,
      ),
      activityDate:
        typeof rec.activityDate === 'string' ? rec.activityDate : null,
      localDate: typeof rec.localDate === 'string' ? rec.localDate : null,
      startTime: typeof rec.startTime === 'string' ? rec.startTime : null,
      timezone: resolveActivityEffectiveTimezoneFromRow(
        {
          timezone: typeof rec.timezone === 'string' ? rec.timezone : null,
          sportType: typeof rec.sportType === 'string' ? rec.sportType : null,
          sportDefinitionCode:
            typeof rec.sportDefinitionCode === 'string'
              ? rec.sportDefinitionCode
              : null,
          subSport:
            typeof rec.subSport === 'number' && Number.isInteger(rec.subSport)
              ? rec.subSport
              : null,
          activityName:
            typeof rec.title === 'string'
              ? rec.title
              : typeof rec.activityName === 'string'
                ? rec.activityName
                : null,
          startLat:
            typeof rec.startLat === 'number' && Number.isFinite(rec.startLat)
              ? rec.startLat
              : null,
          startLng:
            typeof rec.startLng === 'number' && Number.isFinite(rec.startLng)
              ? rec.startLng
              : null,
          environment:
            typeof rec.environment === 'string' ? rec.environment : null,
          metadata: rec.metadata,
          activitySources: Array.isArray(rec.activitySources)
            ? (rec.activitySources as ActivityTemporalRow['activitySources'])
            : undefined,
        },
        timezone,
      ),
    });
  }
  if (!items.length) return undefined;
  return computeActivityStreakSummary(items, projection.date, timezone);
}

function buildSeedRecentSchedule(
  projection: TodaySuggestionConstraintProjection,
  daysSinceLatestActivity: number | null,
) {
  const light = asRecord(projection.lightContext);
  const sharedFacts = asRecord(light?.sharedFacts);
  const trainingFacts = asRecord(asRecord(sharedFacts?.training)?.facts);
  const currentWeek = asRecord(trainingFacts?.currentWeek);
  const weekDays = Array.isArray(currentWeek?.days) ? currentWeek.days : [];
  const nextWorkouts = Array.isArray(trainingFacts?.nextWorkouts)
    ? trainingFacts.nextWorkouts
    : [];

  const todayDate = projection.date;
  const yesterdayDate = addCalendarDays(todayDate, -1);
  const horizonEnd = addCalendarDays(todayDate, 7);
  const timezone = projection.timezone ?? 'UTC';

  // Build yesterday summary from currentWeek ledger (zero extra DB queries).
  let yesterday:
    | {
        date: string;
        dayOfWeek: string;
        dayOffset: number;
        relativeDay: string;
        actualActivityCount: number;
        workouts: Array<{
          name: string;
          sportType: string;
          plannedDurationMinutes?: number;
          executionState: string;
          completed: boolean;
        }>;
      }
    | undefined;

  const yesterdayRow = weekDays
    .map(asRecord)
    .find((row) => row?.date === yesterdayDate);
  if (yesterdayRow) {
    const rawPlanned = Array.isArray(yesterdayRow.planned)
      ? yesterdayRow.planned
      : [];
    const rawActual = Array.isArray(yesterdayRow.actual)
      ? yesterdayRow.actual
      : [];
    const workouts = rawPlanned
      .map(asRecord)
      .filter((item): item is Record<string, unknown> => Boolean(item))
      .map((item) => {
        const matched = item.matched === true;
        const execInfo = resolveWorkoutExecutionState(
          {
            date: yesterdayDate,
            status: matched ? 'DONE' : 'PLANNED',
            matched,
          },
          todayDate,
        );
        const min =
          typeof item.min === 'number' &&
          Number.isFinite(item.min) &&
          item.min > 0
            ? Math.round(item.min)
            : undefined;
        return {
          name:
            typeof item.name === 'string' && item.name.trim()
              ? item.name.trim()
              : 'Workout',
          sportType:
            typeof item.sport === 'string' && item.sport.trim()
              ? item.sport.trim()
              : 'UNKNOWN',
          ...(min ? { plannedDurationMinutes: min } : {}),
          executionState: execInfo.executionState,
          completed: execInfo.completed,
        };
      });
    if (workouts.length > 0 || rawActual.length > 0) {
      const anchor = relativeDayAnchor(yesterdayDate, todayDate);
      yesterday = {
        date: yesterdayDate,
        dayOfWeek: dayOfWeekLabel(yesterdayDate).dayOfWeek,
        dayOffset: anchor?.dayOffset ?? -1,
        relativeDay: anchor?.relativeDay ?? 'yesterday',
        actualActivityCount: rawActual.length,
        workouts,
      };
    }
  }

  // Collect upcoming workouts within the next 7 days (max 3), deduped and sorted.
  type UpcomingCandidate = {
    dedupeKey: string;
    date: string;
    name: string;
    sportType: string;
    plannedDurationMinutes?: number;
  };
  const upcomingMap = new Map<string, UpcomingCandidate>();
  const addUpcoming = (candidate: UpcomingCandidate) => {
    if (candidate.date <= todayDate || candidate.date > horizonEnd) return;
    if (!upcomingMap.has(candidate.dedupeKey)) {
      upcomingMap.set(candidate.dedupeKey, candidate);
    }
  };

  for (const w of projection.tomorrowWorkouts ?? []) {
    if (w.status === 'MOVED') continue;
    const date = (w.scheduledDate ?? addCalendarDays(todayDate, 1)).slice(
      0,
      10,
    );
    const min =
      typeof w.plannedDurationSeconds === 'number' &&
      Number.isFinite(w.plannedDurationSeconds) &&
      w.plannedDurationSeconds > 0
        ? Math.round(w.plannedDurationSeconds / 60)
        : undefined;
    addUpcoming({
      dedupeKey: w.id || `${date}|${w.name}|${w.sportType}`,
      date,
      name: w.name,
      sportType: w.sportType,
      ...(min ? { plannedDurationMinutes: min } : {}),
    });
  }

  for (const rawDay of weekDays) {
    const day = asRecord(rawDay);
    const date = typeof day?.date === 'string' ? day.date.slice(0, 10) : '';
    if (!date || date <= todayDate || date > horizonEnd) continue;
    const planned = Array.isArray(day?.planned) ? day.planned : [];
    for (const rawWorkout of planned) {
      const w = asRecord(rawWorkout);
      if (!w) continue;
      const id = typeof w.workoutId === 'string' ? w.workoutId : '';
      const name =
        typeof w.name === 'string' && w.name.trim() ? w.name.trim() : 'Workout';
      const sportType =
        typeof w.sport === 'string' && w.sport.trim()
          ? w.sport.trim()
          : 'UNKNOWN';
      const min =
        typeof w.min === 'number' && Number.isFinite(w.min) && w.min > 0
          ? Math.round(w.min)
          : undefined;
      addUpcoming({
        dedupeKey: id || `${date}|${name}|${sportType}`,
        date,
        name,
        sportType,
        ...(min ? { plannedDurationMinutes: min } : {}),
      });
    }
  }

  for (const rawWorkout of nextWorkouts) {
    const w = asRecord(rawWorkout);
    if (!w) continue;
    if (String(w.status ?? '').toUpperCase() === 'MOVED') continue;
    const date =
      typeof w.scheduledDate === 'string' ? w.scheduledDate.slice(0, 10) : '';
    if (!date || date <= todayDate || date > horizonEnd) continue;
    const id = typeof w.id === 'string' ? w.id : '';
    const name =
      typeof w.name === 'string' && w.name.trim() ? w.name.trim() : 'Workout';
    const sportType =
      typeof w.sportType === 'string' && w.sportType.trim()
        ? w.sportType.trim()
        : 'UNKNOWN';
    const sec =
      typeof w.plannedDurationSeconds === 'number' &&
      Number.isFinite(w.plannedDurationSeconds) &&
      w.plannedDurationSeconds > 0
        ? w.plannedDurationSeconds
        : undefined;
    const min = sec ? Math.round(sec / 60) : undefined;
    addUpcoming({
      dedupeKey: id || `${date}|${name}|${sportType}`,
      date,
      name,
      sportType,
      ...(min ? { plannedDurationMinutes: min } : {}),
    });
  }

  const upcomingWorkouts = [...upcomingMap.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 3)
    .map((item) => {
      const anchor = relativeDayAnchor(item.date, todayDate);
      return {
        date: item.date,
        dayOfWeek: dayOfWeekLabel(item.date).dayOfWeek,
        ...(anchor
          ? { dayOffset: anchor.dayOffset, relativeDay: anchor.relativeDay }
          : {}),
        name: item.name,
        sportType: item.sportType,
        ...(item.plannedDurationMinutes
          ? { plannedDurationMinutes: item.plannedDurationMinutes }
          : {}),
      };
    });

  const latestFromActivities = collectLatestActivities(projection, 1)[0];
  const latestActivityDate =
    (latestFromActivities &&
    'localDate' in latestFromActivities &&
    typeof latestFromActivities.localDate === 'string'
      ? latestFromActivities.localDate
      : null) ??
    resolveActivityLocalYmd(
      { startTime: projection.latestActivityAt },
      timezone,
    );

  if (!yesterday && upcomingWorkouts.length === 0) {
    return undefined;
  }

  return {
    ...(yesterday ? { yesterday } : {}),
    ...(upcomingWorkouts.length ? { upcomingWorkouts } : {}),
    ...(latestActivityDate
      ? {
          latestActivityDate,
          ...(daysSinceLatestActivity !== null
            ? { daysSinceLatestActivity }
            : {}),
        }
      : {}),
  };
}

export function buildTodaySuggestionSeedContext(
  projection: TodaySuggestionConstraintProjection,
  triggerReason: TodaySuggestionTriggerReason,
) {
  const light = asRecord(projection.lightContext);
  const sharedFacts = asRecord(light?.sharedFacts);
  const memory = asRecord(sharedFacts?.memory);
  const athleteMemory =
    typeof memory?.markdown === 'string' && memory.markdown.trim()
      ? memory.markdown.trim().slice(0, 3_000)
      : undefined;

  const athleteState =
    projection.coachState?.athleteState ??
    projection.latestAthleteState ??
    asRecord(light?.athleteState);
  const stateValue =
    typeof athleteState?.state === 'string'
      ? athleteState.state.toUpperCase()
      : null;
  const safetyFlags = Array.isArray(athleteState?.safetyFlags)
    ? athleteState.safetyFlags
        .map((flag) => String(flag ?? '').trim())
        .filter(Boolean)
    : [];
  const hasAbnormalState =
    Boolean(projection.highConcern) ||
    safetyFlags.length > 0 ||
    Boolean(stateValue && !NORMAL_ATHLETE_STATES.has(stateValue));
  const safetyAndState = hasAbnormalState
    ? {
        ...(stateValue ? { state: stateValue } : {}),
        ...(typeof athleteState?.decisionReadiness === 'string'
          ? { decisionReadiness: athleteState.decisionReadiness }
          : {}),
        ...(safetyFlags.length ? { safetyFlags } : {}),
        ...(projection.highConcern ? { highConcern: true } : {}),
      }
    : undefined;

  const dayMarkers = (projection.dayMarkers ?? []).map(
    ({ date, type, note }) => ({
      date,
      type,
      ...(note ? { note } : {}),
    }),
  );

  const weatherSource =
    projection.weatherImpact?.status === 'available'
      ? projection.weatherImpact
      : asRecord(light?.weather)?.status === 'available'
        ? asRecord(light?.weather)
        : null;

  const activityCoverage = asRecord(light?.activityCoverage);
  const recordedActivitiesLast35d =
    typeof activityCoverage?.readyCount === 'number'
      ? activityCoverage.readyCount
      : (projection.activityEvidence?.activities?.readyCount ?? 0);
  const daysSinceLatestActivity =
    typeof activityCoverage?.daysSinceLatestReady === 'number'
      ? activityCoverage.daysSinceLatestReady
      : null;
  const sharedMonth = asRecord(
    asRecord(asRecord(sharedFacts?.training)?.facts)?.currentMonth,
  );
  const unscoredCount =
    typeof sharedMonth?.unscoredActivityCount === 'number'
      ? sharedMonth.unscoredActivityCount
      : 0;
  const recentList = Array.isArray(light?.recentActivities)
    ? light.recentActivities
    : [];
  const hasUnscoredActivities =
    unscoredCount > 0 ||
    recentList.some((item) => {
      const rec = asRecord(item);
      return (
        rec &&
        typeof rec.durationMinutes === 'number' &&
        rec.durationMinutes > 0 &&
        rec.actualLoad == null
      );
    });

  const relevantDecisions = Array.isArray(light?.relevantDecisions)
    ? light.relevantDecisions
    : [];
  const activeConstraints = (projection.constraints ?? []).filter(
    (code) => !INTERNAL_OR_NOISE_CONSTRAINTS.has(code),
  );

  const recentTrainingStreak = computeSeedRecentTrainingStreak(projection);
  const adherence = projection.scheduleAdherence;
  const hasPastScheduledAdherence = Boolean(
    adherence &&
    (adherence.last7d.scheduledPastCount > 0 ||
      adherence.last14d.scheduledPastCount > 0),
  );

  const resolvedTimeOfDay = partOfDayFromLocalTime(projection.localTime);
  const recentChatDigest = compactRecentChatDigest(projection.recentChatDigest);
  const baseContext = {
    locale: projection.locale,
    date: projection.date,
    dayOfWeek: dayOfWeekFromYmd(projection.date),
    timezone: projection.timezone ?? 'UTC',
    ...(typeof projection.localTime === 'string' && projection.localTime.trim()
      ? { localTime: projection.localTime.trim() }
      : {}),
    timeOfDay: resolvedTimeOfDay,
    partOfDay: resolvedTimeOfDay,
    ...(Number.isFinite(projection.minutesUntilDayEnd)
      ? { minutesUntilDayEnd: projection.minutesUntilDayEnd }
      : {}),
    ...(projection.edition ? { edition: projection.edition } : {}),
    ...(activeConstraints.length ? { constraints: activeConstraints } : {}),
    activityDataOverview: {
      recordedActivitiesLast35d,
      ...(daysSinceLatestActivity !== null ? { daysSinceLatestActivity } : {}),
      hasUnscoredActivities,
    },
    ...(recentTrainingStreak ? { recentTrainingStreak } : {}),
    ...(hasPastScheduledAdherence ? { scheduleAdherence: adherence } : {}),
    ...(athleteMemory ? { athleteMemory } : {}),
    ...(safetyAndState ? { safetyAndState } : {}),
    ...(dayMarkers.length ? { dayMarkers } : {}),
    ...(weatherSource ? { weather: weatherSource } : {}),
    ...(recentChatDigest.length ? { recentChatDigest } : {}),
    ...(projection.userFeedback
      ? {
          userFeedback: {
            feedback: projection.userFeedback.feedback,
            recordedAt: projection.userFeedback.recordedAt,
          },
        }
      : {}),
    ...(projection.pendingInquiry
      ? { pendingInquiry: { caseId: projection.pendingInquiry.caseId } }
      : {}),
    ...(projection.pendingCalendarDraft
      ? { unconfirmedCalendarDraft: projection.pendingCalendarDraft }
      : {}),
    ...(relevantDecisions.length ? { relevantDecisions } : {}),
  };

  const scheduledToday = (projection.todayWorkouts ?? []).filter(
    (workout) => workout.status !== 'MOVED',
  );
  const compactTodayWorkouts = scheduledToday.map(compactWorkout);
  const compactTomorrowWorkouts = (projection.tomorrowWorkouts ?? [])
    .filter((workout) => workout.status !== 'MOVED')
    .map(compactWorkout);

  let triggerEvent: Record<string, unknown>;
  if (triggerReason === 'ACTIVITY_SYNCED') {
    const latestActivities = collectLatestActivities(projection);
    triggerEvent = {
      reason: 'ACTIVITY_SYNCED',
      latestActivities,
      ...(compactTodayWorkouts.length
        ? { todayWorkouts: compactTodayWorkouts }
        : {}),
    };
  } else if (triggerReason === 'PLAN_CHANGED') {
    const workoutMatching = Array.isArray(light?.workoutMatching)
      ? light.workoutMatching
      : [];
    triggerEvent = {
      reason: 'PLAN_CHANGED',
      todayWorkouts: compactTodayWorkouts,
      tomorrowWorkouts: compactTomorrowWorkouts,
      ...(workoutMatching.length ? { workoutMatching } : {}),
    };
  } else {
    const hasRemaining = scheduledToday.some((workout) =>
      ['PLANNED', 'IN_PROGRESS'].includes(workout.status),
    );
    const allCompleted =
      scheduledToday.length > 0 &&
      scheduledToday.every((workout) => workout.status === 'DONE');
    const todayScheduleState = hasRemaining
      ? 'HAS_WORKOUT'
      : allCompleted
        ? 'COMPLETED'
        : 'UNSCHEDULED';
    const explicitGoal = projection.activePlan?.goal?.trim() || undefined;
    const recentSchedule = buildSeedRecentSchedule(
      projection,
      daysSinceLatestActivity,
    );
    const latestActivities = collectLatestActivities(projection, 3);
    triggerEvent = {
      reason: 'DAY_ROLLOVER',
      todayScheduleState,
      ...(compactTodayWorkouts.length
        ? { todayWorkouts: compactTodayWorkouts }
        : {}),
      ...(compactTomorrowWorkouts.length
        ? { tomorrowWorkouts: compactTomorrowWorkouts }
        : {}),
      ...(recentSchedule ? { recentSchedule } : {}),
      ...(latestActivities.length ? { latestActivities } : {}),
      ...(explicitGoal ? { trainingGoal: explicitGoal } : {}),
    };
  }

  return { baseContext, triggerEvent };
}

function buildTodaySuggestionTaskInstructions(
  projection: TodaySuggestionConstraintProjection,
  triggerReason: TodaySuggestionTriggerReason,
  seedContext: ReturnType<typeof buildTodaySuggestionSeedContext>,
): string {
  const hasDecisions =
    Array.isArray(seedContext.baseContext.relevantDecisions) &&
    seedContext.baseContext.relevantDecisions.length > 0;
  const hasWeather = Boolean(seedContext.baseContext.weather);

  const lines = [
    '# External trigger & personal coach DM',
    'This outreach was triggered by an external training/calendar event (see `triggerEvent`), not by a chat message. Write like the athlete’s dedicated personal endurance coach sending a short, genuine DM—NEVER a system status announcer, diagnostic report, or customer-support bot.',
    '- Always speak directly in first person ("I"). NEVER refer to yourself in the third person ("Trainingload AI", "the coach", "coach suggests"). NEVER open with broadcast phrasing like "Today (Dec 24)..." and NEVER close with generic support sign-offs like "feel free to reach out anytime".',
    '- Take personal coaching ownership: an empty calendar is your responsibility as their coach, not a status log to read back. When the athlete has zero recorded activities and no scheduled workouts, NEVER announce "there are no workouts scheduled today and no recorded activities", and NEVER fabricate a generic filler prescription (like a random 20-30 min walk/jog) when you do not even know their sport—greet them like a real coach taking on a new athlete, own getting their schedule started, and ask directly about their sport, goal, weekly rhythm, or invite them to sync past sessions.',
    '- When real training, recovery, or schedule cues exist, go straight to the concrete change you just noticed, show genuine care, and end with one natural, easy-to-answer question or concrete proposal.',
    '- When `baseContext.scheduleAdherence.staleScheduleSignal === "LIKELY_STALE"`, do NOT mechanically push today’s scheduled workout as if the past week went normally—warmly check in on whether they have been busy, unwell, or unsynced, and offer to adjust or reset the upcoming schedule rhythm together. When `staleScheduleSignal === "UNLINKED_ACTIVITY_PRESENT"`, note that they have been active outside the scheduled workouts rather than assuming they stopped training.',
    '',
    '# Autonomous read-only investigation',
    'Start from `triggerEvent` and `baseContext`. Call read-only tools ONLY when extra detail will materially sharpen your coaching cue—never treat tools as a mandatory checklist:',
    '- On `ACTIVITY_SYNCED`: optionally inspect `activity.byHashId` for workout details, `training.readiness` for fatigue/load trend, `health.summary` (e.g. `days: 7`) for recent sleep/HRV, or `plan.schedule_view` for upcoming sessions.',
    '- On `PLAN_CHANGED` or `DAY_ROLLOVER`: optionally inspect `plan.schedule_view`, `training.readiness`, `health.summary`, `activity.recent`, `calendar.day_markers.list`, or `competition.events.list` when useful.',
    '- When the athlete has zero recorded activities or `baseContext` + `triggerEvent` already give you everything needed, submit directly without redundant tool calls.',
    '',
    '# Calendar-first model & hard guardrails',
    '- The underlying plan container is invisible to the athlete: NEVER mention "Training Plan" or generic container titles (e.g., "your training plan" in any language). Refer directly to today’s/tomorrow’s calendar workouts, actual activities, and recovery.',
    '- NEVER call an unscheduled day (no workouts in `todayWorkouts` and no `REST` day marker) a "planned rest day" or "scheduled rest day"; if relevant, say plainly that nothing is on the calendar yet.',
    '- Respect safety and explicit constraints: never recommend `TRAIN` or `HARD` intensity when today has a `REST`/`SICK`/`INJURED`/`VACATION` marker, under `HIGH_CONCERN`, when today’s scheduled workouts are `COMPLETED`, or after `REST_TODAY`/`TRAINED_ELSEWHERE`/`DATA_PENDING` feedback. Any `TRAIN` duration must fit within `minutesUntilDayEnd`.',
    '- Never quote extreme or low-baseline weekly percentage spikes (such as +150% or higher); describe volume with absolute training load points, session count, or duration instead. Do not fabricate numbers, workouts, URLs, or claim unconfirmed pending draft edits are already applied. NEVER refer to any workout inside `baseContext.unconfirmedCalendarDraft` as a scheduled or planned workout on today’s or tomorrow’s calendar (it is an unconfirmed draft, not on the calendar yet; at most gently mention an unconfirmed draft is waiting for review).',
    '- For activity timestamps, ALWAYS read `localDate`, `dayOfWeek`, `localTime`, `localTimeOfDay` (`predawn`/`early_morning`/`morning`/`afternoon`/`evening`/`late_night`), and `relativeDay` directly—NEVER infer time-of-day or weekday by converting timestamps manually.',
    '- Past workouts (`date < baseContext.date`) with `executionState === "MISSED_OR_UNLINKED"` (or `status === "PLANNED"` and `linkedActivityCount === 0`) were NOT completed—NEVER narrate them as completed sessions (e.g., never say "after yesterday’s easy run"). Before asking about any past `MISSED_OR_UNLINKED` workout, ALWAYS check `baseContext.recentChatDigest` (including `recentTurns`) and `baseContext.athleteMemory` first: if the athlete already explained in recent chat or memory that they missed it, forgot, could not do it, or decided not to make it up, acknowledge that naturally and focus on today’s training—NEVER ask again whether they missed it or forgot to sync. Only if neither recent chat nor memory explains that session, at most ask gently whether they missed / could not do it, or completed it without syncing yet.',
    '- When both `baseContext.recentChatDigest` and `baseContext.athleteMemory` are present, use them together: `recentChatDigest` (`recentTurns`, `summary`, `title`) holds the freshest conversational clarifications, while `athleteMemory` holds durable preferences/goals and short-term `Recent context`; if a newer explicit athlete clarification in `recentChatDigest` updates or conflicts with an older memory note, follow the more recent athlete clarification.',
    '- For upcoming workouts, ALWAYS read server-computed `dayOffset`, `relativeDay`, and `dayOfWeek` directly—only `dayOffset === 1` is tomorrow, only `dayOffset === 2` is the day after tomorrow, and `dayOffset >= 3` MUST state the exact weekday or calendar date instead of "day after tomorrow" (or its locale equivalent).',
    '- When `baseContext.timeOfDay === "predawn"` (00:00–04:59, e.g., an early-morning rollover brief for the new day ahead), treat it as the start of the day—refer to the day as "today" in the athlete’s locale, and NEVER refer to the newly started day as "tonight" or "this evening".',
    '- Respect exact sport and environment semantics: always read `sportDefinitionCode`, `sportType`, and `environment` (`INDOOR`/`VIRTUAL`). NEVER describe `WALKING` or `HIKING` sessions as running/runs, and NEVER describe `INDOOR_CYCLING` / `VIRTUAL` / `INDOOR` sessions (e.g., Zwift or treadmill) as outdoor rides or runs.',
    '- When a recent activity includes `intensityFacts`, NEVER judge it from whole-session average pace or average HR alone: combine `zoneMinutes` (e.g., `hrZ4Plus`, `powerZ4Plus`), peak windows and their timing (`peaks.*.windowMin`), `maxHr` vs `lthr`, `distribution`, and `intensityFactor`/`recoveryHours` to reflect its actual internal structure (such as a late progression finish, threshold stimulus, or hard surges) and recovery demand—and when those numbers stay low and steady, treat it as genuinely easy aerobic work without overstating fatigue.',
    hasWeather
      ? '- Weather is available in `baseContext.weather`: use concise qualitative cues only (never invent exact numbers not present), never make weather primary for indoor/strength/completed sessions, treat `LOW` confidence as light background only, and always let safety constraints override weather.'
      : '- No weather data is available: do not mention, imply, or speculate about weather.',
    '- Never generate or push standalone workouts directly; if the athlete wants to add, move, or edit workouts on their calendar, invite them to reply so you can update it together.',
    '',
    '# Output craft & schema',
    `- Write every athlete-facing field strictly in locale ${projection.locale} (${appLocaleEnglishName(resolveSupportedLocale(projection.locale))}) with zero cross-language mixing.`,
    `- \`headline\`: short, punchy DM title (6-16 characters in CJK or 3-7 words in Latin scripts; hard max ${LIMITS.headline}). No long question sentences and no default container names.`,
    `- \`summary\`: 2-3 tight, warm, natural conversational sentences (around 50-120 characters in CJK or 100-220 characters in Latin scripts; hard max ${LIMITS.summary}). Keep it crisp and human—no metric dumps, no report tone, no section labels.`,
    `- Submit once via \`coach_task_submit_result\` with:\n{"headline":"...","summary":"...","proactiveSignal":{"kind":"OVERLOAD_WARNING|UNPLANNED_TRAINING|POOR_RECOVERY|PLAN_UPDATE|DAILY_BRIEF"},"recommendation":{"kind":"TRAIN|RECOVER|REST|CHECK_IN|SYNC_DATA|ADJUST_PLAN|REVIEW_ACTIVITY","durationMinutes":30,"intensity":"VERY_EASY|EASY|MODERATE|HARD"},"confidence":"HIGH|MEDIUM|LOW","evidenceCodes":["..."],"preferredIntent":"ASK_COACH"}`,
    '- Optional fields: omit `durationMinutes`/`intensity` when not applicable; omit `details`, `uncertainty`, `tags`, `proactiveSignal.suggestedAction`, and `trainingBasis` unless truly needed; set `preferredIntent` to `"ASK_COACH"` (never `CREATE_TODAY_WORKOUT`).',
    ...(hasDecisions
      ? [
          '- `baseContext.relevantDecisions` is present: include `"coachDecisionHandling":[{"decisionId":"...","handling":"FOLLOW|CONDITIONAL|DEPART|HISTORY","reason":"..."}]` for each listed decision (unverified active proposals allow `CONDITIONAL` or `DEPART` only; `DEPART` requires a factual reason).',
        ]
      : []),
    '- If a submission is rejected, fix only the named issue and resubmit.',
    '',
    `TODAY_SUGGESTION_SEED_CONTEXT_BEGIN\n${stableJson(seedContext)}\nTODAY_SUGGESTION_SEED_CONTEXT_END`,
  ];

  return lines.join('\n');
}

export function buildTodaySuggestionDedupeKey(
  projection: Pick<
    TodaySuggestionConstraintProjection,
    'userId' | 'locale' | 'date' | 'whitelistTriggerHash'
  >,
): string {
  return `today-suggestion:${projection.userId}:${projection.locale}:${projection.date}:${projection.whitelistTriggerHash}`;
}

@Injectable()
export class TodaySuggestionAgentService {
  constructor(private readonly ai: AiService) {}

  async run(args: {
    projection: TodaySuggestionConstraintProjection;
    triggerReason?: TodaySuggestionTriggerReason;
    signal?: AbortSignal;
    allowWithoutConsent?: boolean;
    onRunStarted?: (runId: string, attemptId: string) => void;
  }): Promise<TodaySuggestionAgentRun> {
    const { projection } = args;
    const triggerReason =
      args.triggerReason ?? projection.triggerReason ?? 'DAY_ROLLOVER';
    const dedupeKey = buildTodaySuggestionDedupeKey(projection);
    const seedContext = buildTodaySuggestionSeedContext(
      projection,
      triggerReason,
    );

    const result = await this.ai.runBackgroundCoachTask({
      userId: projection.userId,
      lang: projection.locale,
      taskType: 'TODAY_SUGGESTION',
      activeSkillName: null,
      usageKind: AiUsageKind.TODAY_SUGGESTION,
      funding: 'PLATFORM',
      dedupeKey,
      triggerType: 'HOME_TODAY_SUGGESTION',
      triggerRef: `${projection.date}:${projection.locale}:${triggerReason}`,
      allowedToolNames: TODAY_SUGGESTION_ALLOWED_TOOLS,
      requiredToolNames: [],
      signal: args.signal,
      allowWithoutConsent: args.allowWithoutConsent,
      onRunStarted: args.onRunStarted,
      instructions: buildTodaySuggestionTaskInstructions(
        projection,
        triggerReason,
        seedContext,
      ),
      validateResult: (raw) => {
        const draft = validateTodaySuggestionDraftForProjection(
          raw,
          projection,
        );
        if (!todaySuggestionHasExpectedScript(draft, projection.locale)) {
          throw new CoachTaskResultValidationError(
            'TODAY_SUGGESTION_OUTPUT_REJECTED_LANGUAGE',
            'TODAY_SUGGESTION_LANGUAGE_MISMATCH',
            `Rewrite the headline, summary, proactiveSignal.suggestedAction, recommendation details and uncertainty in ${appLocaleEnglishName(resolveSupportedLocale(projection.locale))}. Retain the training facts, metric units and proper names.`,
          );
        }
        return draft;
      },
    });
    return {
      draft: result.result,
      provider: result.provider,
      model: result.model,
      runId: result.runId,
      operationId: result.operationId,
      replayed: result.replayed,
    };
  }
}

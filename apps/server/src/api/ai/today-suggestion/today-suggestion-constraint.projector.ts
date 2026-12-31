import { coachingSemanticValue } from '../core/coach-fact-semantic';
import { CoachFactContextService } from '../core/coach-fact-context.service';
import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  FEATURE_ACCESS_POLICY,
  type FeatureAccessPolicy,
} from '@/access/feature-access-policy.port';
import { featureAllowed } from '@/access/feature-access.types';
import { PlanExecutionContextService } from '@/api/plan/plan-execution-context.service';
import { PlanCalendarDraftService } from '@/api/plan/application/plan-calendar-draft.service';
import { PlanWorkoutRepository } from '@/api/plan/persistence/plan-workout.repository';
import { UserQueryService } from '@/api/user/user-query.service';
import { PrismaService } from '@/prisma/prisma.service';
import type { TodaySuggestionAccessState } from '@shared/ai-today-suggestion-contract';
import type { CalendarWorkingDraft } from '@shared/plan-calendar-draft';
import { sha256Hex, stableJson } from '../core/ai-common.util';
import { extractVisibleCoachMessageText } from '../core/coach-history-messages';
import { CoachAssessmentCaseQueryService } from '../athlete-state/coach-assessment-case-query.service';
import { CoachStateContextService } from '../coach-state-context.service';
import {
  TrainingDataCoverageQueryService,
  toAgentTrainingDataCoverageSnapshot,
} from '../core/training-data-coverage-query.service';
import { ActivityIntensityEvidenceService } from '../core/activity-intensity-evidence.service';
import { WeatherContextService } from '@/weather/weather-context.service';
import type { TodayWeatherLocation } from '@/weather/weather.types';
import { RuntimeCapabilityService } from '@/runtime-capabilities/runtime-capability.service';
import { TodaySuggestionEngagementService } from './today-suggestion-engagement.service';
import {
  isRelevantTodaySuggestionDecision,
  todaySuggestionCoachAvailable,
  TODAY_SUGGESTION_POLICY_VERSION,
} from './today-suggestion.types';
import type {
  TodaySuggestionConstraintCode,
  TodaySuggestionConstraintProjection,
  TodaySuggestionDayMarkerFact,
  TodaySuggestionPendingDraftFact,
  TodaySuggestionPendingDraftItemFact,
  TodaySuggestionRecentChatDigest,
  TodaySuggestionRecentChatTurn,
  TodaySuggestionWorkoutFact,
} from './today-suggestion.types';

import { nextDate, todaySuggestionTimeContext } from './today-suggestion-time';
import { calendarDateInTimezone } from '@/timezone/athlete-timezone';
export {
  todaySuggestionTimeContext,
  todaySuggestionValidUntil,
} from './today-suggestion-time';

const LOW_BASE_PREVIOUS_WEEK_LOAD_THRESHOLD = 50;
const ABSURD_WEEKLY_LOAD_PERCENT_THRESHOLD = 150;
const SPARSE_READY_ACTIVITY_COUNT = 3;
const FRESH_UNCONFIRMED_DRAFT_MAX_AGE_HOURS = 48;
const RECENT_CHAT_DIGEST_WINDOW_DAYS = 7;
const RECENT_CHAT_TURNS_WINDOW_HOURS = 72;
const RECENT_CHAT_DIGEST_MAX_SESSIONS = 2;
const RECENT_CHAT_MESSAGE_QUERY_LIMIT = 40;
const RECENT_CHAT_MAX_TURNS_PER_SESSION = 4;
const RECENT_CHAT_MAX_TURN_CHARS = 180;
const RECENT_CHAT_TOTAL_TURNS_CHAR_BUDGET = 800;
const RECENT_CHAT_MIN_PARTIAL_TURN_CHARS = 40;

function truncateRecentChatTurnText(raw: string, maxChars: number): string {
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;
  if (maxChars <= 1) return normalized.slice(0, Math.max(0, maxChars));
  return `${normalized.slice(0, maxChars - 1).trimEnd()}…`;
}

function toIsoTimestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function toEpochMs(value: Date | string): number {
  return value instanceof Date ? value.getTime() : Date.parse(String(value));
}

function workoutFact(
  workout: Awaited<
    ReturnType<PlanExecutionContextService['buildContext']>
  >['day']['plannedWorkouts'][number],
): TodaySuggestionWorkoutFact {
  return {
    id: workout.id,
    planId: workout.planId ?? null,
    scheduledDate: workout.scheduledDate,
    name:
      String(workout.name ?? '').trim() ||
      String(workout.notes ?? '').trim() ||
      String(workout.text ?? '')
        .trim()
        .slice(0, 100) ||
      'Workout',
    sportType: String(workout.sportType ?? 'UNKNOWN').toUpperCase(),
    status: String(workout.status ?? '').toUpperCase(),
    plannedDurationSeconds: workout.plannedDurationSeconds,
    linkedActivityCount: workout.linkedActivities.length,
    ...(typeof workout.revision === 'number'
      ? { revision: workout.revision }
      : {}),
    ...(workout.updatedAt ? { updatedAt: workout.updatedAt } : {}),
  };
}

function snapshotRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function snapshotDate(snapshot: Record<string, unknown> | null): string | null {
  const raw = snapshot?.scheduledDate;
  if (typeof raw === 'string' && raw.trim()) return raw.trim().slice(0, 10);
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  return null;
}

function snapshotDurationMinutes(
  snapshot: Record<string, unknown> | null,
): number | null {
  if (!snapshot) return null;
  const direct = Number(snapshot.plannedDurationSeconds);
  if (Number.isFinite(direct) && direct > 0) return Math.round(direct / 60);
  const summary = snapshotRecord(snapshot.summary);
  const summarySec = Number(summary?.durationSeconds);
  if (Number.isFinite(summarySec) && summarySec > 0) {
    return Math.round(summarySec / 60);
  }
  return null;
}

function projectPendingCalendarDraft(
  draft: CalendarWorkingDraft | null,
  todayDate: string,
  tomorrowDate: string,
  now = new Date(),
): TodaySuggestionPendingDraftFact | null {
  if (!draft || !Array.isArray(draft.edits) || draft.edits.length === 0) {
    return null;
  }
  const activityTimestamp =
    draft.lastUserEditAt ?? draft.createdAt ?? draft.updatedAt;
  const parsedMs = Date.parse(activityTimestamp);
  const ageHours = Number.isFinite(parsedMs)
    ? Math.max(0, (now.getTime() - parsedMs) / 3_600_000)
    : 0;
  if (ageHours > FRESH_UNCONFIRMED_DRAFT_MAX_AGE_HOURS) {
    return null;
  }
  const windowDates = new Set([todayDate, tomorrowDate]);
  const workouts = draft.workouts ?? {};
  const afterWorkouts = draft.afterWorkouts ?? {};
  const affectingTodayOrTomorrow: TodaySuggestionPendingDraftItemFact[] = [];
  for (const edit of draft.edits) {
    if (edit.kind === 'ADD') {
      const targetDate = edit.targetDate?.slice(0, 10) ?? null;
      if (!targetDate || !windowDates.has(targetDate)) continue;
      const after = snapshotRecord(afterWorkouts[edit.candidateKey]);
      affectingTodayOrTomorrow.push({
        kind: 'ADD',
        id: edit.candidateKey,
        name:
          String(edit.workout?.name ?? '').trim() ||
          String(after?.name ?? '').trim() ||
          null,
        sportType:
          String(edit.workout?.sportType ?? after?.sportType ?? '')
            .trim()
            .toUpperCase() || null,
        originalDate: null,
        targetDate,
        durationMinutes: snapshotDurationMinutes(after),
      });
    } else if (edit.kind === 'UPDATE') {
      const before = snapshotRecord(workouts[edit.workoutId]);
      const after = snapshotRecord(afterWorkouts[edit.workoutId]);
      const originalDate = snapshotDate(before);
      const targetDate = edit.targetDate?.slice(0, 10) ?? originalDate;
      if (
        !(originalDate && windowDates.has(originalDate)) &&
        !(targetDate && windowDates.has(targetDate))
      ) {
        continue;
      }
      affectingTodayOrTomorrow.push({
        kind: 'UPDATE',
        id: edit.workoutId,
        name:
          String(edit.workout?.name ?? '').trim() ||
          String(after?.name ?? before?.name ?? '').trim() ||
          null,
        sportType:
          String(
            edit.workout?.sportType ??
              after?.sportType ??
              before?.sportType ??
              '',
          )
            .trim()
            .toUpperCase() || null,
        originalDate,
        targetDate,
        durationMinutes:
          snapshotDurationMinutes(after) ?? snapshotDurationMinutes(before),
      });
    } else {
      const before = snapshotRecord(workouts[edit.workoutId]);
      const originalDate = snapshotDate(before);
      if (!originalDate || !windowDates.has(originalDate)) continue;
      affectingTodayOrTomorrow.push({
        kind: edit.kind,
        id: edit.workoutId,
        name: String(before?.name ?? '').trim() || null,
        sportType:
          String(before?.sportType ?? '')
            .trim()
            .toUpperCase() || null,
        originalDate,
        targetDate: null,
        durationMinutes: snapshotDurationMinutes(before),
      });
    }
  }
  return {
    draftId: draft.id,
    revision: draft.revision,
    stage: draft.stage,
    confirmed: false,
    ageHours: Math.round(ageHours * 10) / 10,
    note: 'Unconfirmed draft only — NOT on the athlete calendar yet.',
    totalEditCount: draft.edits.length,
    affectingTodayOrTomorrow,
  };
}

function sanitizeLoadForPrompt(
  recentLoad: Record<string, unknown> | null | undefined,
  readyCount: number,
): Record<string, unknown> | null | undefined {
  if (!recentLoad || typeof recentLoad !== 'object') return recentLoad;
  const previousWeekLoad =
    typeof recentLoad.previousWeekLoad === 'number' &&
    Number.isFinite(recentLoad.previousWeekLoad)
      ? recentLoad.previousWeekLoad
      : null;
  const pct =
    typeof recentLoad.weekToDateLoadChangePercent === 'number' &&
    Number.isFinite(recentLoad.weekToDateLoadChangePercent)
      ? recentLoad.weekToDateLoadChangePercent
      : null;
  const suppressPercent =
    readyCount <= SPARSE_READY_ACTIVITY_COUNT ||
    previousWeekLoad === null ||
    previousWeekLoad < LOW_BASE_PREVIOUS_WEEK_LOAD_THRESHOLD ||
    (pct !== null && Math.abs(pct) >= ABSURD_WEEKLY_LOAD_PERCENT_THRESHOLD);
  if (!suppressPercent) return recentLoad;
  return {
    ...recentLoad,
    weekToDateLoadChangePercent: null,
    lowBasePercentSuppressed: true,
  };
}

function computeTrainingFactVersion(input: {
  date: string;
  dayMarkers: Array<{ date: string; type: string; note: string | null }>;
  workouts: Array<{
    id: string;
    scheduledDate: string | null;
    status: string;
    revision?: number | null;
  }>;
  pendingDraft: { id: string; revision: number; stage: string } | null;
  assessment: {
    id: string;
    state: string;
    decisionReadiness: string;
    evidenceHash: string;
  } | null;
}): string {
  const normalizedMarkers = [...input.dayMarkers]
    .map((marker) => ({
      date: marker.date.slice(0, 10),
      type: String(marker.type).toUpperCase(),
      note: marker.note?.trim() || null,
    }))
    .sort((a, b) =>
      `${a.date}:${a.type}:${a.note ?? ''}`.localeCompare(
        `${b.date}:${b.type}:${b.note ?? ''}`,
      ),
    );
  const normalizedWorkouts = [...input.workouts]
    .map((workout) => ({
      id: workout.id,
      scheduledDate: workout.scheduledDate?.slice(0, 10) ?? null,
      status: String(workout.status).toUpperCase(),
      revision: typeof workout.revision === 'number' ? workout.revision : 0,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return sha256Hex(
    stableJson({
      policy: 'today-training-fact-version-v1',
      date: input.date,
      dayMarkers: normalizedMarkers,
      workouts: normalizedWorkouts,
      pendingDraft: input.pendingDraft,
      assessment: input.assessment,
    }),
  );
}

const DAY_MARKER_CONSTRAINT_BY_TYPE: Partial<
  Record<TodaySuggestionDayMarkerFact['type'], TodaySuggestionConstraintCode>
> = {
  REST: 'TODAY_DAY_MARKER_REST',
  SICK: 'TODAY_DAY_MARKER_SICK',
  INJURED: 'TODAY_DAY_MARKER_INJURED',
  VACATION: 'TODAY_DAY_MARKER_VACATION',
};

@Injectable()
export class TodaySuggestionConstraintProjector {
  constructor(
    private readonly planExecution: PlanExecutionContextService,
    private readonly coachState: CoachStateContextService,
    private readonly assessmentCases: CoachAssessmentCaseQueryService,
    private readonly trainingDataCoverage: TrainingDataCoverageQueryService,
    @Optional() _weatherContext: WeatherContextService | undefined,
    private readonly runtimeCapabilities: RuntimeCapabilityService,
    @Inject(FEATURE_ACCESS_POLICY)
    private readonly featureAccess: FeatureAccessPolicy,
    private readonly engagement: TodaySuggestionEngagementService,
    private readonly workouts: PlanWorkoutRepository,
    @Optional() private readonly facts?: CoachFactContextService,
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly calendarDrafts?: PlanCalendarDraftService,
    @Optional() private readonly userQuery?: UserQueryService,
    @Optional()
    private readonly intensityEvidence?: ActivityIntensityEvidenceService,
  ) {}

  async readRecentChatDigest(
    userId: string,
    asOf: Date,
  ): Promise<TodaySuggestionRecentChatDigest[]> {
    if (
      !this.prisma ||
      typeof this.prisma.aiCoachSession?.findMany !== 'function'
    ) {
      return [];
    }
    try {
      const since = new Date(
        asOf.getTime() - RECENT_CHAT_DIGEST_WINDOW_DAYS * 86_400_000,
      );
      const recentTurnCutoffMs =
        asOf.getTime() - RECENT_CHAT_TURNS_WINDOW_HOURS * 3_600_000;
      const recentTurnCutoff = new Date(recentTurnCutoffMs);
      const rows = await this.prisma.aiCoachSession.findMany({
        where: {
          userId,
          type: 'CHAT',
          updatedAt: { gte: since },
          OR: [
            { title: { not: null } },
            { summary: { not: null } },
            { updatedAt: { gte: recentTurnCutoff } },
          ],
        },
        orderBy: { updatedAt: 'desc' },
        take: RECENT_CHAT_DIGEST_MAX_SESSIONS,
        select: {
          id: true,
          title: true,
          summary: true,
          updatedAt: true,
        },
      });
      const sessions = rows ?? [];
      if (!sessions.length) return [];

      const recentSessionIds = sessions
        .filter((row) => {
          const updatedAtMs = toEpochMs(row.updatedAt);
          return (
            typeof row.id === 'string' &&
            row.id.trim().length > 0 &&
            Number.isFinite(updatedAtMs) &&
            updatedAtMs >= recentTurnCutoffMs
          );
        })
        .map((row) => row.id);

      const turnsBySession = new Map<string, TodaySuggestionRecentChatTurn[]>();
      if (
        recentSessionIds.length > 0 &&
        typeof this.prisma.aiCoachMessage?.findMany === 'function'
      ) {
        const messageRows = await this.prisma.aiCoachMessage.findMany({
          where: {
            userId,
            sessionId: { in: recentSessionIds },
            role: { in: ['USER', 'ASSISTANT'] },
          },
          orderBy: [{ createdAt: 'desc' }, { sequence: 'desc' }],
          take: RECENT_CHAT_MESSAGE_QUERY_LIMIT,
          select: {
            sessionId: true,
            role: true,
            content: true,
            message: true,
            sequence: true,
            createdAt: true,
          },
        });

        const grouped = new Map<
          string,
          Array<{
            role: 'USER' | 'ASSISTANT';
            text: string;
            sequence: number;
            createdAt: Date | string;
          }>
        >();
        for (const msg of messageRows ?? []) {
          if (msg.role !== 'USER' && msg.role !== 'ASSISTANT') continue;
          const visibleText = extractVisibleCoachMessageText(msg);
          if (!visibleText) continue;
          const list = grouped.get(msg.sessionId) ?? [];
          list.push({
            role: msg.role,
            text: visibleText,
            sequence:
              typeof msg.sequence === 'number' && Number.isFinite(msg.sequence)
                ? msg.sequence
                : 0,
            createdAt: msg.createdAt,
          });
          grouped.set(msg.sessionId, list);
        }

        let remainingBudget = RECENT_CHAT_TOTAL_TURNS_CHAR_BUDGET;
        for (const sessionId of recentSessionIds) {
          if (remainingBudget <= 0) break;
          const candidates = grouped.get(sessionId);
          if (!candidates?.length) continue;

          // Pick newest turns first within each session, then restore chronological order.
          candidates.sort((a, b) => {
            if (b.sequence !== a.sequence) return b.sequence - a.sequence;
            return toEpochMs(b.createdAt) - toEpochMs(a.createdAt);
          });

          const keptNewestFirst: TodaySuggestionRecentChatTurn[] = [];
          for (const turn of candidates) {
            if (keptNewestFirst.length >= RECENT_CHAT_MAX_TURNS_PER_SESSION) {
              break;
            }
            const boundedText = truncateRecentChatTurnText(
              turn.text,
              RECENT_CHAT_MAX_TURN_CHARS,
            );
            if (!boundedText) continue;
            if (boundedText.length <= remainingBudget) {
              keptNewestFirst.push({
                role: turn.role,
                text: boundedText,
                createdAt: toIsoTimestamp(turn.createdAt),
              });
              remainingBudget -= boundedText.length;
              continue;
            }
            if (remainingBudget >= RECENT_CHAT_MIN_PARTIAL_TURN_CHARS) {
              const partialText = truncateRecentChatTurnText(
                boundedText,
                remainingBudget,
              );
              if (partialText) {
                keptNewestFirst.push({
                  role: turn.role,
                  text: partialText,
                  createdAt: toIsoTimestamp(turn.createdAt),
                });
                remainingBudget -= partialText.length;
              }
            }
            break;
          }

          if (keptNewestFirst.length > 0) {
            turnsBySession.set(sessionId, keptNewestFirst.reverse());
          }
        }
      }

      return sessions
        .map((row) => {
          const title = row.title?.trim().slice(0, 80) || undefined;
          const summary = row.summary?.trim().slice(0, 240) || undefined;
          const recentTurns =
            typeof row.id === 'string' ? turnsBySession.get(row.id) : undefined;
          if (!title && !summary && !recentTurns?.length) return null;
          return {
            ...(title ? { title } : {}),
            ...(summary ? { summary } : {}),
            updatedAt: toIsoTimestamp(row.updatedAt),
            ...(recentTurns?.length ? { recentTurns } : {}),
          };
        })
        .filter((item): item is TodaySuggestionRecentChatDigest =>
          Boolean(item),
        );
    } catch {
      return [];
    }
  }

  private async isAccountDeletionPending(userId: string): Promise<boolean> {
    if (!this.userQuery || typeof this.userQuery.users !== 'function') {
      return false;
    }
    try {
      const user = await this.userQuery.users().findUnique({
        where: { id: userId },
        select: { accountDeletionRequestedAt: true },
      });
      return Boolean(user?.accountDeletionRequestedAt);
    } catch {
      return false;
    }
  }

  async hasFeature(userId: string) {
    const access = await this.featureAccess.evaluate(userId, [
      'ai.todaySuggestion',
    ]);
    return featureAllowed(access, 'ai.todaySuggestion');
  }

  /**
   * Resolve access control cleanly without coupling feature entitlement to user
   * AI consent or touching `t_athlete_memory_document`.
   */
  async resolveAccessState(args: {
    userId: string;
    allowAi: boolean;
  }): Promise<{
    accessState: TodaySuggestionAccessState;
    allowAi: boolean;
    featureAllowed: boolean;
    timezone: string | null;
    aiState: string | undefined;
  }> {
    const [featureAllowedForUser, timezone, deletionPending] =
      await Promise.all([
        this.hasFeature(args.userId),
        typeof this.planExecution?.preferredTimezone === 'function'
          ? this.planExecution.preferredTimezone(args.userId)
          : Promise.resolve(null),
        args.allowAi
          ? this.isAccountDeletionPending(args.userId)
          : Promise.resolve(false),
      ]);
    const allowAi = args.allowAi && !deletionPending;
    const aiState =
      typeof this.runtimeCapabilities?.snapshot === 'function'
        ? this.runtimeCapabilities.snapshot().capabilities.ai.state
        : undefined;
    const aiNotConfigured = [
      'not_configured',
      'disabled',
      'misconfigured',
    ].includes(aiState ?? '');
    const accessState: TodaySuggestionAccessState = !allowAi
      ? 'AI_DISABLED'
      : !featureAllowedForUser
        ? 'ACCESS_DENIED'
        : aiNotConfigured
          ? 'AI_NOT_CONFIGURED'
          : 'ENABLED';
    return {
      accessState,
      allowAi,
      featureAllowed: featureAllowedForUser,
      timezone,
      aiState,
    };
  }

  private async readLightweightTrainingFactVersion(
    userId: string,
    date: string,
  ): Promise<string | null> {
    if (!this.prisma) return null;
    const tomorrowDate = nextDate(date);
    const start = new Date(`${date}T00:00:00Z`);
    const end = new Date(`${tomorrowDate}T00:00:00Z`);
    try {
      const [markers, workouts, draft, assessment] = await Promise.all([
        typeof this.prisma.calendarDayMarker?.findMany === 'function'
          ? this.prisma.calendarDayMarker.findMany({
              where: {
                userId,
                date: { gte: start, lte: end },
              },
              select: { date: true, type: true, note: true },
            })
          : Promise.resolve([]),
        typeof this.workouts?.findMany === 'function'
          ? this.workouts.findMany({
              where: {
                userId,
                scheduledDate: { gte: start, lte: end },
                OR: [{ planId: null }, { plan: { status: 'ACTIVE' } }],
              },
              select: {
                id: true,
                scheduledDate: true,
                status: true,
                revision: true,
              },
            })
          : Promise.resolve([]),
        typeof this.prisma.planCalendarDraft?.findFirst === 'function'
          ? this.prisma.planCalendarDraft.findFirst({
              where: {
                userId,
                current: true,
              },
              orderBy: { updatedAt: 'desc' },
              select: { id: true, revision: true, data: true },
            })
          : Promise.resolve(null),
        typeof this.prisma.athleteStateAssessment?.findFirst === 'function'
          ? this.prisma.athleteStateAssessment.findFirst({
              where: {
                userId,
                supersededAt: null,
                expiresAt: { gt: new Date() },
              },
              orderBy: [{ asOf: 'desc' }, { createdAt: 'desc' }],
              select: {
                id: true,
                state: true,
                decisionReadiness: true,
                evidenceHash: true,
              },
            })
          : Promise.resolve(null),
      ]);
      return computeTrainingFactVersion({
        date,
        dayMarkers: (markers ?? []).map((marker) => ({
          date:
            marker.date instanceof Date
              ? marker.date.toISOString().slice(0, 10)
              : String(marker.date).slice(0, 10),
          type: String(marker.type),
          note: marker.note?.trim() || null,
        })),
        workouts: (workouts ?? []).map((workout) => ({
          id: workout.id,
          scheduledDate:
            workout.scheduledDate instanceof Date
              ? workout.scheduledDate.toISOString().slice(0, 10)
              : workout.scheduledDate
                ? String(workout.scheduledDate).slice(0, 10)
                : null,
          status: String(workout.status),
          revision: workout.revision,
        })),
        pendingDraft: (() => {
          if (!draft) return null;
          const draftData =
            draft.data &&
            typeof draft.data === 'object' &&
            !Array.isArray(draft.data)
              ? (draft.data as { stage?: unknown; edits?: unknown })
              : null;
          const stage =
            typeof draftData?.stage === 'string' ? draftData.stage : '';
          const edits = Array.isArray(draftData?.edits) ? draftData.edits : [];
          if (!edits.length || ['APPLIED', 'DISCARDED'].includes(stage)) {
            return null;
          }
          return { id: draft.id, revision: draft.revision, stage };
        })(),
        assessment: assessment
          ? {
              id: assessment.id,
              state: String(assessment.state),
              decisionReadiness: String(assessment.decisionReadiness),
              evidenceHash: assessment.evidenceHash,
            }
          : null,
      });
    } catch {
      return null;
    }
  }

  async readCacheContext(
    userId: string,
    fallbackTimezone = 'UTC',
  ): Promise<{
    timezone: string | null;
    allowed: boolean;
    featureAllowed: boolean;
    memoryRevision?: string | null;
    trainingFactVersion?: string | null;
  }> {
    const [featureAllowedForUser, timezone] = await Promise.all([
      this.hasFeature(userId),
      this.planExecution.preferredTimezone(userId),
    ]);
    const allowed = todaySuggestionCoachAvailable({
      featureAllowed: featureAllowedForUser,
      aiState: this.runtimeCapabilities.snapshot().capabilities.ai.state,
    });
    if (!allowed || !this.facts) {
      return { timezone, allowed, featureAllowed: featureAllowedForUser };
    }
    const effectiveTimezone = timezone ?? fallbackTimezone;
    const date = calendarDateInTimezone(new Date(), effectiveTimezone);
    const [memoryRevision, trainingFactVersion] = await Promise.all([
      this.facts.memoryRevision(userId, effectiveTimezone).catch(() => null),
      this.prisma
        ? this.readLightweightTrainingFactVersion(userId, date)
        : Promise.resolve(undefined),
    ]);
    return {
      timezone,
      allowed,
      featureAllowed: featureAllowedForUser,
      memoryRevision,
      ...(trainingFactVersion !== undefined ? { trainingFactVersion } : {}),
    };
  }

  async project(args: {
    userId: string;
    locale: string;
    timezone?: string | null;
    location?: TodayWeatherLocation | null;
    allowAi: boolean;
    allowWithoutConsent?: boolean;
    excludeMemorySourceMessageId?: string;
  }): Promise<TodaySuggestionConstraintProjection> {
    const [execution, pendingInquiry, featureAllowedForUser] =
      await Promise.all([
        this.planExecution.buildContext({
          userId: args.userId,
          surface: 'HOME_TODAY',
          timezone: args.timezone,
        }),
        this.assessmentCases.pendingInquiry(args.userId),
        this.hasFeature(args.userId),
      ]);
    const date = execution.anchor.anchorDate;
    const dayAnchoredNow = new Date(Date.parse(`${date}T00:00:00Z`));
    const tomorrowDate = nextDate(date);
    const runtime = this.runtimeCapabilities.snapshot();
    const aiCapability = runtime.capabilities.ai;
    const aiNotConfigured = [
      'not_configured',
      'disabled',
      'misconfigured',
    ].includes(aiCapability.state ?? '');
    const timezone = execution.anchor.timezone;
    const timeContext = todaySuggestionTimeContext(date, timezone);

    // Only build shared AI facts (health/sleep/HRV + athlete.md memory) when
    // user AI consent, feature entitlement, and AI provider config all allow
    // AI generation. Never pass `allowAi: false` on behalf of a free-tier user,
    // which used to overwrite `allowAi` via `sharedFacts.status === 'DISABLED'`
    // and mislabel ACCESS_DENIED as AI_DISABLED.
    const shouldBuildSharedFacts =
      Boolean(this.facts) &&
      args.allowAi &&
      featureAllowedForUser &&
      !aiNotConfigured;

    const [
      coverage,
      rawCoachState,
      userFeedback,
      independent,
      recentActivities,
      rawDayMarkers,
      rawPendingDraft,
      sharedFacts,
      userDeletionRow,
      recentChatDigest,
    ] = await Promise.all([
      this.trainingDataCoverage.activityEvidence({
        userId: args.userId,
        windowDays: 35,
        now: dayAnchoredNow,
      }),
      this.coachState.build({
        userId: args.userId,
        contextId: execution.contextId,
        anchorDate: execution.anchor.anchorDate,
        recentEvents: execution.recentEvents,
      }),
      this.engagement.feedbackForDate(args.userId, execution.anchor.anchorDate),
      this.workouts.findMany({
        where: {
          userId: args.userId,
          planId: null,
          scheduledDate: {
            gte: new Date(`${date}T00:00:00Z`),
            lte: new Date(`${tomorrowDate}T00:00:00Z`),
          },
        },
        orderBy: [{ scheduledDate: 'asc' }, { sessionIndex: 'asc' }],
        select: {
          id: true,
          planId: true,
          scheduledDate: true,
          name: true,
          notes: true,
          text: true,
          sportType: true,
          status: true,
          plannedDurationSeconds: true,
          revision: true,
          updatedAt: true,
          _count: { select: { links: { where: { unlinkedAt: null } } } },
        },
      }),
      this.trainingDataCoverage.recentActivityFacts(
        args.userId,
        new Date(Date.parse(`${date}T00:00:00Z`) - 35 * 86_400_000),
        12,
        timezone,
      ),
      this.prisma?.calendarDayMarker?.findMany
        ? this.prisma.calendarDayMarker.findMany({
            where: {
              userId: args.userId,
              date: {
                gte: new Date(`${date}T00:00:00Z`),
                lte: new Date(`${tomorrowDate}T00:00:00Z`),
              },
            },
            orderBy: [{ date: 'asc' }, { type: 'asc' }],
            select: { date: true, type: true, note: true, updatedAt: true },
          })
        : Promise.resolve([]),
      execution.plan?.id && this.calendarDrafts?.current
        ? this.calendarDrafts
            .current(args.userId, execution.plan.id)
            .then((draft) => ({ status: 'AVAILABLE' as const, draft }))
            .catch(() => ({
              status: 'UNAVAILABLE' as const,
              draft: null,
            }))
        : Promise.resolve({ status: 'AVAILABLE' as const, draft: null }),
      shouldBuildSharedFacts && this.facts
        ? this.facts.build({
            userId: args.userId,
            date,
            timezone: timezone || 'UTC',
            allowAi: true,
            allowWithoutConsent: args.allowWithoutConsent,
            excludeMemorySourceMessageId: args.excludeMemorySourceMessageId,
          })
        : Promise.resolve(null),
      !shouldBuildSharedFacts && args.allowAi
        ? this.isAccountDeletionPending(args.userId)
        : Promise.resolve(false),
      shouldBuildSharedFacts
        ? this.readRecentChatDigest(args.userId, new Date())
        : Promise.resolve([]),
    ]);

    const dayMarkers: TodaySuggestionDayMarkerFact[] = (
      rawDayMarkers ?? []
    ).map((marker) => ({
      date:
        marker.date instanceof Date
          ? marker.date.toISOString().slice(0, 10)
          : String(marker.date).slice(0, 10),
      type: String(
        marker.type,
      ).toUpperCase() as TodaySuggestionDayMarkerFact['type'],
      note: marker.note?.trim() || null,
      updatedAt:
        marker.updatedAt instanceof Date
          ? marker.updatedAt.toISOString()
          : marker.updatedAt
            ? String(marker.updatedAt)
            : null,
    }));
    const pendingCalendarDraftReadStatus = rawPendingDraft.status;
    const pendingCalendarDraft = projectPendingCalendarDraft(
      rawPendingDraft.draft,
      date,
      tomorrowDate,
      new Date(),
    );

    // Strictly separate `allowAi` (user AI consent + not pending deletion) from
    // `featureAllowed` (membership / feature entitlement) and runtime AI key
    // configuration (`AI_NOT_CONFIGURED`).
    const allowAi =
      args.allowAi &&
      !userDeletionRow &&
      (!shouldBuildSharedFacts || sharedFacts?.status !== 'DISABLED');
    const accessState: TodaySuggestionAccessState = !allowAi
      ? 'AI_DISABLED'
      : !featureAllowedForUser
        ? 'ACCESS_DENIED'
        : aiNotConfigured
          ? 'AI_NOT_CONFIGURED'
          : 'ENABLED';

    const coachState = sharedFacts
      ? this.coachState.forFactRevision(
          rawCoachState,
          sharedFacts.revision,
          sharedFacts.memory?.semanticRevision ?? null,
        )
      : rawCoachState;

    // Preserve the latest non-expired AthleteStateAssessment (STRAINED,
    // UNDER_RECOVERED, HIGH_CONCERN, safetyFlags) for the LLM generation
    // context even if daytime health metrics shifted `sharedFacts.revision`.
    const effectiveAthleteState =
      coachState.athleteState ?? rawCoachState.athleteState ?? null;

    const todayWorkouts = execution.day.plannedWorkouts.map(workoutFact);
    const tomorrowWorkouts =
      execution.tomorrow.plannedWorkouts.map(workoutFact);
    for (const row of independent) {
      const scheduledDate =
        row.scheduledDate?.toISOString().slice(0, 10) ?? null;
      const fact: TodaySuggestionWorkoutFact = {
        id: row.id,
        planId: null,
        scheduledDate,
        name:
          row.name?.trim() ||
          row.notes?.trim() ||
          row.text.slice(0, 100) ||
          'Workout',
        sportType: row.sportType,
        status: row.status,
        plannedDurationSeconds: row.plannedDurationSeconds,
        linkedActivityCount: row._count.links,
        revision: row.revision,
        updatedAt: row.updatedAt.toISOString(),
      };
      (scheduledDate === date ? todayWorkouts : tomorrowWorkouts).push(fact);
    }

    const hasActiveProcessing = coverage.activities.processing.some(
      (row) => row.count > 0,
    );
    const needsCoverageDiagnosis =
      !recentActivities.length || hasActiveProcessing;
    const coverageDiagnosis = needsCoverageDiagnosis
      ? toAgentTrainingDataCoverageSnapshot(
          await this.trainingDataCoverage.snapshot({
            userId: args.userId,
            windowDays: 35,
          }),
        )
      : null;
    const isSyncing =
      hasActiveProcessing || Boolean(coverageDiagnosis?.signals.syncInProgress);

    const constraints: TodaySuggestionConstraintCode[] = [];
    const latestRecentActivityAt = recentActivities.reduce<string | null>(
      (latest, activity) => {
        const candidate = activity.startTime ?? null;
        if (!candidate) return latest;
        const candidateMs = Date.parse(candidate);
        if (!Number.isFinite(candidateMs)) return latest;
        if (!latest || candidateMs > Date.parse(latest)) return candidate;
        return latest;
      },
      null,
    );
    const latestReadyAt = (() => {
      const fromCoverage = coverage.activities.latestReadyAt;
      if (!fromCoverage) return latestRecentActivityAt;
      if (!latestRecentActivityAt) return fromCoverage;
      const covMs = Date.parse(fromCoverage);
      const recMs = Date.parse(latestRecentActivityAt);
      if (!Number.isFinite(covMs)) return latestRecentActivityAt;
      if (!Number.isFinite(recMs)) return fromCoverage;
      return recMs > covMs ? latestRecentActivityAt : fromCoverage;
    })();
    const daysSinceLatestReady = latestReadyAt
      ? Math.max(
          0,
          Math.floor(
            (Date.parse(`${date}T00:00:00.000Z`) - Date.parse(latestReadyAt)) /
              86_400_000,
          ),
        )
      : null;
    if (!latestReadyAt) constraints.push('NEVER_RECORDED_ACTIVITY');
    if (daysSinceLatestReady != null && daysSinceLatestReady > 30) {
      constraints.push('LAST_ACTIVITY_OVER_30_DAYS');
    }
    if (hasActiveProcessing) {
      constraints.push('ACTIVITY_PROCESSING_PENDING');
    }
    if (!execution.plan) constraints.push('NO_ACTIVE_PLAN');
    const scheduledToday = todayWorkouts.filter(
      (workout) => workout.status !== 'MOVED',
    );
    if (
      scheduledToday.length > 0 &&
      scheduledToday.every((workout) => workout.status === 'DONE')
    ) {
      constraints.push('TODAY_WORKOUT_COMPLETED');
    }
    if (
      todayWorkouts.some((workout) =>
        ['PLANNED', 'IN_PROGRESS'].includes(workout.status),
      )
    ) {
      constraints.push('TODAY_WORKOUT_AVAILABLE');
    }
    for (const marker of dayMarkers) {
      if (marker.date !== date) continue;
      const code = DAY_MARKER_CONSTRAINT_BY_TYPE[marker.type];
      if (code && !constraints.includes(code)) {
        constraints.push(code);
      }
    }
    if (pendingInquiry) constraints.push('WAITING_FOR_USER');
    if (coverageDiagnosis?.signals.syncInProgress) {
      constraints.push('WAITING_FOR_DATA');
    }
    const relevantDecisions = coachState.decisions.filter(
      isRelevantTodaySuggestionDecision,
    );
    const highConcern =
      String(effectiveAthleteState?.state ?? '').toUpperCase() ===
        'HIGH_CONCERN' ||
      relevantDecisions.some(
        (decision) =>
          decision.riskTier === 'HIGH' &&
          decision.basisCoverage !== 'UNVERIFIED' &&
          decision.stateRole === 'ACTIVE_PROPOSAL' &&
          ['TODAY', 'TOMORROW'].includes(decision.relevance),
      );
    if (highConcern) constraints.push('HIGH_CONCERN');
    if (!allowAi) constraints.push('AI_DISABLED');
    if (!featureAllowedForUser) constraints.push('ACCESS_DENIED');

    const rawDayActivities = [
      ...execution.day.linkedActivities,
      ...execution.day.unlinkedActivities,
    ].sort((left, right) =>
      String(right.startTime ?? '').localeCompare(String(left.startTime ?? '')),
    );
    const intensityFactsByHash =
      allowAi &&
      featureAllowedForUser &&
      this.intensityEvidence &&
      (rawDayActivities.length > 0 || recentActivities.length > 0)
        ? await this.intensityEvidence.loadFactsForActivities(
            args.userId,
            [...rawDayActivities, ...recentActivities],
            3,
          )
        : new Map();
    const dayActivities = rawDayActivities.map((activity) => {
      const intensityFacts = activity.hashId
        ? intensityFactsByHash.get(activity.hashId)
        : undefined;
      return intensityFacts ? { ...activity, intensityFacts } : activity;
    });
    const enrichedRecentActivities = recentActivities.map((activity) => {
      const intensityFacts = activity.hashId
        ? intensityFactsByHash.get(activity.hashId)
        : undefined;
      return intensityFacts ? { ...activity, intensityFacts } : activity;
    });
    const latestActivity = dayActivities[0] ?? null;
    const activeDecision = relevantDecisions.find(
      (decision) => decision.stateRole === 'ACTIVE_PROPOSAL',
    );
    const memoryRevision = sharedFacts?.memory?.semanticRevision;

    // Strict 3-item whitelist trigger anchors:
    //   T1: DAY_ROLLOVER -> `date` (user local calendar date)
    //   T2: ACTIVITY_SYNCED -> `activityTriggerHash` (READY, state=1, non-merged only)
    //   T3: PLAN_CHANGED -> `planTriggerHash` (plan/schedule/dayMarkers/pendingDraft)
    // Explicitly excludes ALL health pushes (steps/calories/stress/sleep/HRV),
    // processing intermediate counts, weatherImpact, localTime, and minutesUntilDayEnd.
    const activityTriggerHash = sha256Hex(
      stableJson({
        readyCount: coverage.activities.readyCount,
        latestReadyAt,
        recentReadyActivityIds: recentActivities
          .map((activity) => activity.hashId)
          .filter(Boolean)
          .sort(),
      }),
    );
    const planTriggerHash = sha256Hex(
      stableJson({
        plan: execution.plan
          ? {
              id: execution.plan.id,
              status: execution.plan.status,
              title: execution.plan.title,
              goal: execution.plan.goal,
              currentWeekIndex: execution.plan.currentWeekIndex,
            }
          : null,
        todayWorkouts: [...todayWorkouts]
          .map((workout) => ({
            id: workout.id,
            status: workout.status,
            scheduledDate: workout.scheduledDate,
            name: workout.name,
            sportType: workout.sportType,
            plannedDurationSeconds: workout.plannedDurationSeconds,
            linkedActivityCount: workout.linkedActivityCount,
            revision: workout.revision ?? 0,
          }))
          .sort((a, b) => a.id.localeCompare(b.id)),
        tomorrowWorkouts: [...tomorrowWorkouts]
          .map((workout) => ({
            id: workout.id,
            status: workout.status,
            scheduledDate: workout.scheduledDate,
            name: workout.name,
            sportType: workout.sportType,
            plannedDurationSeconds: workout.plannedDurationSeconds,
            revision: workout.revision ?? 0,
          }))
          .sort((a, b) => a.id.localeCompare(b.id)),
        dayMarkers: [...dayMarkers]
          .map((marker) => ({
            date: marker.date,
            type: marker.type,
            note: marker.note,
          }))
          .sort((a, b) =>
            `${a.date}:${a.type}:${a.note ?? ''}`.localeCompare(
              `${b.date}:${b.type}:${b.note ?? ''}`,
            ),
          ),
      }),
    );
    const whitelistTriggerHash = sha256Hex(
      stableJson({
        policyVersion: TODAY_SUGGESTION_POLICY_VERSION,
        date,
        activityTriggerHash,
        planTriggerHash,
      }),
    );

    const constraintProjection = {
      constraints: [...constraints]
        .filter(
          (code) =>
            code !== 'ACTIVITY_PROCESSING_PENDING' &&
            code !== 'WAITING_FOR_DATA',
        )
        .sort(),
      athleteState: coachingSemanticValue(effectiveAthleteState),
      pendingQuestionId: pendingInquiry?.questionId ?? null,
      dayMarkers: dayMarkers.map((marker) => ({
        date: marker.date,
        type: marker.type,
        note: marker.note,
      })),
      pendingCalendarDraft: pendingCalendarDraft
        ? {
            draftId: pendingCalendarDraft.draftId,
            revision: pendingCalendarDraft.revision,
            stage: pendingCalendarDraft.stage,
            totalEditCount: pendingCalendarDraft.totalEditCount,
            affectingTodayOrTomorrow:
              pendingCalendarDraft.affectingTodayOrTomorrow,
          }
        : null,
      pendingCalendarDraftReadStatus,
    };
    const continuityProjection = {
      constraints: [...constraints]
        .filter(
          (code) =>
            code !== 'ACTIVITY_PROCESSING_PENDING' &&
            code !== 'WAITING_FOR_DATA',
        )
        .sort(),
      planId: execution.plan?.id ?? null,
      planUpdatedAt: execution.plan?.updatedAt ?? null,
      todayWorkouts: todayWorkouts.map((workout) => ({
        id: workout.id,
        status: workout.status,
        linkedActivityCount: workout.linkedActivityCount,
      })),
      dayMarkers: dayMarkers.map((marker) => ({
        date: marker.date,
        type: marker.type,
        note: marker.note,
      })),
      pendingCalendarDraftRevision: pendingCalendarDraft?.revision ?? null,
      pendingCalendarDraftReadStatus,
      latestReadyAt,
      coachState: coachingSemanticValue(effectiveAthleteState),
      activeDecisionId: activeDecision?.id ?? null,
    };
    const trainingFactVersion =
      this.prisma && pendingCalendarDraftReadStatus === 'AVAILABLE'
        ? computeTrainingFactVersion({
            date,
            dayMarkers,
            workouts: [...todayWorkouts, ...tomorrowWorkouts],
            pendingDraft: pendingCalendarDraft
              ? {
                  id: pendingCalendarDraft.draftId,
                  revision: pendingCalendarDraft.revision,
                  stage: pendingCalendarDraft.stage,
                }
              : null,
            assessment: rawCoachState.athleteState
              ? {
                  id: rawCoachState.athleteState.assessmentId,
                  state: rawCoachState.athleteState.state,
                  decisionReadiness:
                    rawCoachState.athleteState.decisionReadiness,
                  evidenceHash: rawCoachState.athleteState.evidenceHash,
                }
              : null,
          })
        : null;
    // Mode B autonomous agent decides when read tools are needed; never force
    // mandatory tool calls up front.
    const requiredToolNames: string[] = [];
    const edition =
      process.env.DEPLOYMENT_MODE === 'cloud' ? 'cloud' : 'self-host';
    const sanitizedLoad = sanitizeLoadForPrompt(
      execution.recentLoad as Record<string, unknown> | null | undefined,
      coverage.activities.readyCount,
    );
    const scheduleAdherence = execution.scheduleAdherence
      ? {
          ...execution.scheduleAdherence,
          staleScheduleSignal: isSyncing
            ? ('NONE' as const)
            : execution.scheduleAdherence.staleScheduleSignal,
        }
      : undefined;

    return {
      userId: args.userId,
      locale: args.locale,
      date,
      timezone,
      edition,
      allowAi,
      featureAllowed: featureAllowedForUser,
      accessState,
      factHash: whitelistTriggerHash,
      whitelistTriggerHash,
      activityTriggerHash,
      planTriggerHash,
      isSyncing,
      memoryRevision,
      ...(this.prisma ? { trainingFactVersion } : {}),
      aiState: aiCapability.state,
      constraintHash: sha256Hex(stableJson(constraintProjection)),
      continuityHash: sha256Hex(stableJson(continuityProjection)),
      validUntil: timeContext.validUntil,
      localTime: timeContext.localTime,
      minutesUntilDayEnd: timeContext.minutesUntilDayEnd,
      constraints,
      requiredToolNames,
      activePlan: execution.plan
        ? {
            id: execution.plan.id,
            title: execution.plan.title,
            goal: execution.plan.goal,
            currentWeekIndex: execution.plan.currentWeekIndex,
          }
        : null,
      todayWorkouts,
      tomorrowWorkouts,
      dayMarkers,
      pendingCalendarDraft,
      pendingCalendarDraftReadStatus,
      matchingActivityId:
        execution.workoutMatching?.[0]?.activityHashId ?? null,
      latestActivityId:
        latestActivity?.hashId ?? recentActivities[0]?.hashId ?? null,
      latestActivityAt:
        latestActivity?.startTime ??
        recentActivities[0]?.startTime ??
        latestReadyAt,
      todayActivityCount: dayActivities.length,
      coverageDiagnosis,
      activityEvidence: coverage,
      coachState,
      latestAthleteState: rawCoachState.athleteState,
      pendingInquiry: pendingInquiry
        ? {
            caseId: pendingInquiry.caseId,
            questionId: pendingInquiry.questionId,
          }
        : null,
      activeDecisionId: activeDecision?.id ?? null,
      highConcern,
      userFeedback,
      weatherImpact: { status: 'unavailable' as const },
      weatherAttribution: null,
      ...(recentChatDigest.length ? { recentChatDigest } : {}),
      ...(scheduleAdherence ? { scheduleAdherence } : {}),
      lightContext: {
        policyVersion: TODAY_SUGGESTION_POLICY_VERSION,
        sharedFacts,
        workoutMatching: execution.workoutMatching ?? [],
        assessmentCoverage: coachState.assessmentCoverage ?? 'UNVERIFIED',
        assessmentReadStatus: coachState.assessmentReadStatus ?? 'AVAILABLE',
        locale: args.locale,
        date,
        timezone,
        localTime: timeContext.localTime,
        minutesUntilDayEnd: timeContext.minutesUntilDayEnd,
        edition,
        constraints,
        plan: execution.plan
          ? {
              id: execution.plan.id,
              title: execution.plan.title,
              goal: execution.plan.goal,
              currentWeekIndex: execution.plan.currentWeekIndex,
            }
          : null,
        todayWorkouts,
        tomorrowWorkouts,
        dayMarkers: dayMarkers.map(({ date: markerDate, type, note }) => ({
          date: markerDate,
          type,
          note,
        })),
        pendingCalendarDraft,
        pendingCalendarDraftReadStatus,
        planCompletionState: execution.day.completionState,
        todayExecution: {
          remainingWorkoutIds: scheduledToday
            .filter((workout) =>
              ['PLANNED', 'IN_PROGRESS'].includes(workout.status),
            )
            .map((workout) => workout.id),
          movedWorkoutIds: todayWorkouts
            .filter((workout) => workout.status === 'MOVED')
            .map((workout) => workout.id),
          scheduledCount: scheduledToday.length,
          completedCount: scheduledToday.filter(
            (workout) => workout.status === 'DONE',
          ).length,
          remainingCount: scheduledToday.filter((workout) =>
            ['PLANNED', 'IN_PROGRESS'].includes(workout.status),
          ).length,
          skippedCount: scheduledToday.filter(
            (workout) => workout.status === 'SKIPPED',
          ).length,
          recordedActivityCount: dayActivities.length,
        },
        load: sanitizedLoad,
        recentActivity: latestActivity,
        todayActivities: dayActivities,
        recentActivities: enrichedRecentActivities,
        coverageDiagnosis,
        activityCoverage: {
          readyCount: coverage.activities.readyCount,
          latestReadyAt,
          daysSinceLatestReady,
          processingPending: hasActiveProcessing,
        },
        athleteState: effectiveAthleteState,
        pendingInquiry: pendingInquiry
          ? { caseId: pendingInquiry.caseId }
          : null,
        userFeedback,
        relevantDecisions,
        coachDecisionReadStatus: coachState.decisionReadStatus,
        recentReviews: coachState.recentReviews,
        competition: execution.competitionContext,
        weather: { status: 'unavailable' as const },
      },
    };
  }
}

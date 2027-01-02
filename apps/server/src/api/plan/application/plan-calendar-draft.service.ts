import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { CoachDecisionState, CompetitionStatus, Prisma } from '@prisma/client';
import {
  COACH_ENTITY_PROPOSAL_DECISION_TYPES,
  overlayBatchCalendarConflicts,
  type CoachPendingEntityProposal,
  type CoachPendingEntityProposalPayload,
  type CompetitionProposalPayload,
  type DayMarkerProposalPayload,
} from '@shared/coach-pending-proposal';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from '@/prisma/prisma.service';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import {
  isPrismaSerializableConflict,
  withSerializableRetry,
} from '@/prisma/prisma-transaction-errors';
import { WorkoutService } from '@/api/workout/workout.service';
import { WorkoutDefinitionService } from '@/api/workout/workout-definition.service';
import { WorkoutPersistenceService } from '../persistence/workout-persistence.service';
import { PlanStartRepository } from '../persistence/plan-start.repository';
import type { PlanDb } from '../persistence/plan-db';
import { PlanStartService } from './plan-start.service';
import { normalizePlanWorkoutRow } from './plan-row.mapper';
import {
  normalizeWorkoutOrigin,
  workoutImmutabilityReason,
} from './plan-workout-mutability.policy';
import {
  mergeCalendarDraftEdits,
  prepareCalendarDraftOperation,
} from './calendar-draft-operations';
import {
  parseScheduleConstraints,
  createScheduleRuleResolver,
  transitionScheduleMetadata,
  addCalendarDays,
} from '@shared/plan-calendar';
import {
  CALENDAR_CONCURRENT_CONFLICT_CODE,
  type CalendarDraftLoadGuardrailWarning,
  type CalendarDraftLoadPreview,
  type CalendarDraftOperation,
  type CalendarDraftProjectedPmcPoint,
  type CalendarDraftProjectedPmcSummary,
  type CalendarDraftWarning,
  type CalendarDraftWeeklyLoadSummary,
  type CalendarWorkingDraft,
  type CalendarWorkingEdit,
  type CalendarDateContext,
  type RecentlyAppliedCalendarDraft,
} from '@shared/plan-calendar-draft';
import {
  calendarWeekContext,
  calendarWeekRange,
  type CalendarWeekStart,
} from '@shared/calendar-week';
import { PlanLoadEstimatorService } from './plan-load-estimator.service';
import {
  PmcProjectionService,
  type PmcProjectionDraftOverlayEdit,
} from '@/training-load/pmc-projection.service';
import { PMCService } from '@/training-load/pmc.service';
import { UserQueryService } from '@/api/user/user-query.service';
import { readPlanScheduleIssues } from './plan-schedule-error';
import { calendarProposalDates } from './calendar-proposal-dates';
import { dayOfWeekLabel } from '@/api/ai/core/calendar-facts.util';

const json = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const fingerprint = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
@Injectable()
export class PlanCalendarDraftService {
  private readonly logger = new Logger(PlanCalendarDraftService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PlanStartRepository,
    private readonly starts: PlanStartService,
    private readonly workoutService: WorkoutService,
    private readonly workoutDefinitionService: WorkoutDefinitionService,
    private readonly workoutPersistence: WorkoutPersistenceService,
    @Optional() private readonly loadEstimator?: PlanLoadEstimatorService,
    @Optional() private readonly pmcProjection?: PmcProjectionService,
    @Optional() private readonly pmcService?: PMCService,
    @Optional() private readonly users?: UserQueryService,
  ) {}
  private get mapper() {
    return {
      workoutService: this.workoutService,
      workoutDefinitionService: this.workoutDefinitionService,
      workoutPersistence: this.workoutPersistence,
    };
  }
  private transaction<T>(
    userId: string,
    operation: (tx: PlanDb) => Promise<T>,
  ) {
    return withSerializableRetry(() =>
      this.prisma.$transaction(
        async (tx) => {
          await acquireHashtextAdvisoryXactLock(tx, userId);
          return operation(tx);
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          timeout: 60000,
        },
      ),
    );
  }
  private view(row: {
    id: string;
    planId: string;
    revision: number;
    data: Prisma.JsonValue;
    createdAt?: Date;
    updatedAt: Date;
  }): CalendarWorkingDraft {
    const data = row.data as unknown as CalendarWorkingDraft;
    const createdAtIso =
      typeof data.createdAt === 'string' && data.createdAt
        ? data.createdAt
        : row.createdAt instanceof Date
          ? row.createdAt.toISOString()
          : undefined;
    const lastUserEditAtIso =
      typeof data.lastUserEditAt === 'string' && data.lastUserEditAt
        ? data.lastUserEditAt
        : createdAtIso;
    return {
      ...data,
      id: row.id,
      planId: row.planId,
      revision: row.revision,
      ...(createdAtIso ? { createdAt: createdAtIso } : {}),
      ...(lastUserEditAtIso ? { lastUserEditAt: lastUserEditAtIso } : {}),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
  private expiredKeys(
    draft: CalendarWorkingDraft,
    todayYmd: string,
  ): Set<string> {
    const pending = [
      ...draft.edits,
      ...(draft.operation?.edits.slice(draft.operation.completed) ?? []),
    ];
    const expired = new Set<string>();
    for (const edit of pending) {
      const key = edit.kind === 'ADD' ? edit.candidateKey : edit.workoutId;
      const source = (
        draft.workouts[key] as { scheduledDate?: string } | undefined
      )?.scheduledDate?.slice(0, 10);
      const target =
        edit.kind === 'ADD' || edit.kind === 'UPDATE'
          ? edit.targetDate
          : undefined;
      if (
        (source && source < todayYmd) ||
        (target && target < todayYmd)
      )
        expired.add(key);
    }
    return expired;
  }

  private static readonly STALE_EMPTY_DRAFT_AGE_MS = 60_000;
  private static readonly ACTIVE_COACHING_RUN_MAX_AGE_MS = 90_000;
  private static readonly UNCONFIRMED_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  private static readonly ROLLED_OVER_UNCONFIRMED_DRAFT_TTL_MS =
    72 * 60 * 60 * 1000;

  private nowMs(): number {
    return Date.now();
  }

  private nowIso(): string {
    return new Date(this.nowMs()).toISOString();
  }

  private draftLastUserActivityMs(draft: CalendarWorkingDraft): number {
    const candidate = draft.lastUserEditAt ?? draft.createdAt ?? draft.updatedAt;
    const parsed = Date.parse(candidate);
    return Number.isFinite(parsed) ? parsed : this.nowMs();
  }

  /**
   * Resolves a single authoritative clock across both draft writes
   * (`begin`/`patch`/`operate`/`undo`) and TTL reconciliation (`reconcile`),
   * aligned to `workingDraftTimeContext` whenever a caller/test pins a
   * synthetic plan calendar date away from real UTC today.
   */
  private planClockNowMs(timeContext?: {
    date?: string;
    refreshAt?: string;
  }): number {
    const realNow = this.nowMs();
    const realUtcToday = new Date(realNow).toISOString().slice(0, 10);
    if (
      timeContext?.date &&
      /^\d{4}-\d{2}-\d{2}$/.test(timeContext.date) &&
      Math.abs(
        Date.parse(`${timeContext.date}T00:00:00.000Z`) -
          Date.parse(`${realUtcToday}T00:00:00.000Z`),
      ) > 86_400_000
    ) {
      return Date.parse(`${timeContext.date}T12:00:00.000Z`);
    }
    return realNow;
  }

  private async resolvePlanClockIso(
    userId: string,
    planId: string,
    tx: PlanDb,
    knownTimeContext?: { date?: string; refreshAt?: string },
  ): Promise<string> {
    let timeContext = knownTimeContext;
    if (
      !timeContext &&
      typeof this.starts?.workingDraftTimeContext === 'function'
    ) {
      try {
        timeContext = await this.starts.workingDraftTimeContext(
          userId,
          planId,
          tx,
        );
      } catch {
        timeContext = undefined;
      }
    }
    return new Date(this.planClockNowMs(timeContext)).toISOString();
  }

  private isExpiredUnconfirmedDraft(
    draft: CalendarWorkingDraft,
    hasRolledOverExpiredItems: boolean,
    nowMs = this.nowMs(),
  ): boolean {
    if (
      !['READY', 'NEEDS_ATTENTION', 'EDITING', 'ARRANGING'].includes(
        draft.stage,
      )
    ) {
      return false;
    }
    const ageMs = nowMs - this.draftLastUserActivityMs(draft);
    if (ageMs > PlanCalendarDraftService.UNCONFIRMED_DRAFT_TTL_MS) {
      return true;
    }
    if (
      hasRolledOverExpiredItems &&
      ageMs > PlanCalendarDraftService.ROLLED_OVER_UNCONFIRMED_DRAFT_TTL_MS
    ) {
      return true;
    }
    return false;
  }

  private isStaleEmptyDraft(
    draft: CalendarWorkingDraft,
    planNowMs = this.nowMs(),
  ): boolean {
    if (
      draft.stage !== 'EDITING' ||
      draft.edits.length > 0 ||
      Boolean(draft.operation)
    ) {
      return false;
    }
    const hasExplicitActivity = Boolean(
      draft.lastUserEditAt ?? draft.createdAt,
    );
    const activityMs = this.draftLastUserActivityMs(draft);
    const referenceNowMs = hasExplicitActivity ? planNowMs : this.nowMs();
    return (
      !Number.isFinite(activityMs) ||
      referenceNowMs - activityMs >
        PlanCalendarDraftService.STALE_EMPTY_DRAFT_AGE_MS
    );
  }

  private async reconcile(
    userId: string,
    planId?: string,
    options?: { discardStaleEmpty?: boolean },
  ) {
    const discardStaleEmpty = options?.discardStaleEmpty === true;
    // Fast read-only path (READ COMMITTED, no exclusive user lock): only
    // escalate to a user-locked write transaction when expired edits need
    // rollover or a stale empty EDITING zombie draft needs cleanup.
    const initialRows = await this.prisma.planCalendarDraft.findMany({
      where: { userId, ...(planId ? { planId } : {}), current: true },
      orderBy: { updatedAt: 'desc' },
    });
    if (initialRows.length === 0) return [];
    const preview: CalendarWorkingDraft[] = [];
    let needsMaintenance = false;
    for (const row of initialRows) {
      const draft = this.view(row);
      const timeContext = await this.starts.workingDraftTimeContext(
        userId,
        row.planId,
        this.prisma,
      );
      const expiredCount = this.expiredKeys(draft, timeContext.date).size;
      const nowMs = this.planClockNowMs(timeContext);
      if (
        expiredCount > 0 ||
        this.isExpiredUnconfirmedDraft(draft, expiredCount > 0, nowMs) ||
        (discardStaleEmpty && this.isStaleEmptyDraft(draft, nowMs))
      ) {
        needsMaintenance = true;
        break;
      }
      preview.push({ ...draft, timeContext });
    }
    if (!needsMaintenance) return preview;

    const rolledOver = await this.transaction(userId, async (tx) => {
      const rows = await tx.planCalendarDraft.findMany({
        where: { userId, ...(planId ? { planId } : {}), current: true },
        orderBy: { updatedAt: 'desc' },
      });
      const result: Array<{
        draft: CalendarWorkingDraft;
        needsAutoReview: boolean;
      }> = [];
      for (const row of rows) {
        let draft = this.view(row);
        const timeContext = await this.starts.workingDraftTimeContext(
          userId,
          row.planId,
          tx,
        );
        const expired = this.expiredKeys(draft, timeContext.date);
        const nowMs = this.planClockNowMs(timeContext);
        const hadExpired = expired.size > 0;
        let needsAutoReview = false;
        if (hadExpired) {
          await this.invalidateReview(draft, tx);
          draft.edits = mergeCalendarDraftEdits(
            draft.edits,
            draft.operation?.edits.slice(draft.operation.completed) ?? [],
          ).filter(
            (edit) =>
              !expired.has(
                edit.kind === 'ADD' ? edit.candidateKey : edit.workoutId,
              ),
          );
          for (const key of expired) {
            delete draft.workouts[key];
            delete draft.afterWorkouts?.[key];
          }
          draft.operation = undefined;
          draft.issues = undefined;
          draft.warnings = undefined;
          draft.loadPreview = undefined;
          draft.calendarContext = undefined;
          draft.progress = {
            completed: draft.edits.length,
            total: draft.edits.length,
          };
          draft.rollover = {
            date: timeContext.date,
            removedChanges: expired.size,
            previousRevision: draft.revision,
          };
          if (draft.edits.length === 0) {
            draft.stage = 'DISCARDED';
            await this.save(draft, tx, true);
            continue;
          }
        }
        if (this.isExpiredUnconfirmedDraft(draft, hadExpired, nowMs)) {
          if (!hadExpired) {
            await this.invalidateReview(draft, tx);
          }
          draft.stage = 'DISCARDED';
          draft.discardReason = 'EXPIRED_UNCONFIRMED';
          draft.operation = undefined;
          draft.issues = undefined;
          draft.warnings = undefined;
          draft.loadPreview = undefined;
          draft.calendarContext = undefined;
          await this.save(draft, tx, true);
          continue;
        }
        if (hadExpired) {
          draft.stage = 'EDITING';
          draft = await this.save(draft, tx);
          needsAutoReview = draft.edits.length > 0;
        } else if (discardStaleEmpty && this.isStaleEmptyDraft(draft, nowMs)) {
          await this.invalidateReview(draft, tx);
          draft.stage = 'DISCARDED';
          await this.save(draft, tx, true);
          continue;
        }
        result.push({ draft: { ...draft, timeContext }, needsAutoReview });
      }
      return result;
    });

    const settled: CalendarWorkingDraft[] = [];
    for (const item of rolledOver) {
      if (!item.needsAutoReview) {
        settled.push(item.draft);
        continue;
      }
      try {
        const reviewed = await this.review(
          userId,
          item.draft.planId,
          item.draft.id,
          item.draft.revision,
        );
        settled.push({ ...reviewed, timeContext: item.draft.timeContext });
      } catch {
        // Concurrent update or review already progressed this draft; keep latest view.
        settled.push(item.draft);
      }
    }
    return settled;
  }
  async list(userId: string) {
    return (await this.reconcile(userId, undefined, { discardStaleEmpty: true }))
      .filter((d) => d.edits.length > 0 || Boolean(d.operation))
      .map((d) => {
        return {
          id: d.id,
          planId: d.planId,
          title: d.title,
          stage: d.stage,
          revision: d.revision,
          changeCount: d.edits.length,
          updatedAt: d.updatedAt,
          timeContext: d.timeContext,
        };
      });
  }
  async current(userId: string, planId: string) {
    const [draft] = await this.reconcile(userId, planId, {
      discardStaleEmpty: true,
    });
    if (!draft) return null;
    if (draft.review?.coaching) {
      draft.review.coachAssessmentComplete = await this.coachingCompleted(
        userId,
        draft.review.coaching,
        this.prisma,
      );
    }
    draft.calendarContext = await this.contextForDraft(
      userId,
      draft,
      this.prisma,
    );
    return draft;
  }

  async latestRecentlyApplied(
    userId: string,
    planId: string,
    sessionId: string,
    options?: { windowMinutes?: number; nowMs?: number },
  ): Promise<RecentlyAppliedCalendarDraft | null> {
    const normalizedSessionId = String(sessionId ?? '').trim();
    if (!userId || !planId || !normalizedSessionId) return null;
    const windowMinutes = options?.windowMinutes ?? 60;
    const windowMs = Math.max(1, windowMinutes) * 60 * 1000;
    const nowMs = options?.nowMs ?? this.nowMs();
    const rows = await this.prisma.planCalendarDraft.findMany({
      where: {
        userId,
        planId,
        current: null,
        updatedAt: {
          gte: new Date(nowMs - windowMs),
          lt: new Date(nowMs),
        },
      },
      orderBy: { updatedAt: 'desc' },
      take: 50,
    });
    for (const row of rows) {
      const draft = this.view(row);
      if (draft.stage !== 'APPLIED') continue;
      if (String(draft.sourceSessionId ?? '').trim() !== normalizedSessionId) {
        continue;
      }
      const appliedAt =
        typeof draft.appliedAt === 'string' && draft.appliedAt.trim()
          ? draft.appliedAt.trim()
          : draft.updatedAt;
      const appliedAtMs = Date.parse(appliedAt);
      if (
        !Number.isFinite(appliedAtMs) ||
        appliedAtMs >= nowMs ||
        nowMs - appliedAtMs > windowMs
      ) {
        continue;
      }
      const receipt = draft.receipt;
      const receiptCount = receipt
        ? receipt.addedWorkoutCount +
          receipt.changedWorkoutCount +
          receipt.deletedWorkoutCount +
          (receipt.skippedWorkoutCount ?? 0)
        : 0;
      const appliedCount =
        receiptCount > 0 ? receiptCount : draft.edits.length;
      const parts: string[] = [];
      if (receipt?.addedWorkoutCount)
        parts.push(`${receipt.addedWorkoutCount} added`);
      if (receipt?.changedWorkoutCount)
        parts.push(`${receipt.changedWorkoutCount} updated`);
      if (receipt?.deletedWorkoutCount)
        parts.push(`${receipt.deletedWorkoutCount} removed`);
      if (receipt?.skippedWorkoutCount)
        parts.push(`${receipt.skippedWorkoutCount} skipped`);
      const summary = parts.length
        ? `Applied ${appliedCount} calendar change${appliedCount === 1 ? '' : 's'} (${parts.join(', ')})`
        : `Applied ${appliedCount} calendar change${appliedCount === 1 ? '' : 's'}`;
      return {
        id: draft.id,
        appliedAt,
        appliedCount,
        summary,
      };
    }
    return null;
  }

  async dateContext(
    userId: string,
    dates: string[],
    tx: PlanDb = this.prisma,
  ): Promise<CalendarDateContext> {
    const sorted = [...new Set(dates)].sort();
    if (!sorted.length) return { markers: [], competitions: [], conflicts: [] };
    const context = await this.storage.calendarDateContext(
      userId,
      new Date(`${addCalendarDays(sorted[0], -7)}T00:00:00Z`),
      new Date(`${addCalendarDays(sorted.at(-1)!, 7)}T00:00:00Z`),
      tx,
    );
    const markers = context.markers.map((marker) => ({
      ...marker,
      date: marker.date.toISOString().slice(0, 10),
      updatedAt: marker.updatedAt.toISOString(),
    }));
    const competitions = context.competitions.map((event) => ({
      ...event,
      startDate: event.startDate.toISOString().slice(0, 10),
      endDate: (event.endDate ?? event.startDate).toISOString().slice(0, 10),
    }));
    const conflicts: CalendarDateContext['conflicts'] = [];
    for (const date of sorted) {
      for (const marker of markers) {
        if (
          marker.date === date &&
          ['REST', 'SICK', 'INJURED', 'VACATION'].includes(marker.type)
        )
          conflicts.push({
            date,
            kind: marker.type as CalendarDateContext['conflicts'][number]['kind'],
            ...(marker.note ? { title: marker.note } : {}),
          });
      }
      for (const event of competitions)
        if (event.startDate <= date && event.endDate >= date)
          conflicts.push({ date, kind: 'COMPETITION', title: event.title });
    }
    return { markers, competitions, conflicts };
  }

  private async loadPendingConflictProposals(
    userId: string,
    tx: PlanDb,
    pendingProposalIds?: string[],
  ): Promise<Array<Pick<CoachPendingEntityProposal, 'id' | 'payload'>>> {
    const client = tx as PrismaService;
    if (typeof client?.coachDecision?.findMany !== 'function') return [];
    if (!Array.isArray(pendingProposalIds) || pendingProposalIds.length === 0) {
      return [];
    }
    const normalizedIds = Array.from(
      new Set(
        pendingProposalIds
          .filter((v): v is string => typeof v === 'string')
          .map((v) => v.trim())
          .filter(Boolean),
      ),
    );
    if (normalizedIds.length === 0) {
      return [];
    }
    const rows = await client.coachDecision.findMany({
      where: {
        state: CoachDecisionState.PROPOSED,
        decisionType: {
          in: [
            COACH_ENTITY_PROPOSAL_DECISION_TYPES.dayMarkers,
            COACH_ENTITY_PROPOSAL_DECISION_TYPES.competitions,
          ],
        },
        context: { userId },
        id: { in: normalizedIds },
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true, payload: true },
    });
    const parsed: Array<Pick<CoachPendingEntityProposal, 'id' | 'payload'>> = [];
    for (const row of rows) {
      const raw = row.payload as { payload?: unknown } | null;
      const inner = raw?.payload as CoachPendingEntityProposalPayload | undefined;
      if (
        inner &&
        (inner.kind === 'day_marker_update' ||
          inner.kind === 'competition_event_mutation')
      ) {
        parsed.push({ id: row.id, payload: inner });
      }
    }
    return parsed;
  }

  private async validateAndEnrichPendingConflictProposals(
    userId: string,
    proposals: Array<Pick<CoachPendingEntityProposal, 'id' | 'payload'>>,
    base: CalendarDateContext,
    tx: PlanDb,
  ): Promise<Array<Pick<CoachPendingEntityProposal, 'id' | 'payload'>>> {
    if (proposals.length === 0) return proposals;
    const client = tx as PrismaService;

    const markerProposals = proposals.filter(
      (
        item,
      ): item is { id: string; payload: DayMarkerProposalPayload } =>
        item.payload.kind === 'day_marker_update',
    );
    if (markerProposals.length > 0) {
      const allMarkerDates = Array.from(
        new Set(markerProposals.flatMap((item) => item.payload.dates)),
      ).sort();
      const currentByDate = new Map<
        string,
        { type: string; note: string | null; updatedAt: string | null }
      >();
      if (
        allMarkerDates.length > 0 &&
        typeof client?.calendarDayMarker?.findMany === 'function'
      ) {
        const rows = await client.calendarDayMarker.findMany({
          where: {
            userId,
            date: {
              in: allMarkerDates.map((d) => new Date(`${d}T00:00:00.000Z`)),
            },
          },
          orderBy: { date: 'asc' },
        });
        for (const row of rows) {
          currentByDate.set(row.date.toISOString().slice(0, 10), {
            type: String(row.type),
            note: row.note ?? null,
            updatedAt:
              row.updatedAt instanceof Date
                ? row.updatedAt.toISOString()
                : typeof row.updatedAt === 'string'
                  ? row.updatedAt
                  : null,
          });
        }
      } else {
        for (const marker of base.markers) {
          currentByDate.set(marker.date, {
            type: String(marker.type),
            note: marker.note ?? null,
            updatedAt: marker.updatedAt ?? null,
          });
        }
      }

      for (const proposal of markerProposals) {
        const uniqueDates = Array.from(new Set(proposal.payload.dates)).sort();
        if (uniqueDates.length === 0) continue;
        if (!Array.isArray(proposal.payload.existingMarkers)) {
          if (proposal.payload.type === null) {
            const conflictingDate = uniqueDates.find((dateStr) =>
              currentByDate.has(dateStr),
            );
            if (conflictingDate) {
              throw new ConflictException({
                code: 'VERSION_CONFLICT',
                message: `Calendar day marker on ${conflictingDate} changed since proposal preview; refresh and review before confirming`,
              });
            }
          }
          continue;
        }
        const expectedByDate = new Map(
          proposal.payload.existingMarkers.map((item) => [
            item.date,
            {
              type: String(item.type),
              note: item.note ?? null,
              updatedAt: item.updatedAt ?? undefined,
            },
          ]),
        );
        for (const dateStr of uniqueDates) {
          const current = currentByDate.get(dateStr) ?? null;
          const expected = expectedByDate.get(dateStr) ?? null;
          if (!current && !expected) continue;
          if (
            !current ||
            !expected ||
            current.type !== expected.type ||
            current.note !== expected.note ||
            (expected.updatedAt !== undefined &&
              current.updatedAt !== null &&
              current.updatedAt !== expected.updatedAt)
          ) {
            throw new ConflictException({
              code: 'VERSION_CONFLICT',
              message: `Calendar day marker on ${dateStr} changed since proposal preview; refresh and review before confirming`,
            });
          }
        }
      }
    }

    const competitionMutationProposals = proposals.filter(
      (
        item,
      ): item is { id: string; payload: CompetitionProposalPayload } =>
        item.payload.kind === 'competition_event_mutation' &&
        item.payload.action !== 'CREATE',
    );
    const enrichedCompetitionPayloadByProposalId = new Map<
      string,
      CompetitionProposalPayload
    >();
    if (competitionMutationProposals.length > 0) {
      const eventIds: string[] = [];
      for (const proposal of competitionMutationProposals) {
        if (!proposal.payload.eventId || !proposal.payload.expectedVersion) {
          throw new ConflictException({
            code: 'VERSION_CONFLICT',
            message:
              'Competition event proposal is missing eventId or expectedVersion; refresh and review before confirming',
          });
        }
        eventIds.push(proposal.payload.eventId);
      }

      const uniqueEventIds = Array.from(new Set(eventIds));
      if (typeof client?.competitionEvent?.findMany === 'function') {
        const rows = await client.competitionEvent.findMany({
          where: {
            userId,
            id: { in: uniqueEventIds },
          },
          select: {
            id: true,
            title: true,
            startDate: true,
            endDate: true,
            status: true,
            version: true,
            deletedAt: true,
          },
        });
        const byId = new Map(rows.map((row) => [row.id, row]));
        for (const proposal of competitionMutationProposals) {
          const eventId = proposal.payload.eventId!;
          const row = byId.get(eventId);
          if (
            !row ||
            row.deletedAt !== null ||
            row.version !== proposal.payload.expectedVersion ||
            (proposal.payload.action === 'CANCEL' &&
              row.status !== CompetitionStatus.PLANNED) ||
            (proposal.payload.action === 'RESTORE' &&
              row.status !== CompetitionStatus.CANCELLED)
          ) {
            throw new ConflictException({
              code: 'VERSION_CONFLICT',
              message: `Competition event ${eventId} changed since proposal preview; refresh and review before confirming`,
            });
          }
          if (
            proposal.payload.action === 'RESTORE' ||
            proposal.payload.action === 'UPDATE'
          ) {
            const rowStartDate = row.startDate.toISOString().slice(0, 10);
            const rowEndDate = row.endDate
              ? row.endDate.toISOString().slice(0, 10)
              : null;
            enrichedCompetitionPayloadByProposalId.set(proposal.id, {
              ...proposal.payload,
              title: proposal.payload.title ?? row.title,
              startDate: proposal.payload.startDate ?? rowStartDate,
              endDate:
                proposal.payload.endDate !== undefined
                  ? proposal.payload.endDate
                  : rowEndDate,
            });
          }
        }
      } else {
        const baseById = new Map(base.competitions.map((e) => [e.id, e]));
        for (const proposal of competitionMutationProposals) {
          const eventId = proposal.payload.eventId!;
          const existing = baseById.get(eventId);
          if (
            existing &&
            existing.version !== proposal.payload.expectedVersion
          ) {
            throw new ConflictException({
              code: 'VERSION_CONFLICT',
              message: `Competition event ${eventId} changed since proposal preview; refresh and review before confirming`,
            });
          }
        }
      }
    }

    if (enrichedCompetitionPayloadByProposalId.size === 0) {
      return proposals;
    }
    return proposals.map((proposal) => {
      const enriched = enrichedCompetitionPayloadByProposalId.get(proposal.id);
      return enriched ? { id: proposal.id, payload: enriched } : proposal;
    });
  }

  private async contextForDraft(
    userId: string,
    draft: CalendarWorkingDraft,
    tx: PlanDb,
    pendingProposalIds?: string[],
    options?: { validateProposalSnapshots?: boolean },
  ) {
    const dates = draft.edits.flatMap((edit) =>
      edit.kind === 'ADD' || edit.kind === 'UPDATE' ? [edit.targetDate] : [],
    );
    const base = await this.dateContext(userId, dates, tx);
    const loadedPendingProposals = await this.loadPendingConflictProposals(
      userId,
      tx,
      pendingProposalIds,
    );
    const pendingProposals = options?.validateProposalSnapshots
      ? await this.validateAndEnrichPendingConflictProposals(
          userId,
          loadedPendingProposals,
          base,
          tx,
        )
      : loadedPendingProposals;
    const conflicts = pendingProposals.length
      ? overlayBatchCalendarConflicts({
          targetDates: dates,
          baseMarkers: base.markers,
          baseCompetitions: base.competitions,
          proposals: pendingProposals,
        })
      : base.conflicts;
    const context: CalendarDateContext = {
      ...base,
      conflicts,
    };
    const overlayProposalIds = pendingProposals.map((p) => p.id).sort();
    return {
      ...context,
      ...(context.conflicts.length
        ? {
            confirmationToken: fingerprint({
              id: draft.id,
              revision: draft.revision,
              context,
              ...(overlayProposalIds.length ? { overlayProposalIds } : {}),
            }),
          }
        : {}),
    };
  }

  private loadDraftPlanSource(
    planId: string,
    tx: PlanDb,
    options?: {
      fullWorkoutIds?: string[];
      window?: { from: string; to: string };
      includeLinks?: boolean;
    },
  ) {
    if (typeof this.storage.sourceWorkoutsForDraft === 'function') {
      return this.storage.sourceWorkoutsForDraft(planId, tx, options);
    }
    return this.storage.source(planId, tx);
  }

  private async loadFullDraftWorkouts(
    planId: string,
    workoutIds: string[],
    fallbackWorkouts: Array<{ id: string }>,
    tx: PlanDb,
  ) {
    if (typeof this.storage.loadFullWorkoutsByIds === 'function') {
      return this.storage.loadFullWorkoutsByIds(planId, workoutIds, tx);
    }
    const idSet = new Set(workoutIds);
    return fallbackWorkouts.filter((w) => idSet.has(w.id));
  }

  async proposalContext(
    userId: string,
    planId: string,
    referenceId: string,
    payload: Record<string, unknown>,
    tx: PlanDb = this.prisma,
    canonicalProposal = false,
  ) {
    const plan = await this.loadDraftPlanSource(planId, tx);
    if (!plan || plan.userId !== userId)
      throw new NotFoundException('Plan not found');
    const context = await this.dateContext(
      userId,
      calendarProposalDates(payload, plan, canonicalProposal),
      tx,
    );
    const { startConfirmation: _confirmation, ...content } = payload;
    return {
      ...context,
      ...(context.conflicts.length
        ? {
            confirmationToken: fingerprint({
              referenceId,
              payload: content,
              context,
            }),
          }
        : {}),
    };
  }
  async independentDraftContext(
    userId: string,
    draft: { id: string; revision: number; workout: { scheduledDate: string } },
    tx: PlanDb = this.prisma,
  ) {
    const context = await this.dateContext(
      userId,
      [draft.workout.scheduledDate],
      tx,
    );
    return {
      ...context,
      ...(context.conflicts.length
        ? { confirmationToken: fingerprint({ draft, context }) }
        : {}),
    };
  }
  private async coachingCompleted(
    userId: string,
    coaching: { runId: string; attemptId: string },
    tx: PlanDb,
  ) {
    const attempt = await tx.coachRunAttempt.findFirst({
      where: {
        id: coaching.attemptId,
        runId: coaching.runId,
        userId,
      },
      select: {
        id: true,
        status: true,
        heartbeatAt: true,
        startedAt: true,
        endedAt: true,
        run: { select: { status: true } },
      },
    });
    if (!attempt) return true;
    const attemptStatus = String(attempt.status ?? '').toLowerCase();
    const runStatus = String(attempt.run?.status ?? '').toLowerCase();
    if (attemptStatus !== 'running' || (runStatus && runStatus !== 'running')) {
      return true;
    }
    if (attempt.endedAt) return true;
    const lastBeat =
      attempt.heartbeatAt instanceof Date
        ? attempt.heartbeatAt.getTime()
        : attempt.startedAt instanceof Date
          ? attempt.startedAt.getTime()
          : null;
    if (
      lastBeat !== null &&
      Date.now() - lastBeat >
        PlanCalendarDraftService.ACTIVE_COACHING_RUN_MAX_AGE_MS
    ) {
      return true;
    }
    return false;
  }
  private readDraftStage(data: unknown): CalendarWorkingDraft['stage'] | null {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    const stage = (data as { stage?: unknown }).stage;
    return typeof stage === 'string'
      ? (stage as CalendarWorkingDraft['stage'])
      : null;
  }

  private buildDraftChangedException(args: {
    requestedId?: string | null;
    requestedRevision?: number | null;
    current: { id: string; revision: number; data?: unknown } | null;
  }): ConflictException {
    const requestedId = args.requestedId?.trim() || null;
    const current = args.current;
    const currentStage = current ? this.readDraftStage(current.data) : null;
    const conflictCode = !current
      ? 'CALENDAR_DRAFT_NOT_FOUND'
      : requestedId && current.id !== requestedId
        ? 'CALENDAR_DRAFT_ID_MISMATCH'
        : 'CALENDAR_DRAFT_REVISION_MISMATCH';
    return new ConflictException({
      code: 'CALENDAR_DRAFT_CHANGED',
      conflictCode,
      message: 'Reload the current working draft before continuing',
      currentDraftId: current?.id ?? null,
      currentRevision: current?.revision ?? null,
      stage: currentStage,
    });
  }

  private async require(
    userId: string,
    planId: string,
    id: string,
    revision: number,
    tx: PlanDb,
  ) {
    const normalizedId = id.trim();
    const row = normalizedId
      ? await tx.planCalendarDraft.findFirst({
          where: { id: normalizedId, userId, planId, current: true },
        })
      : null;
    if (!row || row.revision !== revision) {
      const current =
        row ??
        (await tx.planCalendarDraft.findFirst({
          where: { userId, planId, current: true },
        }));
      throw this.buildDraftChangedException({
        requestedId: normalizedId,
        requestedRevision: revision,
        current,
      });
    }
    return this.view(row);
  }
  private async requireOrCreate(
    userId: string,
    planId: string,
    id: string | null | undefined,
    revision: number | null | undefined,
    tx: PlanDb,
    sessionId?: string | null,
  ) {
    const normalizedSessionId = String(sessionId ?? '').trim() || undefined;
    const normalizedId = id?.trim() || null;
    if (normalizedId && typeof revision === 'number') {
      const existing = await this.require(
        userId,
        planId,
        normalizedId,
        revision,
        tx,
      );
      if (normalizedSessionId) existing.sourceSessionId = normalizedSessionId;
      return existing;
    }
    const prior = await tx.planCalendarDraft.findFirst({
      where: { userId, planId, current: true },
    });
    if (prior) {
      if (
        (normalizedId && prior.id !== normalizedId) ||
        (typeof revision === 'number' && prior.revision !== revision)
      ) {
        throw this.buildDraftChangedException({
          requestedId: normalizedId,
          requestedRevision: revision,
          current: prior,
        });
      }
      const existing = this.view(prior);
      if (normalizedSessionId) existing.sourceSessionId = normalizedSessionId;
      return existing;
    }
    const plan = await this.storage.findPlan(tx, {
      where: { id: planId, userId },
      select: { title: true, startDate: true },
    });
    if (!plan?.startDate)
      throw new NotFoundException('Scheduled plan not found');
    const nowIso = await this.resolvePlanClockIso(userId, planId, tx);
    return this.view(
      await tx.planCalendarDraft.create({
        data: {
          userId,
          planId,
          data: json({
            title: plan.title,
            stage: 'EDITING',
            edits: [],
            workouts: {},
            progress: { completed: 0, total: 0 },
            ...(normalizedSessionId
              ? { sourceSessionId: normalizedSessionId }
              : {}),
            createdAt: nowIso,
            lastUserEditAt: nowIso,
          }),
        },
      }),
    );
  }
  private async save(draft: CalendarWorkingDraft, tx: PlanDb, close = false) {
    return this.view(
      await tx.planCalendarDraft.update({
        where: { id: draft.id },
        data: {
          revision: { increment: 1 },
          data: json(draft),
          ...(close ? { current: null } : {}),
        },
      }),
    );
  }
  async begin(userId: string, planId: string) {
    const [current] = await this.reconcile(userId, planId);
    if (current) return current;
    return this.transaction(userId, async (tx) => {
      const prior = await tx.planCalendarDraft.findFirst({
        where: { userId, planId, current: true },
      });
      if (prior) return this.view(prior);
      const plan = await this.storage.findPlan(tx, {
        where: { id: planId, userId },
        select: { title: true, startDate: true },
      });
      if (!plan?.startDate)
        throw new NotFoundException('Scheduled plan not found');
      const nowIso = await this.resolvePlanClockIso(userId, planId, tx);
      return this.view(
        await tx.planCalendarDraft.create({
          data: {
            userId,
            planId,
            data: json({
              title: plan.title,
              stage: 'EDITING',
              edits: [],
              workouts: {},
              progress: { completed: 0, total: 0 },
              createdAt: nowIso,
              lastUserEditAt: nowIso,
            }),
          },
        }),
      );
    });
  }
  private extractReviewFailureIssues(
    error: unknown,
    fallbackCode = 'CALENDAR_REVIEW_FAILED',
  ): NonNullable<CalendarWorkingDraft['issues']> {
    const response =
      error instanceof UnprocessableEntityException ||
      error instanceof ConflictException ||
      error instanceof BusinessException
        ? error.getResponse()
        : undefined;
    const body =
      response && typeof response === 'object'
        ? (response as {
            code?: string;
            message?: unknown;
            issues?: unknown[];
            data?: { issues?: unknown[] };
          })
        : undefined;
    const issues =
      error instanceof UnprocessableEntityException
        ? (readPlanScheduleIssues(response) ??
          (body?.code === 'PLAN_QUALITY_INVALID'
            ? (body.issues ?? body.data?.issues)
            : undefined))
        : undefined;
    if (issues?.length) {
      const blocking = issues
        .filter((v) => (v as { severity?: string }).severity !== 'WARNING')
        .slice(0, 100)
        .map((v) => {
          const i = v as {
            code?: string;
            date?: string;
            weekIndex?: number;
            message?: string;
            target?: import('@shared/plan-quality').PlanRepairTarget;
          };
          return {
            code: i.code ?? fallbackCode,
            ...(i.date ? { date: i.date } : {}),
            ...(i.weekIndex ? { weekIndex: i.weekIndex } : {}),
            ...(i.message ? { message: i.message } : {}),
            ...(i.target ? { target: i.target } : {}),
          };
        });
      if (blocking.length) return blocking;
    }
    const rawMessage =
      typeof body?.message === 'string'
        ? body.message
        : Array.isArray(body?.message)
          ? body.message.map(String).join('; ')
          : error instanceof Error
            ? error.message
            : '';
    const trimmed = rawMessage.trim();
    return [
      {
        code: fallbackCode,
        ...(trimmed ? { message: trimmed.slice(0, 400) } : {}),
      },
    ];
  }
  private async invalidateReview(draft: CalendarWorkingDraft, tx: PlanDb) {
    await tx.planProposalPreview.updateMany({
      where: {
        userId: (
          await tx.planCalendarDraft.findUniqueOrThrow({
            where: { id: draft.id },
            select: { userId: true },
          })
        ).userId,
        calendarAdjustmentId: draft.id,
        appliedAt: null,
        discardedAt: null,
      },
      data: { discardedAt: new Date(this.nowMs()) },
    });
    draft.review = undefined;
    draft.checkingCoach = undefined;
  }
  async patch(
    userId: string,
    planId: string,
    id: string | null,
    revision: number | null,
    edits: CalendarWorkingEdit[],
    options?: {
      skipLoadPreview?: boolean;
      cancelWorkoutIds?: string[];
      sessionId?: string | null;
    },
  ) {
    await this.reconcile(userId, planId);
    const { saved, publishedWorkouts } = await this.transaction(
      userId,
      async (tx) => {
      const draft = await this.requireOrCreate(
        userId,
        planId,
        id,
        revision,
        tx,
        options?.sessionId,
      );
      if (
        draft.stage === 'ARRANGING' ||
        (options?.cancelWorkoutIds?.length && draft.stage === 'CHECKING')
      )
        throw new ConflictException({
          code: 'CALENDAR_DRAFT_OPERATION_IN_PROGRESS',
          message: 'A calendar operation is still running',
        });
      if (options?.cancelWorkoutIds?.length) {
        const cancelIds = new Set(options.cancelWorkoutIds);
        for (const workoutId of cancelIds) {
          delete draft.afterWorkouts?.[workoutId];
          delete draft.workouts[workoutId];
        }
        draft.edits = draft.edits.filter(
          (e) =>
            !cancelIds.has(e.kind === 'ADD' ? e.candidateKey : e.workoutId),
        );
        if (draft.warnings?.length) {
          const remaining = draft.warnings.filter(
            (w) =>
              !cancelIds.has(w.draftItemId) &&
              !cancelIds.has(w.existingDraftItemId),
          );
          draft.warnings = remaining.length ? remaining : undefined;
          draft.warningsOmittedCount = undefined;
        }
      }
      const touchedWorkoutIds = [
        ...new Set(
          edits
            .flatMap((e) => (e.kind === 'ADD' ? [] : [e.workoutId]))
            .filter((wid) => wid && !(wid in draft.workouts)),
        ),
      ];
      const plan = await this.loadDraftPlanSource(planId, tx, {
        fullWorkoutIds: touchedWorkoutIds,
      });
      if (!plan || plan.userId !== userId)
        throw new NotFoundException('Plan not found');
      const normalizeName = (name?: string | null) =>
        (name ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
      const existingAddKeys = new Set(
        draft.edits.flatMap((e) => (e.kind === 'ADD' ? [e.candidateKey] : [])),
      );
      const warnings: CalendarDraftWarning[] = [];
      const incoming: CalendarWorkingEdit[] = [];
      for (const edit of edits) {
        const id = edit.kind === 'ADD' ? edit.candidateKey : edit.workoutId;
        let inBatchAddedIndex = -1;
        for (let idx = incoming.length - 1; idx >= 0; idx -= 1) {
          const item = incoming[idx];
          if (item?.kind === 'ADD' && item.candidateKey === id) {
            inBatchAddedIndex = idx;
            break;
          }
        }
        const added =
          (inBatchAddedIndex >= 0 ? incoming[inBatchAddedIndex] : undefined) ??
          draft.edits.find((e) => e.kind === 'ADD' && e.candidateKey === id);
        if (added?.kind === 'ADD' && edit.kind === 'DELETE') {
          if (inBatchAddedIndex >= 0) {
            incoming.splice(inBatchAddedIndex, 1);
          }
          draft.edits = draft.edits.filter(
            (e) => !(e.kind === 'ADD' && e.candidateKey === id),
          );
          delete draft.afterWorkouts?.[id];
          existingAddKeys.delete(id);
          continue;
        }
        let normalized: CalendarWorkingEdit =
          added?.kind === 'ADD' && edit.kind === 'UPDATE'
            ? {
                ...added,
                targetDate: edit.targetDate || added.targetDate,
                workout: edit.workout ?? added.workout,
              }
            : edit;
        if (normalized.kind !== 'ADD') {
          const course = plan.workouts.find((w) => w.id === id);
          if (!course)
            throw new UnprocessableEntityException('Calendar course not found');
          if (
            normalizeWorkoutOrigin((course as { origin?: string | null }).origin) !==
            'TRAININGLOADAI'
          ) {
            throw new UnprocessableEntityException({
              code: 'WORKOUT_READ_ONLY_ORIGIN',
              message:
                'Workouts created by external AI or third-party platforms are read-only in coach drafts. Ask the athlete to delete it directly on the calendar or edit it from its original source.',
            });
          }
          const existingSnapshot = draft.workouts[id] as
            | { revision?: number }
            | undefined;
          const pinnedRevision =
            typeof existingSnapshot?.revision === 'number'
              ? existingSnapshot.revision
              : undefined;
          const effectiveExpectedRevision =
            typeof normalized.expectedRevision === 'number'
              ? normalized.expectedRevision
              : pinnedRevision;
          if (
            typeof effectiveExpectedRevision === 'number' &&
            course.revision !== effectiveExpectedRevision
          )
            throw new ConflictException({
              code: 'CALENDAR_COURSE_CHANGED',
              message: 'The course changed; refresh the calendar',
            });
          const resolvedRevision =
            typeof effectiveExpectedRevision === 'number'
              ? effectiveExpectedRevision
              : course.revision;
          const priorEdit =
            [...incoming]
              .reverse()
              .find((e) => e.kind === 'UPDATE' && e.workoutId === id) ??
            draft.edits.find((e) => e.kind === 'UPDATE' && e.workoutId === id);
          const fallbackDate =
            (priorEdit?.kind === 'UPDATE' ? priorEdit.targetDate : undefined) ??
            course.scheduledDate?.toISOString().slice(0, 10);
          normalized =
            normalized.kind === 'UPDATE'
              ? {
                  ...normalized,
                  expectedRevision: resolvedRevision,
                  targetDate: normalized.targetDate || fallbackDate || '',
                  workout:
                    normalized.workout ??
                    (priorEdit?.kind === 'UPDATE'
                      ? priorEdit.workout
                      : undefined),
                }
              : {
                  ...normalized,
                  expectedRevision: resolvedRevision,
                };
          draft.workouts[id] ??= normalizePlanWorkoutRow(
            course as never,
            this.mapper,
          );
        }
        if (
          normalized.kind === 'ADD' &&
          !existingAddKeys.has(normalized.candidateKey)
        ) {
          const incomingName = normalizeName(normalized.workout.name);
          if (incomingName) {
            // Only flag against already-staged draft edits on the exact same
            // date; multi-week recurring sessions with the same name (e.g.
            // weekly Easy Run 30 min) are normal and must not trigger warnings.
            const duplicate = draft.edits.find(
              (existing) =>
                existing.kind === 'ADD' &&
                existing.candidateKey !== normalized.candidateKey &&
                existing.targetDate === normalized.targetDate &&
                existing.workout.sportType === normalized.workout.sportType &&
                normalizeName(existing.workout.name) === incomingName,
            );
            if (duplicate?.kind === 'ADD') {
              warnings.push({
                code: 'SIMILAR_PENDING_ADD_EXISTS',
                draftItemId: normalized.candidateKey,
                existingDraftItemId: duplicate.candidateKey,
                existingDate: duplicate.targetDate,
                targetDate: normalized.targetDate,
                name: normalized.workout.name ?? '',
                sportType: normalized.workout.sportType,
                message: `A similar pending ADD "${duplicate.workout.name}" (${duplicate.workout.sportType}) already exists on ${duplicate.targetDate} with draftItemId "${duplicate.candidateKey}". If you intended to revise it, cancel the duplicate and update draftItemId "${duplicate.candidateKey}".`,
              });
            }
          }
        }
        if (
          normalized.kind !== 'DELETE' &&
          normalized.kind !== 'SKIP' &&
          normalized.workout
        ) {
          const resolved = this.workoutDefinitionService.resolve(
            normalized.workout.definition,
            { sportType: normalized.workout.sportType },
          );
          const before = draft.workouts[id] as
            | Record<string, unknown>
            | undefined;
          const preservedPoolLength =
            normalized.workout.poolLength !== undefined
              ? normalized.workout.poolLength
              : normalized.workout.sportType === 'SWIM'
                ? ((before?.poolLength as number | null | undefined) ?? null)
                : null;
          const preservedPoolLengthUnit =
            normalized.workout.poolLengthUnit !== undefined
              ? normalized.workout.poolLengthUnit
              : normalized.workout.sportType === 'SWIM'
                ? ((before?.poolLengthUnit as string | null | undefined) ?? null)
                : null;
          (draft.afterWorkouts ??= {})[id] = {
            ...before,
            id,
            planId,
            scheduledDate: normalized.targetDate,
            dayOffset: 0,
            weekIndex: 1,
            dayIndex: 1,
            sessionIndex: 1,
            status: 'PLANNED',
            revision: before?.revision ?? 0,
            ...(normalized.kind === 'ADD'
              ? { capabilities: { skip: false, delete: true, postpone: true } }
              : {}),
            sportType: normalized.workout.sportType,
            sportDefinitionCode: normalized.workout.sportDefinitionCode,
            name: normalized.workout.name,
            notes: normalized.workout.notes,
            poolLength: preservedPoolLength ?? null,
            poolLengthUnit: preservedPoolLengthUnit ?? null,
            text: resolved.text,
            structureKind: resolved.kind,
            dslVersion: resolved.version,
            structure: resolved.structure,
            summary: resolved.summary,
          };
        } else if (
          normalized.kind === 'UPDATE' &&
          draft.afterWorkouts?.[id] &&
          normalized.targetDate
        ) {
          (draft.afterWorkouts[id] as { scheduledDate: string }).scheduledDate =
            normalized.targetDate;
        }
        incoming.push(normalized);
      }
      draft.edits = mergeCalendarDraftEdits(draft.edits, incoming).filter(
        (e) =>
          e.kind !== 'UPDATE' ||
          e.workout ||
          (draft.workouts[e.workoutId] as { scheduledDate?: string })
            ?.scheduledDate !== e.targetDate,
      );
      await this.invalidateReview(draft, tx);
      draft.stage = 'EDITING';
      draft.review = undefined;
      draft.issues = undefined;
      const MAX_DRAFT_WARNINGS = 5;
      draft.warnings = warnings.length
        ? warnings.slice(0, MAX_DRAFT_WARNINGS)
        : undefined;
      draft.warningsOmittedCount =
        warnings.length > MAX_DRAFT_WARNINGS
          ? warnings.length - MAX_DRAFT_WARNINGS
          : undefined;
      draft.loadPreview = undefined;
      draft.lastUserEditAt = await this.resolvePlanClockIso(userId, planId, tx);
      draft.progress = {
        completed: draft.edits.length,
        total: draft.edits.length,
      };
      return {
        saved: await this.save(draft, tx),
        publishedWorkouts: plan.workouts,
      };
    });
    if (options?.skipLoadPreview) {
      return saved;
    }
    return this.persistLoadPreviewAfterCommit(
      userId,
      planId,
      saved,
      publishedWorkouts,
    );
  }
  /** Resume the frozen operation rather than selecting or postponing a second time. */
  async operate(
    userId: string,
    planId: string,
    id: string | null,
    revision: number | null,
    key: string,
    operation: CalendarDraftOperation,
    progress?: (draft: CalendarWorkingDraft) => Promise<void>,
    signal?: AbortSignal,
    options?: { sessionId?: string | null },
  ) {
    await this.reconcile(userId, planId);
    const hash = fingerprint(operation);
    const draft = await this.transaction(userId, async (tx) => {
      const current = await this.requireOrCreate(
        userId,
        planId,
        id,
        revision,
        tx,
        options?.sessionId,
      );
      const completed = current.operationHistory?.find((o) => o.key === key);
      if (completed) {
        if (completed.fingerprint !== hash)
          throw new ConflictException('Operation key was already used');
        return current;
      }
      if (
        current.operation &&
        current.operation.key !== key &&
        current.stage === 'ARRANGING'
      )
        throw new ConflictException(
          'Resume the unfinished calendar operation first',
        );
      if (current.operation?.key === key) {
        if (current.operation.fingerprint !== hash)
          throw new ConflictException('Operation key was already used');
        return current;
      }
      const plan = await this.loadDraftPlanSource(planId, tx, {
        includeLinks: true,
      });
      if (!plan?.startDate || plan.userId !== userId)
        throw new NotFoundException('Scheduled plan not found');
      const metadata = plan.generationMetadata as Record<
        string,
        unknown
      > | null;
      const constraints = parseScheduleConstraints(
        metadata?.scheduleConstraints,
      );
      const timeContext = await this.starts.workingDraftTimeContext(
        userId,
        planId,
        tx,
      );
      const zone = timeContext.timeZone;
      const today = timeContext.date;
      const start = plan.startDate.toISOString().slice(0, 10);
      const nextConstraints = operation.fixedRestWeekdays
        ? {
            version: 1 as const,
            revision: (constraints?.revision ?? 0) + 1,
            calendarTimeZone: zone,
            fixedRestWeekdays: operation.fixedRestWeekdays,
            unavailableDates: constraints?.unavailableDates ?? [],
            availableDateOverrides: constraints?.availableDateOverrides ?? [],
            effectiveFrom: today > start ? today : start,
            confirmation: { source: 'USER' as const, reference: key },
          }
        : (current.rules?.scheduleConstraints ?? constraints);
      const effectiveRules = current.rules?.scheduleConstraints
        ? transitionScheduleMetadata(
            metadata,
            current.rules.scheduleConstraints,
            current.rules.qualityContractTransition ?? { mode: 'INHERIT' },
          )
        : metadata;
      const resolveRules = createScheduleRuleResolver(
        operation.fixedRestWeekdays
          ? transitionScheduleMetadata(metadata, nextConstraints!, {
              mode: 'INHERIT',
            })
          : effectiveRules,
      );
      const result = prepareCalendarDraftOperation(
        plan.workouts.flatMap((w) => {
          if (!w.scheduledDate) return [];
          const immutabilityReason = workoutImmutabilityReason({
            planStatus: plan.status,
            workoutStatus: w.status,
            scheduledDateYmd: w.scheduledDate.toISOString().slice(0, 10),
            athleteTodayYmd: today,
            activeActivityLinkCount: w.links.length,
            workoutOrigin: (w as { origin?: string | null }).origin,
            pendingSupersessionYmd:
              plan.supersededBy &&
              ['SCHEDULED', 'ACTIVE'].includes(plan.supersededBy.status)
                ? plan.supersededBy.startDate?.toISOString().slice(0, 10)
                : null,
          });
          return [
            {
              id: w.id,
              revision: w.revision,
              date: w.scheduledDate.toISOString().slice(0, 10),
              sportType: w.sportType,
              mutable: !immutabilityReason,
              immutabilityReason,
            },
          ];
        }),
        current.edits,
        operation,
        {
          start,
          today,
          fixedRestWeekdays: nextConstraints?.fixedRestWeekdays ?? [],
          unavailableDates: nextConstraints?.unavailableDates ?? [],
          constraintsAt: (date) => resolveRules(date).constraints,
        },
      );
      if (!result.edits.length)
        throw new UnprocessableEntityException({
          code: 'CALENDAR_NO_CHANGES',
          message: 'No eligible courses require this change',
          selected: result.selected,
          protected: result.protected,
          protectedCourses: result.protectedCourses,
        });
      const selected = new Set(
        result.edits.flatMap((e) => (e.kind === 'ADD' ? [] : [e.workoutId])),
      );
      for (const w of plan.workouts) {
        if (!selected.has(w.id)) continue;
        const existingSnapshot = current.workouts[w.id] as
          | { revision?: number }
          | undefined;
        if (
          typeof existingSnapshot?.revision === 'number' &&
          existingSnapshot.revision !== w.revision
        ) {
          throw new ConflictException({
            code: 'CALENDAR_COURSE_CHANGED',
            message: 'The course changed; refresh the calendar',
          });
        }
      }
      const missingSelectedIds = [...selected].filter(
        (wid) => !(wid in current.workouts),
      );
      if (missingSelectedIds.length) {
        const fullSelected = await this.loadFullDraftWorkouts(
          planId,
          missingSelectedIds,
          plan.workouts,
          tx,
        );
        for (const w of fullSelected) {
          current.workouts[w.id] ??= normalizePlanWorkoutRow(
            w as never,
            this.mapper,
          );
        }
      }
      current.protectedWorkouts = result.protectedCourses.length
        ? result.protectedCourses
        : undefined;
      if (operation.fixedRestWeekdays)
        current.rules = {
          scheduleConstraints: nextConstraints!,
          qualityContractTransition: { mode: 'INHERIT' },
        };
      current.operation = {
        key,
        fingerprint: hash,
        edits: result.edits,
        completed: 0,
      };
      current.progress = { total: result.edits.length, completed: 0 };
      current.stage = 'ARRANGING';
      current.lastUserEditAt = await this.resolvePlanClockIso(
        userId,
        planId,
        tx,
        timeContext,
      );
      await this.invalidateReview(current, tx);
      current.review = undefined;
      current.issues = undefined;
      return this.save(current, tx);
    });
    await progress?.(draft);
    if (draft.operationHistory?.some((o) => o.key === key)) return draft;
    return this.finishOperation(userId, planId, draft, progress, signal);
  }
  async resume(
    userId: string,
    planId: string,
    id: string,
    revision: number,
    progress?: (draft: CalendarWorkingDraft) => Promise<void>,
    signal?: AbortSignal,
    coaching?: { runId: string; attemptId: string },
  ) {
    await this.reconcile(userId, planId);
    const draft = await this.transaction(userId, (tx) =>
      this.require(userId, planId, id, revision, tx),
    );
    if (draft.stage === 'CHECKING')
      return this.review(userId, planId, id, revision, coaching);
    return this.finishOperation(userId, planId, draft, progress, signal);
  }
  private async finishOperation(
    userId: string,
    planId: string,
    draft: CalendarWorkingDraft,
    progress?: (draft: CalendarWorkingDraft) => Promise<void>,
    signal?: AbortSignal,
  ) {
    const id = draft.id;
    const key = draft.operation?.key;
    const hash = draft.operation?.fingerprint;
    while (
      draft.operation &&
      draft.operation.completed < draft.operation.edits.length
    ) {
      signal?.throwIfAborted();
      draft = await this.transaction(userId, async (tx) => {
        const current = await this.require(
          userId,
          planId,
          id,
          draft.revision,
          tx,
        );
        const op = current.operation!;
        const next = op.edits.slice(op.completed, op.completed + 4);
        const previousAdditions = current.edits.filter((edit) => edit.kind === 'ADD');
        current.edits = mergeCalendarDraftEdits(current.edits, next);
        for (const before of previousAdditions) {
          const after = current.edits.find((edit) => edit.kind === 'ADD' && edit.candidateKey === before.candidateKey);
          if (!after) delete current.afterWorkouts?.[before.candidateKey];
          else if (after.kind === 'ADD' && current.afterWorkouts?.[before.candidateKey])
            (current.afterWorkouts[before.candidateKey] as { scheduledDate: string }).scheduledDate = after.targetDate;
        }
        op.completed += next.length;
        current.progress.completed = op.completed;
        if (op.completed === op.edits.length) {
          current.stage = 'EDITING';
          current.operationHistory = [
            ...(current.operationHistory ?? []),
            { key: key!, fingerprint: hash! },
          ].slice(-100);
          current.operation = undefined;
        }
        return this.save(current, tx);
      });
      await progress?.(draft);
    }
    return draft;
  }
  async review(
    userId: string,
    planId: string,
    id: string,
    revision: number,
    coaching?: { runId: string; attemptId: string },
  ) {
    await this.reconcile(userId, planId);
    // The visible checking state is committed before validation starts.
    const checking = await this.transaction(userId, async (tx) => {
      const draft = await this.require(userId, planId, id, revision, tx);
      if (draft.stage === 'ARRANGING' || !draft.edits.length)
        throw new ConflictException({
          code: 'CALENDAR_DRAFT_OPERATION_IN_PROGRESS',
          message: 'Finish arranging courses before review',
        });
      const checkingCoach =
        coaching ?? draft.checkingCoach ?? draft.review?.coaching;
      await this.invalidateReview(draft, tx);
      draft.checkingCoach = checkingCoach;
      draft.stage = 'CHECKING';
      draft.issues = undefined;
      return this.save(draft, tx);
    });
    let committed: {
      saved: CalendarWorkingDraft;
      publishedWorkouts: Array<{
        id: string;
        scheduledDate: Date | null;
        status: string;
        sportType: string;
        estimatedLoad?: number | null;
      }>;
    };
    try {
      committed = await this.transaction(
        userId,
        async (tx) => {
          const draft = await this.require(
            userId,
            planId,
            id,
            checking.revision,
            tx,
          );
          const versionId = randomUUID();
          await this.starts.reviewWorkingCalendarDraft(
            userId,
            planId,
            id,
            versionId,
            draft.revision,
            draft.edits.map((e) =>
              e.kind === 'SKIP' ? { ...e, kind: 'DELETE' as const } : e,
            ),
            draft.rules,
            tx,
            draft.edits.flatMap((e) => (e.kind === 'SKIP' ? [e.workoutId] : [])),
          );
          draft.stage = 'READY';
          draft.review = {
            adjustmentId: id,
            versionId,
            revision: draft.revision + 1,
            ...(draft.checkingCoach
              ? { coaching: draft.checkingCoach, coachAssessmentComplete: false }
              : {}),
          };
          draft.checkingCoach = undefined;
          draft.calendarContext = await this.contextForDraft(
            userId,
            { ...draft, revision: draft.revision + 1 },
            tx,
          );
          const reviewDates = [
            draft.timeContext?.date ?? this.nowIso().slice(0, 10),
            ...draft.edits.flatMap((e) =>
              e.kind === 'ADD' || e.kind === 'UPDATE' ? [e.targetDate] : [],
            ),
            ...Object.values(draft.workouts ?? {}).flatMap((w) => {
              const d = (w as { scheduledDate?: string | null })?.scheduledDate;
              return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d)
                ? [d.slice(0, 10)]
                : [];
            }),
          ].sort();
          const plan = await this.loadDraftPlanSource(planId, tx, {
            window: {
              from: addCalendarDays(reviewDates[0], -14),
              to: addCalendarDays(reviewDates[reviewDates.length - 1], 28),
            },
          });
          draft.loadPreview = undefined;
          return {
            saved: await this.save(draft, tx),
            publishedWorkouts: plan?.workouts ?? [],
          };
        },
      );
    } catch (error) {
      return this.transaction(userId, async (tx) => {
        const draft = await this.require(
          userId,
          planId,
          id,
          checking.revision,
          tx,
        );
        draft.stage = 'NEEDS_ATTENTION';
        draft.review = undefined;
        draft.issues = this.extractReviewFailureIssues(error);
        return this.save(draft, tx);
      });
    }
    try {
      return await this.persistLoadPreviewAfterCommit(
        userId,
        planId,
        committed.saved,
        committed.publishedWorkouts,
      );
    } catch (error) {
      this.logger.warn(
        `Non-fatal load preview failure after draft review commit (draft=${committed.saved.id}): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return committed.saved;
    }
  }
  async undo(
    userId: string,
    planId: string,
    id: string,
    revision: number,
    workoutIds: string[],
    options?: { sessionId?: string | null },
  ) {
    await this.reconcile(userId, planId);
    return this.transaction(userId, async (tx) => {
      const draft = await this.require(userId, planId, id, revision, tx);
      if (['ARRANGING', 'CHECKING'].includes(draft.stage))
        throw new ConflictException({
          code: 'CALENDAR_DRAFT_OPERATION_IN_PROGRESS',
          message: 'Wait for the current operation before undoing changes',
        });
      const normalizedSessionId = String(options?.sessionId ?? '').trim();
      if (normalizedSessionId) {
        draft.sourceSessionId = normalizedSessionId;
      }
      const ids = new Set(workoutIds);
      for (const workoutId of ids) {
        delete draft.afterWorkouts?.[workoutId];
        delete draft.workouts[workoutId];
      }
      draft.edits = draft.edits.filter(
        (e) => !ids.has(e.kind === 'ADD' ? e.candidateKey : e.workoutId),
      );
      if (draft.warnings?.length) {
        const remaining = draft.warnings.filter(
          (w) => !ids.has(w.draftItemId) && !ids.has(w.existingDraftItemId),
        );
        draft.warnings = remaining.length ? remaining : undefined;
      }
      await this.invalidateReview(draft, tx);
      draft.issues = undefined;
      draft.progress = {
        completed: draft.edits.length,
        total: draft.edits.length,
      };
      if (!draft.edits.length) {
        draft.stage = 'DISCARDED';
        draft.loadPreview = undefined;
        return this.save(draft, tx, true);
      }
      draft.lastUserEditAt = await this.resolvePlanClockIso(userId, planId, tx);
      draft.stage = 'EDITING';
      return this.save(draft, tx);
    });
  }

  /**
   * Computes read-only load & PMC preview strictly outside any write
   * transaction so single-connection PGlite pools (Desktop) can never deadlock
   * on re-entrant queries (`userSetting`, `pMC`, `pmcProjection`), while
   * persisting the enriched payload in-place without incrementing `revision`.
   */
  private async persistLoadPreviewAfterCommit(
    userId: string,
    planId: string,
    saved: CalendarWorkingDraft,
    publishedWorkouts: Array<{
      id: string;
      scheduledDate: Date | null;
      status: string;
      sportType: string;
      estimatedLoad?: number | null;
    }>,
  ): Promise<CalendarWorkingDraft> {
    if (!saved.edits.length) return saved;
    const loadPreview = await this.computeLoadPreview(
      userId,
      planId,
      saved,
      publishedWorkouts,
    );
    if (!loadPreview) return saved;
    const enriched: CalendarWorkingDraft = { ...saved, loadPreview };
    if (typeof this.prisma.planCalendarDraft?.updateMany === 'function') {
      await this.prisma.planCalendarDraft.updateMany({
        where: { id: saved.id, revision: saved.revision },
        data: { data: json(enriched) },
      });
    }
    return enriched;
  }

  private async computeLoadPreview(
    userId: string,
    planId: string,
    draft: CalendarWorkingDraft,
    publishedWorkouts: Array<{
      id: string;
      scheduledDate: Date | null;
      status: string;
      sportType: string;
      estimatedLoad?: number | null;
    }>,
    tx?: PlanDb,
  ): Promise<CalendarDraftLoadPreview | undefined> {
    if (!draft.edits.length) return undefined;
    try {
      const round1 = (value: number) => Math.round(value * 10) / 10;
      const isExecutableStatus = (status?: string | null) =>
        status === 'PLANNED' || status === 'IN_PROGRESS';
      const todayYmd =
        draft.timeContext?.date ?? this.nowIso().slice(0, 10);
      const weekStartPref: CalendarWeekStart =
        (await this.users?.getPreferredCalendarWeekStart?.(userId, tx)) ??
        'monday';

      // 1. Estimate load for ADD and updated workouts via PlanLoadEstimatorService
      const estimateTargets: Array<{
        key: string;
        sportType: string;
        structureKind?: string | null;
        text?: string | null;
        structure?: import('@shared/workout-structure').WorkoutStructure | null;
        durationSeconds?: number | null;
        plannedSessionRpe?: number | null;
      }> = [];
      for (const edit of draft.edits) {
        if (edit.kind === 'DELETE' || edit.kind === 'SKIP') continue;
        const key = edit.kind === 'ADD' ? edit.candidateKey : edit.workoutId;
        const after = draft.afterWorkouts?.[key] as
          | {
              sportType?: string;
              structureKind?: string | null;
              text?: string | null;
              structure?:
                | import('@shared/workout-structure').WorkoutStructure
                | null;
              plannedDurationSeconds?: number | null;
              summary?: { durationSeconds?: number | null } | null;
              plannedSessionRpe?: number | null;
              estimatedLoad?: number | null;
            }
          | undefined;
        if (!after) continue;
        if (edit.kind === 'ADD' || Boolean(edit.workout)) {
          estimateTargets.push({
            key,
            sportType: after.sportType || edit.workout?.sportType || 'UNKNOWN',
            structureKind:
              after.structureKind ?? edit.workout?.definition?.kind ?? 'ENDURANCE',
            text: after.text ?? null,
            structure: after.structure ?? null,
            durationSeconds:
              after.plannedDurationSeconds ??
              after.summary?.durationSeconds ??
              null,
            plannedSessionRpe: after.plannedSessionRpe ?? null,
          });
        }
      }

      const estimatedByKey = new Map<string, number | null>();
      if (this.loadEstimator && estimateTargets.length > 0) {
        const estimates = await this.loadEstimator.estimateForViewerWorkouts(
          userId,
          estimateTargets,
          { tx },
        );
        for (let i = 0; i < estimateTargets.length; i += 1) {
          const raw = estimates[i]?.estimatedLoad;
          const load =
            typeof raw === 'number' && Number.isFinite(raw)
              ? round1(raw)
              : null;
          estimatedByKey.set(estimateTargets[i].key, load);
          const after = draft.afterWorkouts?.[estimateTargets[i].key] as
            | Record<string, unknown>
            | undefined;
          if (after) {
            after.estimatedLoad = load;
          }
        }
      }

      const publishedById = new Map(
        publishedWorkouts.map((w) => [w.id, w] as const),
      );
      const existingLoadOf = (workoutId: string): number => {
        const published = publishedById.get(workoutId);
        if (
          typeof published?.estimatedLoad === 'number' &&
          Number.isFinite(published.estimatedLoad)
        ) {
          return published.estimatedLoad;
        }
        const before = draft.workouts?.[workoutId] as
          | { estimatedLoad?: number | null }
          | undefined;
        if (
          typeof before?.estimatedLoad === 'number' &&
          Number.isFinite(before.estimatedLoad)
        ) {
          return before.estimatedLoad;
        }
        return 0;
      };
      const afterLoadOf = (edit: CalendarWorkingEdit): number | null => {
        if (edit.kind === 'DELETE' || edit.kind === 'SKIP') return 0;
        const key = edit.kind === 'ADD' ? edit.candidateKey : edit.workoutId;
        if (estimatedByKey.has(key)) return estimatedByKey.get(key) ?? null;
        const after = draft.afterWorkouts?.[key] as
          | { estimatedLoad?: number | null }
          | undefined;
        if (
          typeof after?.estimatedLoad === 'number' &&
          Number.isFinite(after.estimatedLoad)
        ) {
          return after.estimatedLoad;
        }
        if (edit.kind === 'UPDATE' && !edit.workout) {
          return existingLoadOf(edit.workoutId);
        }
        return null;
      };

      // 2. Collect affected calendar weeks & compute weekly load delta + rampPct
      const weekMap = new Map<string, { weekStart: string; weekEnd: string }>();
      const registerDateWeek = (ymd?: string | null) => {
        if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return;
        const range = calendarWeekRange(ymd, weekStartPref);
        weekMap.set(range.from, { weekStart: range.from, weekEnd: range.to });
      };
      const calendarCtx = calendarWeekContext(todayYmd, weekStartPref);
      const editTargetDates = new Set<string>();
      for (const edit of draft.edits) {
        if (edit.kind === 'ADD') {
          registerDateWeek(edit.targetDate);
          editTargetDates.add(edit.targetDate);
        } else if (edit.kind === 'UPDATE') {
          const orig = publishedById
            .get(edit.workoutId)
            ?.scheduledDate?.toISOString()
            .slice(0, 10);
          registerDateWeek(orig);
          registerDateWeek(edit.targetDate);
          editTargetDates.add(edit.targetDate);
        } else {
          const orig = publishedById
            .get(edit.workoutId)
            ?.scheduledDate?.toISOString()
            .slice(0, 10);
          registerDateWeek(orig);
        }
      }
      const sortedWeeks = [...weekMap.values()].sort((a, b) =>
        a.weekStart.localeCompare(b.weekStart),
      );
      if (!sortedWeeks.length) {
        sortedWeeks.push({
          weekStart: calendarCtx.currentWeek.from,
          weekEnd: calendarCtx.currentWeek.to,
        });
      }

      const earliestWeekStart = sortedWeeks[0].weekStart;
      const pmcFrom = addCalendarDays(earliestWeekStart, -7);
      const pmcSlice = this.pmcService
        ? await this.pmcService.getStoredSliceAsOf({
            userId,
            asOfDate: new Date(`${todayYmd}T00:00:00Z`),
            fromDate: new Date(`${pmcFrom}T00:00:00Z`),
          })
        : null;
      const pmcDailyRows = pmcSlice?.daily ?? [];
      const sumPmcRange = (from: string, to: string) =>
        pmcDailyRows.reduce((sum, row) => {
          const ymd = row.date.toISOString().slice(0, 10);
          if (ymd < from || ymd > to) return sum;
          return sum + (Number.isFinite(row.dailyValue) ? row.dailyValue : 0);
        }, 0);

      const deltaByWeek = new Map<string, number>();
      const unestimatedByWeek = new Map<string, number>();
      let totalUnestimatedCount = 0;
      let estimatedLoadDelta = 0;
      const overlayEdits: PmcProjectionDraftOverlayEdit[] = [];

      for (const edit of draft.edits) {
        if (edit.kind === 'ADD') {
          const load = afterLoadOf(edit);
          const weekStart = calendarWeekRange(edit.targetDate, weekStartPref).from;
          if (load == null) {
            unestimatedByWeek.set(
              weekStart,
              (unestimatedByWeek.get(weekStart) ?? 0) + 1,
            );
            totalUnestimatedCount += 1;
          } else {
            deltaByWeek.set(
              weekStart,
              (deltaByWeek.get(weekStart) ?? 0) + load,
            );
            estimatedLoadDelta += load;
          }
          overlayEdits.push({
            kind: 'ADD',
            targetDate: edit.targetDate,
            sportType: edit.workout.sportType,
            estimatedLoad: load,
            approximate: true,
          });
        } else if (edit.kind === 'DELETE' || edit.kind === 'SKIP') {
          const published = publishedById.get(edit.workoutId);
          const origDate = published?.scheduledDate?.toISOString().slice(0, 10);
          const oldLoad = existingLoadOf(edit.workoutId);
          if (
            origDate &&
            origDate >= todayYmd &&
            isExecutableStatus(published?.status)
          ) {
            const weekStart = calendarWeekRange(origDate, weekStartPref).from;
            deltaByWeek.set(weekStart, (deltaByWeek.get(weekStart) ?? 0) - oldLoad);
            estimatedLoadDelta -= oldLoad;
          }
          overlayEdits.push({
            kind: 'DELETE',
            workoutId: edit.workoutId,
          });
        } else if (edit.kind === 'UPDATE') {
          const published = publishedById.get(edit.workoutId);
          const origDate = published?.scheduledDate?.toISOString().slice(0, 10);
          const oldLoad = existingLoadOf(edit.workoutId);
          const wasExecutable = isExecutableStatus(published?.status);
          const nextLoad = afterLoadOf(edit);
          const hasContentUpdate = Boolean(edit.workout);
          if (origDate && origDate >= todayYmd && wasExecutable) {
            const origWeek = calendarWeekRange(origDate, weekStartPref).from;
            deltaByWeek.set(origWeek, (deltaByWeek.get(origWeek) ?? 0) - oldLoad);
            estimatedLoadDelta -= oldLoad;
          }
          const targetWeek = calendarWeekRange(edit.targetDate, weekStartPref).from;
          if (wasExecutable || hasContentUpdate) {
            if (nextLoad == null) {
              if (hasContentUpdate) {
                unestimatedByWeek.set(
                  targetWeek,
                  (unestimatedByWeek.get(targetWeek) ?? 0) + 1,
                );
                totalUnestimatedCount += 1;
              } else {
                deltaByWeek.set(
                  targetWeek,
                  (deltaByWeek.get(targetWeek) ?? 0) + oldLoad,
                );
                estimatedLoadDelta += oldLoad;
              }
            } else {
              deltaByWeek.set(
                targetWeek,
                (deltaByWeek.get(targetWeek) ?? 0) + nextLoad,
              );
              estimatedLoadDelta += nextLoad;
            }
          }
          overlayEdits.push({
            kind: 'UPDATE',
            workoutId: edit.workoutId,
            targetDate: edit.targetDate,
            sportType: edit.workout?.sportType ?? published?.sportType ?? null,
            estimatedLoad: hasContentUpdate ? nextLoad : (nextLoad ?? oldLoad),
            approximate: hasContentUpdate,
          });
        }
      }

      const weekPlannedBaseline = (from: string, to: string) =>
        publishedWorkouts.reduce((sum, w) => {
          const ymd = w.scheduledDate?.toISOString().slice(0, 10);
          if (!ymd || ymd < from || ymd > to) return sum;
          if (ymd < todayYmd || !isExecutableStatus(w.status)) return sum;
          return (
            sum +
            (typeof w.estimatedLoad === 'number' && Number.isFinite(w.estimatedLoad)
              ? w.estimatedLoad
              : 0)
          );
        }, 0);

      const weeklyLoads: CalendarDraftWeeklyLoadSummary[] = [];
      const draftTotalByWeekStart = new Map<string, number>();

      for (const week of sortedWeeks) {
        const actualEnd = week.weekEnd < todayYmd ? week.weekEnd : todayYmd;
        const actualLoad =
          week.weekStart <= todayYmd
            ? Math.round(sumPmcRange(week.weekStart, actualEnd))
            : 0;
        const plannedLoad = Math.round(
          weekPlannedBaseline(week.weekStart, week.weekEnd),
        );
        const deltaLoad = Math.round(deltaByWeek.get(week.weekStart) ?? 0);
        const draftTotalLoad = Math.max(0, actualLoad + plannedLoad + deltaLoad);
        draftTotalByWeekStart.set(week.weekStart, draftTotalLoad);

        const prevWeek = calendarWeekRange(week.weekStart, weekStartPref, -1);
        const prevBaseline = draftTotalByWeekStart.has(prevWeek.from)
          ? draftTotalByWeekStart.get(prevWeek.from)!
          : Math.round(
              sumPmcRange(
                prevWeek.from,
                prevWeek.to < todayYmd ? prevWeek.to : todayYmd,
              ) + weekPlannedBaseline(prevWeek.from, prevWeek.to),
            );
        const rampPct =
          prevBaseline >= 20
            ? Math.round(((draftTotalLoad - prevBaseline) / prevBaseline) * 100)
            : null;

        const weekUnestimated = unestimatedByWeek.get(week.weekStart) ?? 0;
        weeklyLoads.push({
          weekStart: week.weekStart,
          weekEnd: week.weekEnd,
          actualLoad,
          plannedLoad,
          draftTotalLoad,
          deltaLoad,
          rampPct,
          ...(weekUnestimated > 0
            ? { unestimatedWorkoutCount: weekUnestimated }
            : {}),
        });
      }

      // 3. Read-only PMC sandbox projection with draftOverlay
      let projectedPmc: CalendarDraftProjectedPmcSummary | null = null;
      if (this.pmcProjection) {
        const projection = await this.pmcProjection.get(userId, {
          scope: 'ALL',
          scenario: 'AUTO',
          forecastDays: 28,
          draftOverlay: {
            edits: overlayEdits,
            sandboxMode: true,
          },
        });
        const currentPoint =
          projection.current?.ctl != null &&
          projection.current?.atl != null &&
          projection.current?.tsb != null
            ? {
                ctl: round1(projection.current.ctl),
                atl: round1(projection.current.atl),
                tsb: round1(projection.current.tsb),
              }
            : pmcSlice?.latest
              ? {
                  ctl: round1(pmcSlice.latest.CTL),
                  atl: round1(pmcSlice.latest.ATL),
                  tsb: round1(pmcSlice.latest.TSB),
                }
              : null;

        const allPoints = [
          ...(projection.todayProjection ? [projection.todayProjection] : []),
          ...projection.forecast,
        ];
        const pickPoint = (date: string): CalendarDraftProjectedPmcPoint | null => {
          const p = allPoints.find((item) => item.date === date);
          if (!p || p.ctl == null || p.atl == null || p.tsb == null) return null;
          const ctl = round1(p.ctl);
          const atl = round1(p.atl);
          const tsb = round1(p.tsb);
          return {
            date: p.date,
            ctl,
            atl,
            tsb,
            ctlDelta: currentPoint ? round1(ctl - currentPoint.ctl) : null,
            tsbDelta: currentPoint ? round1(tsb - currentPoint.tsb) : null,
          };
        };

        const day14Date = addCalendarDays(todayYmd, 14);
        const horizonPoints = allPoints.filter(
          (p) => p.date >= todayYmd && p.date <= day14Date && p.tsb != null && p.atl != null,
        );
        let minTsb: { date: string; tsb: number } | null = null;
        let peakAtl: { date: string; atl: number } | null = null;
        for (const p of horizonPoints) {
          const tsb = round1(p.tsb!);
          const atl = round1(p.atl!);
          if (!minTsb || tsb < minTsb.tsb) minTsb = { date: p.date, tsb };
          if (!peakAtl || atl > peakAtl.atl) peakAtl = { date: p.date, atl };
        }

        projectedPmc = {
          current: currentPoint,
          endOfThisWeek: pickPoint(calendarCtx.currentWeek.to),
          endOfNextWeek: pickPoint(calendarCtx.nextWeek.to),
          day14: pickPoint(day14Date),
          minTsb,
          peakAtl,
        };
      }

      // 4. Soft guardrail warnings (never block confirmation)
      const loadGuardrailWarnings: CalendarDraftLoadGuardrailWarning[] = [];
      const currentCtl =
        projectedPmc?.current?.ctl ??
        (pmcSlice?.latest ? round1(pmcSlice.latest.CTL) : null);
      const rampThreshold = (currentCtl ?? 0) < 20 ? 15 : 20;

      for (const week of weeklyLoads) {
        if (
          week.rampPct != null &&
          week.rampPct > rampThreshold &&
          week.deltaLoad > 0
        ) {
          loadGuardrailWarnings.push({
            code: 'WEEKLY_RAMP_HIGH',
            severity: 'warning',
            weekStart: week.weekStart,
            rampPct: week.rampPct,
            message: `Week of ${week.weekStart} increases projected load by +${week.rampPct}% (above ${rampThreshold}% soft guideline).`,
          });
        }
      }

      if (projectedPmc?.minTsb && projectedPmc.minTsb.tsb < -25) {
        loadGuardrailWarnings.push({
          code: 'PROJECTED_TSB_DEEP_FATIGUE',
          severity: 'warning',
          date: projectedPmc.minTsb.date,
          projectedTsb: projectedPmc.minTsb.tsb,
          message: `Projected TSB drops to ${projectedPmc.minTsb.tsb} on ${projectedPmc.minTsb.date} (below -25 fatigue guardrail).`,
        });
      }

      // Consecutive high-load days check across published + draft edits
      const deletedSet = new Set(
        draft.edits.flatMap((e) =>
          e.kind === 'DELETE' || e.kind === 'SKIP' ? [e.workoutId] : [],
        ),
      );
      const updatedMap = new Map(
        draft.edits.flatMap((e) =>
          e.kind === 'UPDATE' ? [[e.workoutId, e] as const] : [],
        ),
      );
      const dailyDraftLoad = new Map<string, number>();
      const dailySessions = new Map<
        string,
        Array<{ sportType: string; name: string | null }>
      >();
      const addDayLoad = (date: string | undefined, load: number) => {
        if (!date || date < todayYmd || load <= 0) return;
        dailyDraftLoad.set(date, (dailyDraftLoad.get(date) ?? 0) + load);
      };
      const addDaySession = (
        date: string | undefined,
        sportType: string | null | undefined,
        name: string | null | undefined,
      ) => {
        if (!date || date < todayYmd) return;
        const normalizedSport = String(sportType ?? 'UNKNOWN')
          .trim()
          .toUpperCase();
        const list = dailySessions.get(date) ?? [];
        list.push({
          sportType: normalizedSport || 'UNKNOWN',
          name: typeof name === 'string' && name.trim() ? name.trim() : null,
        });
        dailySessions.set(date, list);
      };
      for (const w of publishedWorkouts) {
        if (deletedSet.has(w.id) || !isExecutableStatus(w.status)) continue;
        const upd = updatedMap.get(w.id);
        if (upd) {
          const nextLoad = afterLoadOf(upd);
          addDayLoad(
            upd.targetDate,
            upd.workout ? (nextLoad ?? 0) : (nextLoad ?? existingLoadOf(w.id)),
          );
          const afterSnap = draft.afterWorkouts?.[w.id] as
            | { name?: string | null; sportType?: string | null }
            | undefined;
          const beforeSnap = draft.workouts?.[w.id] as
            | { name?: string | null; sportType?: string | null }
            | undefined;
          addDaySession(
            upd.targetDate,
            upd.workout?.sportType ??
              afterSnap?.sportType ??
              beforeSnap?.sportType ??
              w.sportType,
            upd.workout?.name ?? afterSnap?.name ?? beforeSnap?.name ?? null,
          );
        } else {
          const schedDate = w.scheduledDate?.toISOString().slice(0, 10);
          addDayLoad(
            schedDate,
            typeof w.estimatedLoad === 'number' ? w.estimatedLoad : 0,
          );
          const beforeSnap = draft.workouts?.[w.id] as
            | { name?: string | null }
            | undefined;
          addDaySession(
            schedDate,
            w.sportType,
            (w as { name?: string | null }).name ?? beforeSnap?.name ?? null,
          );
        }
      }
      for (const edit of draft.edits) {
        if (edit.kind === 'ADD') {
          addDayLoad(edit.targetDate, afterLoadOf(edit) ?? 0);
          const afterSnap = draft.afterWorkouts?.[edit.candidateKey] as
            | { name?: string | null; sportType?: string | null }
            | undefined;
          addDaySession(
            edit.targetDate,
            edit.workout?.sportType ?? afterSnap?.sportType,
            edit.workout?.name ?? afterSnap?.name ?? null,
          );
        }
      }

      // Same-day double-impact / multi-session soft guardrails for touched dates
      const isHighImpactSport = (sport: string) =>
        sport === 'RUN' ||
        sport === 'TRAIL_RUN' ||
        sport === 'TREADMILL_RUN' ||
        sport === 'TRACK_RUN';
      for (const date of [...dailySessions.keys()].sort()) {
        if (!editTargetDates.has(date)) continue;
        const sessions = dailySessions.get(date) ?? [];
        if (sessions.length < 2) continue;
        const { dayOfWeek } = dayOfWeekLabel(date);
        const sports = sessions.map((s) => s.sportType);
        const workoutNames = sessions
          .map((s) => s.name)
          .filter((name): name is string => Boolean(name));
        const impactSessions = sessions.filter((s) =>
          isHighImpactSport(s.sportType),
        );
        if (impactSessions.length >= 2) {
          const namesText = workoutNames.length
            ? ` (${workoutNames.join(', ')})`
            : '';
          loadGuardrailWarnings.push({
            code: 'SAME_DAY_DOUBLE_IMPACT',
            severity: 'warning',
            date,
            dayOfWeek,
            sessionCount: impactSessions.length,
            sports,
            ...(workoutNames.length ? { workoutNames } : {}),
            message: `${date} (${dayOfWeek}) schedules ${impactSessions.length} high-impact running sessions on the same day${namesText}. Verify this is intentional and safe for injury/recovery constraints.`,
          });
        } else {
          const sportsText = sports.join(' + ');
          loadGuardrailWarnings.push({
            code: 'SAME_DAY_MULTIPLE_SESSIONS',
            severity: 'warning',
            date,
            dayOfWeek,
            sessionCount: sessions.length,
            sports,
            ...(workoutNames.length ? { workoutNames } : {}),
            message: `${date} (${dayOfWeek}) has ${sessions.length} sessions scheduled (${sportsText}). Confirm multi-session day placement matches the athlete's routine.`,
          });
        }
      }
      const hardDayThreshold = Math.max(
        65,
        Math.round((currentCtl ?? 40) * 1.35),
      );
      const sortedDraftDates = [...dailyDraftLoad.keys()].sort();
      if (sortedDraftDates.length >= 3) {
        let streak = 0;
        let streakTouchesEdit = false;
        let prevDate: string | null = null;
        let warnedStreakEnd: string | null = null;
        const flushStreak = () => {
          if (warnedStreakEnd && streak >= 3) {
            loadGuardrailWarnings.push({
              code: 'CONSECUTIVE_HARD_DAYS',
              severity: 'warning',
              date: warnedStreakEnd,
              consecutiveDays: streak,
              message: `${streak} consecutive high-load days ending ${warnedStreakEnd} (>= ${hardDayThreshold} TSS/day). Consider inserting an easy/recovery day.`,
            });
          }
          warnedStreakEnd = null;
          streak = 0;
          streakTouchesEdit = false;
        };
        for (const date of sortedDraftDates) {
          const load = dailyDraftLoad.get(date) ?? 0;
          const isConsecutive =
            prevDate != null && addCalendarDays(prevDate, 1) === date;
          // An empty day breaks any active high-load streak just like a low-load day.
          if (prevDate != null && !isConsecutive) {
            flushStreak();
          }
          if (load >= hardDayThreshold) {
            streak = streak > 0 ? streak + 1 : 1;
            streakTouchesEdit =
              streak > 1
                ? streakTouchesEdit || editTargetDates.has(date)
                : editTargetDates.has(date);
            if (streak >= 3 && streakTouchesEdit) {
              warnedStreakEnd = date;
            }
          } else {
            flushStreak();
          }
          prevDate = date;
        }
        flushStreak();
      }

      return {
        estimatedLoadDelta: Math.round(estimatedLoadDelta),
        weeklyLoads,
        projectedPmc,
        loadGuardrailWarnings,
        ...(totalUnestimatedCount > 0
          ? { unestimatedWorkoutCount: totalUnestimatedCount }
          : {}),
      };
    } catch {
      return undefined;
    }
  }
  async discard(userId: string, planId: string, id: string, revision: number) {
    await this.reconcile(userId, planId);
    return this.transaction(userId, async (tx) => {
      const draft = await this.require(userId, planId, id, revision, tx);
      await this.invalidateReview(draft, tx);
      draft.stage = 'DISCARDED';
      return this.save(draft, tx, true);
    });
  }
  async confirm(
    userId: string,
    planId: string,
    id: string,
    revision: number,
    conflictAcknowledgement?: string,
    pendingProposalIds?: string[],
  ) {
    // Persist date rollover before a stale command can reject its own transaction.
    await this.reconcile(userId, planId);
    const draft = await this.transaction(userId, async (tx) => {
      const old = await tx.planCalendarDraft.findFirst({
        where: { id, userId, planId },
      });
      if (old && this.view(old).stage === 'APPLIED') return this.view(old);
      const draft = await this.require(userId, planId, id, revision, tx);
      if (draft.stage !== 'READY' || draft.review?.revision !== revision)
        throw new ConflictException({
          code: 'CALENDAR_DRAFT_REVIEW_REQUIRED',
          message: 'Review this draft before confirming',
        });
      const context = await this.contextForDraft(
        userId,
        draft,
        tx,
        pendingProposalIds,
        { validateProposalSnapshots: true },
      );
      if (
        context.conflicts.length &&
        conflictAcknowledgement !== context.confirmationToken
      )
        throw new ConflictException({
          code: 'CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED',
          message:
            'The proposed dates overlap current rest, health, vacation or competition records. Explain the exact conflicts and obtain separate explicit approval before applying.',
          calendarContext: context,
          data: { calendarContext: context },
        });
      if (
        draft.review.coaching &&
        !(await this.coachingCompleted(userId, draft.review.coaching, tx))
      )
        throw new ConflictException({
          code: 'CALENDAR_COACH_REVIEW_INCOMPLETE',
          message:
            'Wait for the coach assessment to complete in the conversation before confirming.',
        });
      let rebaseNeedsAttentionIssues:
        | NonNullable<CalendarWorkingDraft['issues']>
        | undefined;
      try {
        draft.receipt = await this.starts.confirmCalendarAdjustment(
          userId,
          planId,
          draft.review.adjustmentId,
          draft.review.versionId,
          tx,
        );
      } catch (error) {
        if (
          error instanceof BusinessException &&
          (error.getResponse() as { code?: number })?.code ===
            BUSINESS_ERROR_CODE.PLAN_PROPOSAL_CONFLICT
        ) {
          const response = error.getResponse() as { message?: unknown };
          const detail =
            typeof response?.message === 'string'
              ? response.message
              : error.message;
          this.logger.warn(
            `Calendar draft confirm conflict mapped to CALENDAR_PLAN_CHANGED (planId=${planId}, draftId=${id}, versionId=${draft.review.versionId}): ${detail}`,
          );
          if (typeof this.starts.reviewWorkingCalendarDraft === 'function') {
            const rebaseVersionId = randomUUID();
            try {
              await this.starts.reviewWorkingCalendarDraft(
                userId,
                planId,
                draft.review.adjustmentId,
                rebaseVersionId,
                draft.revision,
                draft.edits.map((e) =>
                  e.kind === 'SKIP' ? { ...e, kind: 'DELETE' as const } : e,
                ),
                draft.rules,
                tx,
                draft.edits.flatMap((e) =>
                  e.kind === 'SKIP' ? [e.workoutId] : [],
                ),
              );
              draft.review = {
                ...draft.review,
                versionId: rebaseVersionId,
              };
              draft.receipt = await this.starts.confirmCalendarAdjustment(
                userId,
                planId,
                draft.review.adjustmentId,
                rebaseVersionId,
                tx,
              );
              this.logger.log(
                `Calendar draft auto-rebased and confirmed cleanly (planId=${planId}, draftId=${id}, versionId=${rebaseVersionId})`,
              );
            } catch (rebaseError) {
              rebaseNeedsAttentionIssues = this.extractReviewFailureIssues(
                rebaseError,
                'CALENDAR_PLAN_CHANGED',
              );
              throw Object.assign(
                new ConflictException({
                  code: 'CALENDAR_PLAN_CHANGED',
                  message:
                    'The published calendar changed after this draft was reviewed. Discard or refresh the draft before applying.',
                }),
                { rebaseNeedsAttentionIssues },
              );
            }
          } else {
            throw new ConflictException({
              code: 'CALENDAR_PLAN_CHANGED',
              message:
                'The published calendar changed after this draft was reviewed. Discard or refresh the draft before applying.',
            });
          }
        } else if (error instanceof NotFoundException) {
          throw new ConflictException({
            code: 'CALENDAR_DRAFT_REVIEW_REQUIRED',
            message: 'Review this draft before confirming',
          });
        } else {
          throw error;
        }
      }
      draft.appliedAt = this.nowIso();
      draft.stage = 'APPLIED';
      return this.save(draft, tx, true);
    }).catch(async (error) => {
      if (isPrismaSerializableConflict(error)) {
        this.logger.warn(
          `Calendar draft confirm exhausted database concurrency retries (planId=${planId}, draftId=${id})`,
        );
        throw new ConflictException({
          code: CALENDAR_CONCURRENT_CONFLICT_CODE,
          message:
            'Your calendar was updated in the background. Please try confirming again.',
        });
      }
      const rebaseIssues = (
        error as {
          rebaseNeedsAttentionIssues?: NonNullable<
            CalendarWorkingDraft['issues']
          >;
        }
      )?.rebaseNeedsAttentionIssues;
      if (rebaseIssues?.length) {
        try {
          await this.transaction(userId, async (tx) => {
            const latest = await this.require(userId, planId, id, revision, tx);
            latest.stage = 'NEEDS_ATTENTION';
            latest.review = undefined;
            latest.issues = rebaseIssues;
            await this.save(latest, tx);
          });
        } catch {
          // Best-effort transition out of stale READY; preserve original 409.
        }
      }
      throw error;
    });
    await this.starts.notifyCalendarDraftConfirmed(
      draft.review!.versionId,
      userId,
      planId,
    );
    return draft;
  }
}

import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from '@/prisma/prisma.service';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import { withSerializableRetry } from '@/prisma/prisma-transaction-errors';
import { WorkoutService } from '@/api/workout/workout.service';
import { WorkoutDefinitionService } from '@/api/workout/workout-definition.service';
import { WorkoutPersistenceService } from '../persistence/workout-persistence.service';
import { PlanStartRepository } from '../persistence/plan-start.repository';
import type { PlanDb } from '../persistence/plan-db';
import { PlanStartService } from './plan-start.service';
import { normalizePlanWorkoutRow } from './plan-row.mapper';
import { workoutImmutabilityReason } from './plan-workout-mutability.policy';
import {
  mergeCalendarDraftEdits,
  prepareCalendarDraftOperation,
} from './calendar-draft-operations';
import {
  parseScheduleConstraints,
  createScheduleRuleResolver,
  transitionScheduleMetadata,
} from '@shared/plan-calendar';
import type {
  CalendarDraftOperation,
  CalendarWorkingDraft,
  CalendarWorkingEdit,
} from '@shared/plan-calendar-draft';
import type { PlanCalendarEdit } from '@shared/plan-proposal';
import { readPlanScheduleIssues } from './plan-schedule-error';

const json = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const fingerprint = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
@Injectable()
export class PlanCalendarDraftService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PlanStartRepository,
    private readonly starts: PlanStartService,
    private readonly workoutService: WorkoutService,
    private readonly workoutDefinitionService: WorkoutDefinitionService,
    private readonly workoutPersistence: WorkoutPersistenceService,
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
        { isolationLevel: 'Serializable', timeout: 60000 },
      ),
    );
  }
  private view(row: {
    id: string;
    planId: string;
    revision: number;
    data: Prisma.JsonValue;
    updatedAt: Date;
  }): CalendarWorkingDraft {
    return {
      ...(row.data as unknown as CalendarWorkingDraft),
      id: row.id,
      planId: row.planId,
      revision: row.revision,
      updatedAt: row.updatedAt.toISOString(),
    };
  }
  async list(userId: string) {
    const rows = await this.prisma.planCalendarDraft.findMany({
      where: { userId, current: true },
      orderBy: { updatedAt: 'desc' },
      take: 20,
    });
    return rows.map((row) => {
      const d = this.view(row);
      return {
        id: d.id,
        planId: d.planId,
        title: d.title,
        stage: d.stage,
        revision: d.revision,
        updatedAt: d.updatedAt,
      };
    });
  }
  async current(userId: string, planId: string) {
    const row = await this.prisma.planCalendarDraft.findFirst({
      where: { userId, planId, current: true },
    });
    if (!row) return null;
    const draft = this.view(row);
    if (draft.review?.coaching) {
      draft.review.coachAssessmentComplete = await this.coachingCompleted(
        userId,
        draft.review.coaching,
        this.prisma,
      );
    }
    return draft;
  }
  private async coachingCompleted(
    userId: string,
    coaching: { runId: string; attemptId: string },
    tx: PlanDb,
  ) {
    return Boolean(
      await tx.coachRunAttempt.findFirst({
        where: {
          id: coaching.attemptId,
          runId: coaching.runId,
          userId,
          status: 'completed',
          run: { status: 'completed' },
        },
        select: { id: true },
      }),
    );
  }
  private async require(
    userId: string,
    planId: string,
    id: string,
    revision: number,
    tx: PlanDb,
  ) {
    const row = await tx.planCalendarDraft.findFirst({
      where: { id, userId, planId, current: true },
    });
    if (!row || row.revision !== revision)
      throw new ConflictException({
        code: 'CALENDAR_DRAFT_CHANGED',
        message: 'Reload the current working draft before continuing',
      });
    return this.view(row);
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
            }),
          },
        }),
      );
    });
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
      data: { discardedAt: new Date() },
    });
    draft.review = undefined;
    draft.checkingCoach = undefined;
  }
  async patch(
    userId: string,
    planId: string,
    id: string,
    revision: number,
    edits: CalendarWorkingEdit[],
  ) {
    return this.transaction(userId, async (tx) => {
      const draft = await this.require(userId, planId, id, revision, tx);
      if (draft.stage === 'ARRANGING')
        throw new ConflictException('A calendar operation is still running');
      const plan = await this.storage.source(planId, tx);
      if (!plan || plan.userId !== userId)
        throw new NotFoundException('Plan not found');
      const incoming: CalendarWorkingEdit[] = [];
      for (const edit of edits) {
        const id = edit.kind === 'ADD' ? edit.candidateKey : edit.workoutId;
        const added = draft.edits.find(
          (e) => e.kind === 'ADD' && e.candidateKey === id,
        );
        if (added?.kind === 'ADD' && edit.kind === 'DELETE') {
          draft.edits = draft.edits.filter((e) => e !== added);
          delete draft.afterWorkouts?.[id];
          continue;
        }
        const normalized: CalendarWorkingEdit =
          added?.kind === 'ADD' && edit.kind === 'UPDATE'
            ? {
                ...added,
                targetDate: edit.targetDate,
                workout: edit.workout ?? added.workout,
              }
            : edit;
        if (normalized.kind !== 'ADD') {
          const course = plan.workouts.find((w) => w.id === id);
          if (!course)
            throw new UnprocessableEntityException('Calendar course not found');
          if (course.revision !== normalized.expectedRevision)
            throw new ConflictException(
              'The course changed; refresh the calendar',
            );
          draft.workouts[id] ??= normalizePlanWorkoutRow(course, this.mapper);
        }
        if (
          normalized.kind !== 'DELETE' &&
          normalized.kind !== 'SKIP' &&
          normalized.workout
        ) {
          const resolved = this.workoutDefinitionService.resolve(
            normalized.workout.definition,
          );
          const before = draft.workouts[id] as
            | Record<string, unknown>
            | undefined;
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
            text: resolved.text,
            structureKind: resolved.kind,
            dslVersion: resolved.version,
            structure: resolved.structure,
            summary: resolved.summary,
          };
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
      draft.progress = {
        completed: draft.edits.length,
        total: draft.edits.length,
      };
      return this.save(draft, tx);
    });
  }
  /** Resume the frozen operation rather than selecting or postponing a second time. */
  async operate(
    userId: string,
    planId: string,
    id: string,
    revision: number,
    key: string,
    operation: CalendarDraftOperation,
    progress?: (draft: CalendarWorkingDraft) => Promise<void>,
    signal?: AbortSignal,
  ) {
    const hash = fingerprint(operation);
    let draft = await this.transaction(userId, async (tx) => {
      const current = await this.require(userId, planId, id, revision, tx);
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
      const plan = await this.storage.source(planId, tx);
      if (!plan?.startDate || plan.userId !== userId)
        throw new NotFoundException('Scheduled plan not found');
      const metadata = plan.generationMetadata as Record<
        string,
        unknown
      > | null;
      const constraints = parseScheduleConstraints(
        metadata?.scheduleConstraints,
      );
      const zone =
        constraints?.calendarTimeZone ?? plan.activationTimezone ?? 'UTC';
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(new Date());
      const part = (name: string) => parts.find((p) => p.type === name)!.value;
      const today = `${part('year')}-${part('month')}-${part('day')}`;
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
        plan.workouts.flatMap((w) =>
          w.scheduledDate
            ? [
                {
                  id: w.id,
                  revision: w.revision,
                  date: w.scheduledDate.toISOString().slice(0, 10),
                  sportType: w.sportType,
                  mutable: !workoutImmutabilityReason({
                    planStatus: plan.status,
                    workoutStatus: w.status,
                    scheduledDateYmd: w.scheduledDate
                      .toISOString()
                      .slice(0, 10),
                    athleteTodayYmd: today,
                    activeActivityLinkCount: w.links.length,
                    pendingSupersessionYmd:
                      plan.supersededBy &&
                      ['SCHEDULED', 'ACTIVE'].includes(plan.supersededBy.status)
                        ? plan.supersededBy.startDate
                            ?.toISOString()
                            .slice(0, 10)
                        : null,
                  }),
                },
              ]
            : [],
        ),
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
        });
      const selected = new Set(
        result.edits.flatMap((e) => (e.kind === 'ADD' ? [] : [e.workoutId])),
      );
      for (const w of plan.workouts)
        if (selected.has(w.id))
          current.workouts[w.id] ??= normalizePlanWorkoutRow(w, this.mapper);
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
        current.edits = mergeCalendarDraftEdits(current.edits, next);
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
    // The visible checking state is committed before validation starts.
    const checking = await this.transaction(userId, async (tx) => {
      const draft = await this.require(userId, planId, id, revision, tx);
      if (draft.stage === 'ARRANGING' || !draft.edits.length)
        throw new ConflictException('Finish arranging courses before review');
      const checkingCoach =
        coaching ?? draft.checkingCoach ?? draft.review?.coaching;
      await this.invalidateReview(draft, tx);
      draft.checkingCoach = checkingCoach;
      draft.stage = 'CHECKING';
      draft.issues = undefined;
      return this.save(draft, tx);
    });
    try {
      return await this.transaction(userId, async (tx) => {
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
        return this.save(draft, tx);
      });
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
        const response =
          error instanceof UnprocessableEntityException
            ? error.getResponse()
            : undefined;
        const body =
          response && typeof response === 'object'
            ? (response as {
                code?: string;
                issues?: unknown[];
                data?: { issues?: unknown[] };
              })
            : undefined;
        const issues =
          readPlanScheduleIssues(response) ??
          (body?.code === 'PLAN_QUALITY_INVALID'
            ? (body.issues ?? body.data?.issues)
            : undefined);
        // Keep blocking issues ahead of advisory warnings in a failed review.
        draft.issues = issues
          ?.filter((v) => (v as { severity?: string }).severity !== 'WARNING')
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
              code: i.code ?? 'CALENDAR_REVIEW_FAILED',
              ...(i.date ? { date: i.date } : {}),
              ...(i.weekIndex ? { weekIndex: i.weekIndex } : {}),
              ...(i.message ? { message: i.message } : {}),
              ...(i.target ? { target: i.target } : {}),
            };
          }) ?? [{ code: 'CALENDAR_REVIEW_FAILED' }];
        return this.save(draft, tx);
      });
    }
  }
  async undo(
    userId: string,
    planId: string,
    id: string,
    revision: number,
    workoutIds: string[],
  ) {
    return this.transaction(userId, async (tx) => {
      const draft = await this.require(userId, planId, id, revision, tx);
      if (['ARRANGING', 'CHECKING'].includes(draft.stage))
        throw new ConflictException(
          'Wait for the current operation before undoing changes',
        );
      const ids = new Set(workoutIds);
      for (const workoutId of ids) {
        delete draft.afterWorkouts?.[workoutId];
        delete draft.workouts[workoutId];
      }
      draft.edits = draft.edits.filter(
        (e) => !ids.has(e.kind === 'ADD' ? e.candidateKey : e.workoutId),
      );
      await this.invalidateReview(draft, tx);
      draft.stage = 'EDITING';
      draft.issues = undefined;
      draft.progress = {
        completed: draft.edits.length,
        total: draft.edits.length,
      };
      return this.save(draft, tx);
    });
  }
  async discard(userId: string, planId: string, id: string, revision: number) {
    return this.transaction(userId, async (tx) => {
      const draft = await this.require(userId, planId, id, revision, tx);
      await this.invalidateReview(draft, tx);
      draft.stage = 'DISCARDED';
      return this.save(draft, tx, true);
    });
  }
  async confirm(userId: string, planId: string, id: string, revision: number) {
    const draft = await this.transaction(userId, async (tx) => {
      const old = await tx.planCalendarDraft.findFirst({
        where: { id, userId, planId },
      });
      if (old && this.view(old).stage === 'APPLIED') return this.view(old);
      const draft = await this.require(userId, planId, id, revision, tx);
      if (draft.stage !== 'READY' || draft.review?.revision !== revision)
        throw new ConflictException('Review this draft before confirming');
      if (
        draft.review.coaching &&
        !(await this.coachingCompleted(userId, draft.review.coaching, tx))
      )
        throw new ConflictException({
          code: 'CALENDAR_COACH_REVIEW_INCOMPLETE',
          message:
            'Wait for the coach assessment to complete in the conversation before confirming.',
        });
      draft.receipt = await this.starts.confirmCalendarAdjustment(
        userId,
        planId,
        draft.review.adjustmentId,
        draft.review.versionId,
        tx,
      );
      draft.stage = 'APPLIED';
      return this.save(draft, tx, true);
    });
    await this.starts.notifyCalendarDraftConfirmed(
      draft.review!.versionId,
      userId,
      planId,
    );
    return draft;
  }
}

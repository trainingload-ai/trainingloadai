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
  addCalendarDays,
} from '@shared/plan-calendar';
import type {
  CalendarDraftOperation,
  CalendarDraftWarning,
  CalendarWorkingDraft,
  CalendarWorkingEdit,
  CalendarDateContext,
} from '@shared/plan-calendar-draft';
import type { PlanCalendarEdit } from '@shared/plan-proposal';
import { readPlanScheduleIssues } from './plan-schedule-error';
import { calendarProposalDates } from './calendar-proposal-dates';
import { calendarWorkoutPreview } from './calendar-workout-preview';
import type { WorkoutDefinitionInput } from '@shared/workout-structure';
import type { CreateScheduledWorkoutDto } from '../dto/create-scheduled-workout.dto';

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
  /** Transfer retained unpublished additions into the one current working draft atomically. */
  private async adoptRetainedAdditions(userId: string, tx: PlanDb, planId?: string) {
    const retained = await tx.independentWorkoutDraft.findMany({
      where: { userId, workoutId: null, discardedAt: null }, orderBy: { id: 'asc' },
    });
    if (!retained.length) return;
    const plan = await this.storage.findPlan(tx, {
      where: { userId, ...(planId ? { id: planId } : {}) },
      select: { id: true, title: true, startDate: true },
    });
    if (!plan?.startDate) return;
    const time = await this.starts.workingDraftTimeContext(userId, plan.id, tx);
    const available = retained.filter((row) => {
      const workout = row.workout as unknown as CreateScheduledWorkoutDto;
      return typeof workout.scheduledDate === 'string' && workout.scheduledDate >= time.date;
    });
    if (!available.length) return;
    let row = await tx.planCalendarDraft.findFirst({ where: { userId, planId: plan.id, current: true } });
    if (row && ['ARRANGING', 'CHECKING'].includes(this.view(row).stage)) return;
    if (!row) row = await tx.planCalendarDraft.create({ data: {
      userId, planId: plan.id,
      data: json({ title: plan.title, stage: 'EDITING', edits: [], workouts: {}, progress: { completed: 0, total: 0 } }),
    } });
    const draft = this.view(row);
    for (const retained of available) {
      const workout = retained.workout as unknown as Omit<CreateScheduledWorkoutDto, 'definition'> & { definition: WorkoutDefinitionInput };
      const definition = this.workoutDefinitionService.resolve(workout.definition);
      const candidateKey = randomUUID();
      draft.edits.push({ kind: 'ADD', candidateKey, targetDate: workout.scheduledDate,
        workout: { sportType: workout.sportType, sportDefinitionCode: workout.sportDefinitionCode,
          name: workout.name, notes: workout.notes,
          definition: { kind: definition.kind, version: 1, source: 'STRUCTURE', structure: definition.structure },
        },
      });
      (draft.afterWorkouts ??= {})[candidateKey] = calendarWorkoutPreview(candidateKey, workout, definition, plan.id, 0);
      const changed = await tx.independentWorkoutDraft.updateMany({
        where: { id: retained.id, userId, revision: retained.revision, workoutId: null, discardedAt: null },
        data: { discardedAt: new Date(), revision: { increment: 1 } },
      });
      if (changed.count !== 1) throw new ConflictException('Pending addition changed; reload its current version');
    }
    await this.invalidateReview(draft, tx);
    draft.stage = 'EDITING';
    draft.issues = undefined;
    draft.calendarContext = undefined;
    draft.progress = { completed: draft.edits.length, total: draft.edits.length };
    await this.save(draft, tx);
  }
  private reconcile(userId: string, planId?: string) {
    return this.transaction(userId, async (tx) => {
      await this.adoptRetainedAdditions(userId, tx, planId);
      const rows = await tx.planCalendarDraft.findMany({
        where: { userId, ...(planId ? { planId } : {}), current: true },
        orderBy: { updatedAt: 'desc' },
      });
      const result: CalendarWorkingDraft[] = [];
      for (const row of rows) {
        let draft = this.view(row);
        const timeContext = await this.starts.workingDraftTimeContext(
          userId,
          row.planId,
          tx,
        );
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
            (source && source < timeContext.date) ||
            (target && target < timeContext.date)
          )
            expired.add(key);
        }
        if (expired.size) {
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
          draft.stage = 'EDITING';
          draft.issues = undefined;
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
          draft = await this.save(draft, tx);
        }
        result.push({ ...draft, timeContext });
      }
      return result;
    });
  }
  async list(userId: string) {
    return (await this.reconcile(userId)).map((d) => {
      return {
        id: d.id,
        planId: d.planId,
        title: d.title,
        stage: d.stage,
        revision: d.revision,
        updatedAt: d.updatedAt,
        timeContext: d.timeContext,
      };
    });
  }
  async current(userId: string, planId: string) {
    const [draft] = await this.reconcile(userId, planId);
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

  private async contextForDraft(
    userId: string,
    draft: CalendarWorkingDraft,
    tx: PlanDb,
  ) {
    const dates = draft.edits.flatMap((edit) =>
      edit.kind === 'ADD' || edit.kind === 'UPDATE' ? [edit.targetDate] : [],
    );
    const context = await this.dateContext(userId, dates, tx);
    return {
      ...context,
      ...(context.conflicts.length
        ? {
            confirmationToken: fingerprint({
              id: draft.id,
              revision: draft.revision,
              context,
            }),
          }
        : {}),
    };
  }

  async proposalContext(
    userId: string,
    planId: string,
    referenceId: string,
    payload: Record<string, unknown>,
    tx: PlanDb = this.prisma,
    canonicalProposal = false,
  ) {
    const plan = await this.storage.source(planId, tx);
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
    await this.reconcile(userId, planId);
    return this.transaction(userId, async (tx) => {
      const draft = await this.require(userId, planId, id, revision, tx);
      if (draft.stage === 'ARRANGING')
        throw new ConflictException('A calendar operation is still running');
      const plan = await this.storage.source(planId, tx);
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
        const added = draft.edits.find(
          (e) => e.kind === 'ADD' && e.candidateKey === id,
        );
        if (added?.kind === 'ADD' && edit.kind === 'DELETE') {
          draft.edits = draft.edits.filter((e) => e !== added);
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
            typeof normalized.expectedRevision === 'number' &&
            course.revision !== normalized.expectedRevision
          )
            throw new ConflictException(
              'The course changed; refresh the calendar',
            );
          const resolvedRevision =
            typeof normalized.expectedRevision === 'number'
              ? normalized.expectedRevision
              : course.revision;
          const priorEdit = draft.edits.find(
            (e) => e.kind === 'UPDATE' && e.workoutId === id,
          );
          const fallbackDate =
            (priorEdit?.kind === 'UPDATE' ? priorEdit.targetDate : undefined) ??
            course.scheduledDate?.toISOString().slice(0, 10);
          normalized =
            normalized.kind === 'UPDATE'
              ? {
                  ...normalized,
                  expectedRevision: resolvedRevision,
                  targetDate: normalized.targetDate || fallbackDate || '',
                }
              : {
                  ...normalized,
                  expectedRevision: resolvedRevision,
                };
          draft.workouts[id] ??= normalizePlanWorkoutRow(course, this.mapper);
        }
        if (
          normalized.kind === 'ADD' &&
          !existingAddKeys.has(normalized.candidateKey)
        ) {
          const incomingName = normalizeName(normalized.workout.name);
          if (incomingName) {
            const candidatePool = [...draft.edits, ...incoming];
            const duplicate = candidatePool.find(
              (existing) =>
                existing.kind === 'ADD' &&
                existing.candidateKey !== normalized.candidateKey &&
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
                message: `A similar pending ADD "${duplicate.workout.name}" (${duplicate.workout.sportType}) already exists on ${duplicate.targetDate} with draftItemId "${duplicate.candidateKey}". If you intended to reschedule it, cancel the duplicate and use MOVE with draftItemId "${duplicate.candidateKey}".`,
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
      draft.warnings = warnings.length ? warnings : undefined;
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
    await this.reconcile(userId, planId);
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
        draft.calendarContext = await this.contextForDraft(
          userId,
          { ...draft, revision: draft.revision + 1 },
          tx,
        );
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
    await this.reconcile(userId, planId);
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
      if (draft.warnings?.length) {
        const remaining = draft.warnings.filter(
          (w) => !ids.has(w.draftItemId) && !ids.has(w.existingDraftItemId),
        );
        draft.warnings = remaining.length ? remaining : undefined;
      }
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
        throw new ConflictException('Review this draft before confirming');
      const context = await this.contextForDraft(userId, draft, tx);
      if (
        context.conflicts.length &&
        conflictAcknowledgement !== context.confirmationToken
      )
        throw new ConflictException({
          code: 'CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED',
          message:
            'The proposed dates overlap current rest, health, vacation or competition records. Explain the exact conflicts and obtain separate explicit approval before applying.',
          calendarContext: context,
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

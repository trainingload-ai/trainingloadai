import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import {
  CalendarDayMarkerType,
  CoachDecisionRiskTier,
  CoachDecisionState,
  CoachFlowStatus,
  CoachThreadKind,
  CompetitionEventSource,
  CompetitionGoalType,
  CompetitionImportance,
  SportType,
  UserFitnessMetricType,
  type Prisma,
} from '@prisma/client';
import {
  ALL_ENTITY_PROPOSAL_DECISION_TYPES,
  categoryForEntityProposalDecisionType,
  decisionTypeForProposalPayload,
  decisionTypesForCategory,
  type ActivityDeleteProposalPayload,
  type ActivityPlanLinkProposalPayload,
  type ActivityPlanUnlinkProposalPayload,
  type AthleteMemoryProposalPayload,
  type CoachPendingEntityProposal,
  type CoachPendingEntityProposalPayload,
  type CompetitionProposalPayload,
  type ConfirmPendingEntityProposalsResponse,
  type DayMarkerProposalPayload,
  type FitnessMetricProposalPayload,
  type PendingProposalCategory,
} from '@shared/coach-pending-proposal';
import { PrismaService } from '@/prisma/prisma.service';
import type { PrismaTx } from '@/prisma/prisma-db';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import { PlanService } from '@/api/plan/plan.service';
import { CoachContextService } from '@/api/plan/coach-context.service';
import { UserService } from '@/api/user/user.service';
import { ActivityService } from '@/api/activity/activity.service';
import { CompetitionEventService } from '@/api/competition/competition-event.service';
import type { UpdateCompetitionEventDto } from '@/api/competition/dto/update-competition-event.dto';
import { AthleteMemoryDocumentService } from '@/athlete-memory/application/athlete-memory-document.service';
import { FitnessAssessmentApplyService } from './fitness-assessment-apply.service';
import { asRecord } from './core/ai-common.util';

const ENTITY_PROPOSAL_BRANCH_REASON = 'entity_proposals';

type StoredProposalEnvelope = {
  summary: string;
  dedupeKey?: string;
  payload: CoachPendingEntityProposalPayload;
};

function parseEnvelope(raw: unknown): StoredProposalEnvelope | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const payload = asRecord(rec.payload);
  if (!payload || typeof payload.kind !== 'string') return null;
  return {
    summary: typeof rec.summary === 'string' ? rec.summary : '',
    dedupeKey: typeof rec.dedupeKey === 'string' ? rec.dedupeKey : undefined,
    payload: payload as unknown as CoachPendingEntityProposalPayload,
  };
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

@Injectable()
export class CoachPendingProposalService {
  private readonly logger = new Logger(CoachPendingProposalService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly planService: PlanService,
    private readonly coachContext: CoachContextService,
    private readonly userService: UserService,
    private readonly activityService: ActivityService,
    private readonly competitionEventService: CompetitionEventService,
    @Optional()
    private readonly memoryDocuments?: AthleteMemoryDocumentService,
    @Optional()
    private readonly fitnessApply?: FitnessAssessmentApplyService,
  ) {}

  private async ensureProposalBranch(tx: PrismaTx, userId: string) {
    const primary = await this.planService.getOrCreatePrimaryPlan(userId, { tx });
    const context = await this.coachContext.ensureContext({
      userId,
      planId: primary.plan.id,
      tx,
    });
    const existingBranch = await tx.coachBranch.findFirst({
      where: {
        contextId: context.id,
        openReason: ENTITY_PROPOSAL_BRANCH_REASON,
      },
      orderBy: { createdAt: 'asc' },
    });
    if (existingBranch) {
      return { contextId: context.id, branchId: existingBranch.id };
    }
    let thread = await tx.coachThread.findFirst({
      where: { contextId: context.id, kind: CoachThreadKind.MAIN },
    });
    if (!thread) {
      thread = await tx.coachThread.create({
        data: {
          contextId: context.id,
          kind: CoachThreadKind.MAIN,
          status: CoachFlowStatus.OPEN,
        },
      });
    }
    const branch = await tx.coachBranch.create({
      data: {
        threadId: thread.id,
        contextId: context.id,
        status: CoachFlowStatus.OPEN,
        baseEventSeq: context.headEventSeq,
        openedBy: userId,
        openReason: ENTITY_PROPOSAL_BRANCH_REASON,
      },
    });
    return { contextId: context.id, branchId: branch.id };
  }

  private toDto(row: {
    id: string;
    decisionType: string;
    state: CoachDecisionState;
    rationale: string | null;
    payload: unknown;
    createdAt: Date;
  }): CoachPendingEntityProposal | null {
    const category = categoryForEntityProposalDecisionType(row.decisionType);
    const envelope = parseEnvelope(row.payload);
    if (!category || !envelope) return null;
    const state: CoachPendingEntityProposal['state'] =
      row.state === CoachDecisionState.APPLIED
        ? 'APPLIED'
        : row.state === CoachDecisionState.REJECTED
          ? 'REJECTED'
          : row.state === CoachDecisionState.SUPERSEDED
            ? 'SUPERSEDED'
            : 'PROPOSED';
    return {
      id: row.id,
      category,
      decisionType: row.decisionType,
      state,
      summary: envelope.summary,
      rationale: row.rationale,
      payload: envelope.payload,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async createProposal(args: {
    userId: string;
    category: PendingProposalCategory;
    summary: string;
    rationale?: string | null;
    dedupeKey?: string;
    payload: CoachPendingEntityProposalPayload;
  }): Promise<CoachPendingEntityProposal> {
    const decisionType = decisionTypeForProposalPayload(
      args.category,
      args.payload,
    );
    const categoryDecisionTypes = decisionTypesForCategory(args.category);
    const envelope: StoredProposalEnvelope = {
      summary: args.summary.trim(),
      ...(args.dedupeKey ? { dedupeKey: args.dedupeKey } : {}),
      payload: args.payload,
    };

    const row = await this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, args.userId);
      const { contextId, branchId } = await this.ensureProposalBranch(
        tx,
        args.userId,
      );

      const created = await tx.coachDecision.create({
        data: {
          branchId,
          contextId,
          state: CoachDecisionState.PROPOSED,
          riskTier: CoachDecisionRiskTier.HIGH,
          decisionType,
          payload: asJson(envelope),
          rationale: args.rationale?.trim() || null,
          createdBy: args.userId,
        },
      });

      if (args.dedupeKey) {
        const siblings = await tx.coachDecision.findMany({
          where: {
            contextId,
            decisionType: { in: categoryDecisionTypes },
            state: CoachDecisionState.PROPOSED,
            id: { not: created.id },
          },
          select: { id: true, payload: true },
        });
        const duplicateIds = siblings
          .filter((item) => parseEnvelope(item.payload)?.dedupeKey === args.dedupeKey)
          .map((item) => item.id);
        if (duplicateIds.length) {
          await tx.coachDecision.updateMany({
            where: {
              id: { in: duplicateIds },
              state: CoachDecisionState.PROPOSED,
            },
            data: {
              state: CoachDecisionState.SUPERSEDED,
              supersededByDecisionId: created.id,
            },
          });
        }
      }

      return created;
    });

    const dto = this.toDto(row);
    if (!dto) {
      throw new Error('Failed to serialize staged entity proposal');
    }
    return dto;
  }

  async listPending(userId: string): Promise<CoachPendingEntityProposal[]> {
    const rows = await this.prisma.coachDecision.findMany({
      where: {
        state: CoachDecisionState.PROPOSED,
        decisionType: { in: [...ALL_ENTITY_PROPOSAL_DECISION_TYPES] },
        context: { userId },
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
    return rows
      .map((row) => this.toDto(row))
      .filter((item): item is CoachPendingEntityProposal => item !== null);
  }

  async withdrawProposal(userId: string, proposalId: string): Promise<{ id: string; withdrawn: boolean }> {
    return this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      const row = await tx.coachDecision.findUnique({
        where: { id: proposalId },
        include: { context: { select: { userId: true } } },
      });
      if (
        !row ||
        row.context.userId !== userId ||
        !categoryForEntityProposalDecisionType(row.decisionType)
      ) {
        throw new NotFoundException('Pending proposal not found');
      }
      const updated = await tx.coachDecision.updateMany({
        where: {
          id: row.id,
          state: CoachDecisionState.PROPOSED,
        },
        data: {
          state: CoachDecisionState.REJECTED,
        },
      });
      return { id: row.id, withdrawn: updated.count === 1 };
    });
  }

  async discardAll(userId: string, proposalIds?: string[]): Promise<{ discarded: number }> {
    const ids = Array.isArray(proposalIds)
      ? Array.from(new Set(proposalIds.map((id) => id.trim()).filter(Boolean))).sort()
      : undefined;
    return this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      const updated = await tx.coachDecision.updateMany({
        where: {
          state: CoachDecisionState.PROPOSED,
          decisionType: { in: [...ALL_ENTITY_PROPOSAL_DECISION_TYPES] },
          context: { userId },
          ...(ids?.length ? { id: { in: ids } } : {}),
        },
        data: {
          state: CoachDecisionState.REJECTED,
        },
      });
      return { discarded: updated.count };
    });
  }

  async confirmProposals(
    userId: string,
    proposalIds?: string[],
  ): Promise<ConfirmPendingEntityProposalsResponse> {
    const ids = Array.isArray(proposalIds)
      ? proposalIds.map((id) => id.trim()).filter(Boolean)
      : undefined;

    const candidates = await this.prisma.coachDecision.findMany({
      where: {
        state: CoachDecisionState.PROPOSED,
        decisionType: { in: [...ALL_ENTITY_PROPOSAL_DECISION_TYPES] },
        context: { userId },
        ...(ids?.length ? { id: { in: ids } } : {}),
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });

    const appliedIds: string[] = [];
    const failed: ConfirmPendingEntityProposalsResponse['failed'] = [];

    for (const row of candidates) {
      const dto = this.toDto(row);
      if (!dto) continue;
      try {
        await this.applySingleProposal(userId, dto);
        appliedIds.push(dto.id);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : String(error ?? 'Failed');
        const code =
          /version|conflict|stale|mismatch|409/i.test(message)
            ? 'VERSION_CONFLICT'
            : 'APPLY_FAILED';
        this.logger.warn(
          `[PendingProposal] Failed to apply proposalId=${dto.id} category=${dto.category}: ${message}`,
        );
        failed.push({
          id: dto.id,
          category: dto.category,
          code,
          message,
        });
      }
    }

    return { appliedIds, failed };
  }

  private async applySingleProposal(
    userId: string,
    proposal: CoachPendingEntityProposal,
  ): Promise<void> {
    if (
      proposal.payload.kind === 'fitness_metric_mutation' &&
      proposal.payload.assessment
    ) {
      await this.applyAssessmentFitnessProposal(
        userId,
        proposal.id,
        proposal.payload,
      );
      return;
    }

    const postCommitCallbacks: Array<() => Promise<void>> = [];

    await this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);

      if (proposal.payload.kind === 'athlete_memory_update') {
        const pending = await tx.coachDecision.findFirst({
          where: {
            id: proposal.id,
            state: CoachDecisionState.PROPOSED,
            context: { userId },
          },
          select: { id: true },
        });
        if (!pending) return;

        const cb = await this.applyMemoryProposalInTransaction(
          tx,
          userId,
          proposal.payload,
        );
        if (cb) postCommitCallbacks.push(cb);

        await tx.coachDecision.updateMany({
          where: {
            id: proposal.id,
            state: CoachDecisionState.PROPOSED,
            context: { userId },
          },
          data: {
            state: CoachDecisionState.APPLIED,
            approvedBy: userId,
            approvedAt: new Date(),
            appliedAt: new Date(),
          },
        });
        return;
      }

      const claimed = await tx.coachDecision.updateMany({
        where: {
          id: proposal.id,
          state: CoachDecisionState.PROPOSED,
          context: { userId },
        },
        data: {
          state: CoachDecisionState.APPLIED,
          approvedBy: userId,
          approvedAt: new Date(),
          appliedAt: new Date(),
        },
      });
      if (claimed.count !== 1) {
        return;
      }

      switch (proposal.payload.kind) {
        case 'day_marker_update':
          await this.applyDayMarkerProposal(tx, userId, proposal.payload);
          break;
        case 'fitness_metric_mutation': {
          const cb = await this.applyFitnessMetricProposal(
            tx,
            userId,
            proposal.payload,
          );
          if (cb) postCommitCallbacks.push(cb);
          break;
        }
        case 'competition_event_mutation':
          await this.applyCompetitionProposal(
            tx,
            userId,
            proposal.id,
            proposal.payload,
          );
          break;
        case 'activity_delete': {
          const cb = await this.applyActivityDeleteProposal(
            tx,
            userId,
            proposal.payload,
          );
          if (cb) postCommitCallbacks.push(cb);
          break;
        }
        case 'activity_plan_link': {
          const cb = await this.applyActivityPlanLinkProposal(
            tx,
            userId,
            proposal.id,
            proposal.payload,
          );
          if (cb) postCommitCallbacks.push(cb);
          break;
        }
        case 'activity_plan_unlink': {
          const cb = await this.applyActivityPlanUnlinkProposal(
            tx,
            userId,
            proposal.payload,
          );
          if (cb) postCommitCallbacks.push(cb);
          break;
        }
      }
    });

    for (const cb of postCommitCallbacks) {
      try {
        await cb();
      } catch (error) {
        this.logger.warn(
          `[PendingProposal] afterCommit failed proposalId=${proposal.id}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }

  private async applyDayMarkerProposal(
    tx: PrismaTx,
    userId: string,
    payload: DayMarkerProposalPayload,
  ) {
    const parsedDates = Array.from(new Set(payload.dates))
      .sort()
      .map((dateStr) => new Date(`${dateStr}T00:00:00.000Z`));
    if (parsedDates.length === 0) return;

    if (payload.type === null) {
      await tx.calendarDayMarker.deleteMany({
        where: {
          userId,
          date: { in: parsedDates },
        },
      });
      return;
    }

    const markerType = payload.type as CalendarDayMarkerType;
    const note =
      typeof payload.note === 'string' && payload.note.trim().length > 0
        ? payload.note.trim()
        : null;

    for (const date of parsedDates) {
      await tx.calendarDayMarker.upsert({
        where: { userId_date: { userId, date } },
        create: {
          userId,
          date,
          type: markerType,
          note,
          source: 'AI_COACH',
        },
        update: {
          type: markerType,
          note,
          source: 'AI_COACH',
        },
      });
    }
  }

  private async applyFitnessMetricProposal(
    tx: PrismaTx,
    userId: string,
    payload: FitnessMetricProposalPayload,
  ): Promise<(() => Promise<void>) | undefined> {
    const metricType = payload.metricType as UserFitnessMetricType;
    const sport =
      metricType === UserFitnessMetricType.VO2_MAX
        ? SportType.UNKNOWN
        : ((payload.sportType as SportType) ?? SportType.UNKNOWN);

    if (payload.action === 'DELETE') {
      const result = await this.userService.deleteManualFitnessMetricByDate({
        userId,
        type: metricType,
        sportType: sport,
        effectiveDate: payload.effectiveDate,
        tx,
      });
      return result.afterCommit;
    }

    const { afterCommit } =
      await this.userService.replaceManualFitnessMetricsForDialog({
        userId,
        type: metricType,
        sportType: sport,
        metrics: [
          {
            effectiveDate: payload.effectiveDate,
            value: String(payload.value),
            ...(payload.value2 !== undefined && payload.value2 !== null
              ? { value2: String(payload.value2) }
              : {}),
          },
        ],
        preserveOtherDates: true,
        tx,
      });
    return afterCommit;
  }

  private async applyCompetitionProposal(
    tx: PrismaTx,
    userId: string,
    proposalId: string,
    payload: CompetitionProposalPayload,
  ) {
    if (payload.action === 'CREATE') {
      await this.competitionEventService.create(
        userId,
        {
          input: {
            title: payload.title!,
            sportType: payload.sportType as SportType,
            sportDefinitionCode: payload.sportDefinitionCode,
            distanceMeters: payload.distanceMeters,
            startDate: payload.startDate!,
            endDate: payload.endDate,
            startTimeMinute: payload.startTimeMinute,
            timezone: payload.timezone,
            importance: payload.importance as CompetitionImportance,
            goalType: payload.goalType as CompetitionGoalType,
            targetTimeSeconds: payload.targetTimeSeconds,
            location: payload.location,
            notes: payload.notes,
          },
          source: CompetitionEventSource.AI,
          actorType: 'AI_CONFIRMED',
          idempotencyKey: `ai-proposal:${proposalId}`,
          requestId: proposalId,
        },
        tx,
      );
      return;
    }

    if (!payload.eventId || !payload.expectedVersion) {
      throw new Error('COMPETITION_EVENT_ID_AND_VERSION_REQUIRED');
    }

    if (payload.action === 'UPDATE') {
      await this.competitionEventService.update({
        userId,
        eventId: payload.eventId,
        input: {
          expectedVersion: payload.expectedVersion,
          title: payload.title,
          sportType: payload.sportType as SportType | undefined,
          sportDefinitionCode: payload.sportDefinitionCode,
          distanceMeters: payload.distanceMeters,
          startDate: payload.startDate,
          endDate: payload.endDate,
          startTimeMinute: payload.startTimeMinute,
          timezone: payload.timezone,
          importance: payload.importance as CompetitionImportance | undefined,
          goalType: payload.goalType as CompetitionGoalType | undefined,
          targetTimeSeconds: payload.targetTimeSeconds,
          location: payload.location,
          notes: payload.notes,
        } satisfies UpdateCompetitionEventDto,
        actorType: 'AI_CONFIRMED',
        requestId: proposalId,
        tx,
      });
      return;
    }

    if (payload.action === 'DELETE') {
      await this.competitionEventService.softDelete({
        userId,
        eventId: payload.eventId,
        expectedVersion: payload.expectedVersion,
        actorType: 'AI_CONFIRMED',
        requestId: proposalId,
        tx,
      });
      return;
    }

    await this.competitionEventService.cancelOrRestore({
      userId,
      eventId: payload.eventId,
      expectedVersion: payload.expectedVersion,
      restore: payload.action === 'RESTORE',
      actorType: 'AI_CONFIRMED',
      requestId: proposalId,
      tx,
    });
  }

  private async applyAssessmentFitnessProposal(
    userId: string,
    proposalId: string,
    payload: FitnessMetricProposalPayload,
  ): Promise<void> {
    const assessment = payload.assessment;
    if (!assessment) return;
    if (!this.fitnessApply) {
      throw new Error('Fitness assessment apply service is unavailable');
    }

    const stillPending = await this.prisma.coachDecision.findFirst({
      where: {
        id: proposalId,
        state: CoachDecisionState.PROPOSED,
        context: { userId },
      },
      select: { id: true },
    });
    if (!stillPending) return;

    // Run full strong verification (proposalDigest, hashes, baseline, expiry)
    // before marking the proposal APPLIED.
    await this.fitnessApply.applyFromPendingProposal(
      {
        userId,
        sessionId: assessment.sessionId?.trim() || 'default',
        branchId: assessment.branchId ?? null,
        now: new Date(),
      },
      {
        calculationId: assessment.calculationId,
        applyOptionId: assessment.applyOptionId,
        proposalDigest: assessment.proposalDigest,
      },
    );

    await this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      await tx.coachDecision.updateMany({
        where: {
          id: proposalId,
          state: CoachDecisionState.PROPOSED,
          context: { userId },
        },
        data: {
          state: CoachDecisionState.APPLIED,
          approvedBy: userId,
          approvedAt: new Date(),
          appliedAt: new Date(),
        },
      });
    });
  }

  private async applyActivityDeleteProposal(
    tx: PrismaTx,
    userId: string,
    payload: ActivityDeleteProposalPayload,
  ): Promise<(() => Promise<void>) | undefined> {
    const { afterCommit } =
      await this.activityService.deleteActivityInTransaction(
        userId,
        payload.hashId,
        tx,
      );
    return afterCommit;
  }

  private async applyActivityPlanLinkProposal(
    tx: PrismaTx,
    userId: string,
    proposalId: string,
    payload: ActivityPlanLinkProposalPayload,
  ): Promise<(() => Promise<void>) | undefined> {
    const linked = await this.planService.replaceActivityPlanLinkByHash(
      userId,
      payload.hashId,
      { workoutId: payload.workoutId },
      {
        source: 'ai',
        action: 'activity_plan_link',
        decisionId: proposalId,
      },
      undefined,
      { tx },
    );
    const linkedPlanId = linked?.linkedPlanWorkout?.planId ?? payload.planId ?? null;
    if (typeof this.planService.notifyActivityLinkChanged === 'function') {
      return () =>
        this.planService.notifyActivityLinkChanged(
          userId,
          'activity_link',
          [payload.workoutId],
          linkedPlanId,
        );
    }
    return undefined;
  }

  private async applyActivityPlanUnlinkProposal(
    tx: PrismaTx,
    userId: string,
    payload: ActivityPlanUnlinkProposalPayload,
  ): Promise<(() => Promise<void>) | undefined> {
    await this.planService.removeActivityPlanLinkByHash(
      userId,
      payload.hashId,
      { tx },
    );
    if (typeof this.planService.notifyActivityLinkChanged === 'function') {
      return () =>
        this.planService.notifyActivityLinkChanged(userId, 'activity_unlink');
    }
    return undefined;
  }

  private async applyMemoryProposalInTransaction(
    tx: PrismaTx,
    userId: string,
    payload: AthleteMemoryProposalPayload,
  ): Promise<(() => Promise<void>) | undefined> {
    if (!this.memoryDocuments) {
      throw new Error('Athlete memory document service is unavailable');
    }
    if (
      typeof this.memoryDocuments.isEnabled === 'function' &&
      !(await this.memoryDocuments.isEnabled(userId, tx))
    ) {
      throw new Error('Athlete memory is disabled');
    }
    // Atomically update athlete.md in the same transaction as CoachDecision
    // (fixed lock order: userId -> athlete-memory-document), preserving
    // unrelated provenance and in-flight background extraction jobs.
    if (typeof this.memoryDocuments.applyExplicitProposal === 'function') {
      await this.memoryDocuments.applyExplicitProposal(
        { userId, payload },
        { tx },
      );
    } else {
      await this.memoryDocuments.save(
        {
          userId,
          markdown: payload.afterMarkdown,
          expectedVersion: payload.expectedDocumentVersion,
        },
        { tx, preserveProvenance: true },
      );
    }
    return typeof this.memoryDocuments.notifyChanged === 'function'
      ? () => this.memoryDocuments!.notifyChanged(userId, 'CORRECTED')
      : undefined;
  }
}

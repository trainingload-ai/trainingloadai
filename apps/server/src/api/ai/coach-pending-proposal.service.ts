import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  CalendarDayMarkerType,
  CoachDecisionRiskTier,
  CoachDecisionState,
  CoachFlowStatus,
  CoachThreadKind,
  CompetitionEventSource,
  CompetitionGoalType,
  CompetitionImportance,
  MetricSource,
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
  type ConfirmPendingProposalItemResult,
  type DayMarkerProposalPayload,
  type DiscardPendingEntityProposalsResponse,
  type FitnessMetricProposalPayload,
  type PendingProposalCategory,
} from '@shared/coach-pending-proposal';
import { PrismaService } from '@/prisma/prisma.service';
import type { PrismaTx } from '@/prisma/prisma-db';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import { PlanService } from '@/api/plan/plan.service';
import { UserQueryService } from '@/api/user/user-query.service';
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
    @Optional()
    private readonly userQuery?: UserQueryService,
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

      if (args.payload.kind === 'activity_plan_link') {
        const targetWorkoutId = args.payload.workoutId;
        const sourceHashId = args.payload.hashId;
        const existingLinks = await tx.coachDecision.findMany({
          where: {
            contextId,
            decisionType: { in: categoryDecisionTypes },
            state: CoachDecisionState.PROPOSED,
          },
          select: { id: true, payload: true },
        });
        const competing = existingLinks.find((item) => {
          const parsed = parseEnvelope(item.payload);
          return (
            parsed?.payload.kind === 'activity_plan_link' &&
            parsed.payload.workoutId === targetWorkoutId &&
            parsed.payload.hashId !== sourceHashId
          );
        });
        if (competing) {
          throw new ConflictException({
            code: 'TARGET_WORKOUT_CONFLICT',
            message:
              'Another pending proposal already links a different activity to this workout. Choose one and withdraw the other before confirming.',
          });
        }
      }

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

  private normalizeRequiredProposalIds(proposalIds?: unknown): string[] {
    if (!Array.isArray(proposalIds) || proposalIds.length === 0) {
      throw new BadRequestException({
        code: 'INVALID_PROPOSAL_IDS',
        message: 'proposalIds must be a non-empty array of valid proposal IDs',
      });
    }
    const normalized: string[] = [];
    const seen = new Set<string>();
    for (const raw of proposalIds) {
      if (typeof raw !== 'string' || raw.trim().length === 0) {
        throw new BadRequestException({
          code: 'INVALID_PROPOSAL_IDS',
          message: 'Every proposalId must be a non-empty string',
        });
      }
      const trimmed = raw.trim();
      if (!seen.has(trimmed)) {
        seen.add(trimmed);
        normalized.push(trimmed);
      }
    }
    if (normalized.length === 0 || normalized.length > 100) {
      throw new BadRequestException({
        code: 'INVALID_PROPOSAL_IDS',
        message: 'proposalIds must contain between 1 and 100 unique IDs',
      });
    }
    return normalized;
  }

  private extractStructuredErrorCode(error: unknown): string | null {
    if (!error || typeof error !== 'object') return null;
    const maybeResponse =
      typeof (error as { getResponse?: () => unknown }).getResponse ===
      'function'
        ? (error as { getResponse: () => unknown }).getResponse()
        : undefined;
    if (maybeResponse && typeof maybeResponse === 'object') {
      const code = (maybeResponse as { code?: unknown }).code;
      if (typeof code === 'string' && code.trim()) return code.trim();
    }
    const directCode = (error as { code?: unknown }).code;
    if (typeof directCode === 'string' && directCode.trim()) {
      return directCode.trim();
    }
    return null;
  }

  async discardAll(
    userId: string,
    proposalIds: string[],
  ): Promise<DiscardPendingEntityProposalsResponse> {
    const ids = [...this.normalizeRequiredProposalIds(proposalIds)].sort();
    return this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      const pendingRows = await tx.coachDecision.findMany({
        where: {
          state: CoachDecisionState.PROPOSED,
          decisionType: { in: [...ALL_ENTITY_PROPOSAL_DECISION_TYPES] },
          context: { userId },
          id: { in: ids },
        },
        select: { id: true },
      });
      const targetIds = pendingRows.map((row) => row.id);
      if (targetIds.length === 0) {
        return { discarded: 0, discardedIds: [] };
      }
      const updated = await tx.coachDecision.updateMany({
        where: {
          state: CoachDecisionState.PROPOSED,
          decisionType: { in: [...ALL_ENTITY_PROPOSAL_DECISION_TYPES] },
          context: { userId },
          id: { in: targetIds },
        },
        data: {
          state: CoachDecisionState.REJECTED,
        },
      });
      return {
        discarded: updated.count,
        discardedIds: updated.count === targetIds.length ? targetIds : [],
      };
    });
  }

  async confirmProposals(
    userId: string,
    proposalIds: string[],
  ): Promise<ConfirmPendingEntityProposalsResponse> {
    const requestedIds = this.normalizeRequiredProposalIds(proposalIds);

    const appliedIds: string[] = [];
    const results: ConfirmPendingProposalItemResult[] = [];
    const failed: ConfirmPendingEntityProposalsResponse['failed'] = [];

    // Pre-scan same-batch activity_plan_link proposals to catch duplicate target
    // workouts before mutating anything (MA12).
    const conflictingLinkProposalIds = new Set<string>();
    const batchSwapReleasedByWorkout = new Map<string, Set<string>>();
    if (requestedIds.length > 1) {
      const batchRows = await this.prisma.coachDecision.findMany({
        where: {
          id: { in: requestedIds },
          state: CoachDecisionState.PROPOSED,
          decisionType: { in: [...ALL_ENTITY_PROPOSAL_DECISION_TYPES] },
          context: { userId },
        },
        select: {
          id: true,
          decisionType: true,
          state: true,
          rationale: true,
          payload: true,
          createdAt: true,
        },
      });
      const linksByTargetWorkout = new Map<
        string,
        Array<{ id: string; hashId: string }>
      >();
      for (const row of batchRows) {
        const dto = this.toDto(row);
        if (!dto) continue;
        if (dto.payload.kind === 'activity_plan_link') {
          const list = linksByTargetWorkout.get(dto.payload.workoutId) ?? [];
          list.push({ id: dto.id, hashId: dto.payload.hashId });
          linksByTargetWorkout.set(dto.payload.workoutId, list);
          if (
            dto.payload.previousWorkoutId &&
            dto.payload.previousWorkoutId !== dto.payload.workoutId
          ) {
            const released =
              batchSwapReleasedByWorkout.get(dto.payload.previousWorkoutId) ??
              new Set<string>();
            released.add(dto.payload.hashId);
            batchSwapReleasedByWorkout.set(
              dto.payload.previousWorkoutId,
              released,
            );
          }
        } else if (dto.payload.kind === 'activity_plan_unlink') {
          for (const linked of dto.payload.linkedWorkouts ?? []) {
            const released =
              batchSwapReleasedByWorkout.get(linked.workoutId) ??
              new Set<string>();
            released.add(dto.payload.hashId);
            batchSwapReleasedByWorkout.set(linked.workoutId, released);
          }
        }
      }
      for (const [, entries] of linksByTargetWorkout) {
        const distinctHashes = new Set(entries.map((entry) => entry.hashId));
        if (distinctHashes.size > 1) {
          for (const entry of entries) {
            conflictingLinkProposalIds.add(entry.id);
          }
        }
      }
    }

    const batchState = {
      detachedFromWorkout: new Map<string, Set<string>>(),
      batchSwapReleasedByWorkout,
    };

    for (const proposalId of requestedIds) {
      if (conflictingLinkProposalIds.has(proposalId)) {
        const message =
          'Multiple activities in this confirmation batch target the same workout. Choose one and withdraw the other before confirming.';
        results.push({
          id: proposalId,
          category: 'activities',
          status: 'CONFLICT',
          code: 'TARGET_WORKOUT_CONFLICT',
          message,
        });
        failed.push({
          id: proposalId,
          category: 'activities',
          code: 'TARGET_WORKOUT_CONFLICT',
          message,
        });
        continue;
      }
      try {
        const outcome = await this.applySingleProposalById(
          userId,
          proposalId,
          batchState,
        );
        results.push(outcome);
        if (outcome.status === 'APPLIED') {
          appliedIds.push(proposalId);
        } else {
          failed.push({
            id: proposalId,
            category: outcome.category ?? 'activities',
            code: outcome.code ?? outcome.status,
            message: outcome.message ?? outcome.status,
          });
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : String(error ?? 'Failed');
        const structuredCode = this.extractStructuredErrorCode(error);
        const isConflict =
          structuredCode === 'VERSION_CONFLICT' ||
          structuredCode === 'REFERENCE_CONFLICT' ||
          error instanceof ConflictException ||
          /version|conflict|stale|mismatch|409/i.test(message);
        const code =
          structuredCode || (isConflict ? 'VERSION_CONFLICT' : 'APPLY_FAILED');
        const category =
          (error as { proposalCategory?: PendingProposalCategory })
            ?.proposalCategory ?? 'activities';
        this.logger.warn(
          `[PendingProposal] Failed to apply proposalId=${proposalId} category=${category}: ${message}`,
        );
        results.push({
          id: proposalId,
          category,
          status: isConflict ? 'CONFLICT' : 'FAILED',
          code,
          message,
        });
        failed.push({
          id: proposalId,
          category,
          code,
          message,
        });
      }
    }

    return { appliedIds, results, failed };
  }

  private async applySingleProposalById(
    userId: string,
    proposalId: string,
    batchState?: {
      detachedFromWorkout: Map<string, Set<string>>;
      batchSwapReleasedByWorkout: Map<string, Set<string>>;
    },
  ): Promise<ConfirmPendingProposalItemResult> {
    const postCommitCallbacks: Array<() => Promise<void>> = [];
    let resolvedCategory: PendingProposalCategory | undefined;

    const outcome = await this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, userId);

      const row = await tx.coachDecision.findUnique({
        where: { id: proposalId },
        include: { context: { select: { userId: true } } },
      });
      const rowCategory = row
        ? categoryForEntityProposalDecisionType(row.decisionType)
        : null;
      if (!row || row.context.userId !== userId || !rowCategory) {
        return {
          id: proposalId,
          status: 'NOT_FOUND' as const,
          code: 'NOT_FOUND',
          message: 'Pending proposal not found',
        };
      }
      resolvedCategory = rowCategory;
      const proposal = this.toDto(row);
      if (!proposal) {
        return {
          id: proposalId,
          category: rowCategory,
          status: 'FAILED' as const,
          code: 'INVALID_PROPOSAL',
          message: 'Invalid pending proposal payload',
        };
      }

      if (row.state !== CoachDecisionState.PROPOSED) {
        if (row.state === CoachDecisionState.APPLIED) {
          return {
            id: proposalId,
            category: proposal.category,
            status: 'ALREADY_APPLIED' as const,
            code: 'ALREADY_APPLIED',
            message: 'Proposal was already applied',
          };
        }
        if (row.state === CoachDecisionState.SUPERSEDED) {
          return {
            id: proposalId,
            category: proposal.category,
            status: 'ALREADY_SUPERSEDED' as const,
            code: 'ALREADY_SUPERSEDED',
            message: 'Proposal was superseded by a newer proposal',
          };
        }
        return {
          id: proposalId,
          category: proposal.category,
          status: 'ALREADY_REJECTED' as const,
          code: 'ALREADY_REJECTED',
          message: 'Proposal was already withdrawn or discarded',
        };
      }

      try {
        if (proposal.payload.kind === 'athlete_memory_update') {
          const cb = await this.applyMemoryProposalInTransaction(
            tx,
            userId,
            proposal.payload,
          );
          if (cb) postCommitCallbacks.push(cb);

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
            throw new ConflictException({
              code: 'ALREADY_REJECTED',
              message: 'Proposal state changed before completion',
            });
          }
          return {
            id: proposal.id,
            category: proposal.category,
            status: 'APPLIED' as const,
          };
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
          const latest = await tx.coachDecision.findUnique({
            where: { id: proposal.id },
            select: { state: true },
          });
          if (latest?.state === CoachDecisionState.APPLIED) {
            return {
              id: proposal.id,
              category: proposal.category,
              status: 'ALREADY_APPLIED' as const,
              code: 'ALREADY_APPLIED',
              message: 'Proposal was already applied',
            };
          }
          if (latest?.state === CoachDecisionState.SUPERSEDED) {
            return {
              id: proposal.id,
              category: proposal.category,
              status: 'ALREADY_SUPERSEDED' as const,
              code: 'ALREADY_SUPERSEDED',
              message: 'Proposal was superseded by a newer proposal',
            };
          }
          return {
            id: proposal.id,
            category: proposal.category,
            status: 'ALREADY_REJECTED' as const,
            code: 'ALREADY_REJECTED',
            message: 'Proposal was already withdrawn or discarded',
          };
        }

        switch (proposal.payload.kind) {
          case 'day_marker_update':
            await this.applyDayMarkerProposal(tx, userId, proposal.payload);
            break;
          case 'fitness_metric_mutation': {
            if (proposal.payload.assessment) {
              const cb = await this.applyAssessmentFitnessProposalInTransaction(
                tx,
                userId,
                proposal.payload,
              );
              if (cb) postCommitCallbacks.push(cb);
            } else {
              const cb = await this.applyFitnessMetricProposal(
                tx,
                userId,
                proposal.payload,
              );
              if (cb) postCommitCallbacks.push(cb);
            }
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
              batchState,
            );
            if (cb) postCommitCallbacks.push(cb);
            break;
          }
          case 'activity_plan_unlink': {
            const cb = await this.applyActivityPlanUnlinkProposal(
              tx,
              userId,
              proposal.payload,
              batchState,
            );
            if (cb) postCommitCallbacks.push(cb);
            break;
          }
        }

        return {
          id: proposal.id,
          category: proposal.category,
          status: 'APPLIED' as const,
        };
      } catch (err) {
        if (err && typeof err === 'object' && resolvedCategory) {
          (err as { proposalCategory?: PendingProposalCategory }).proposalCategory =
            resolvedCategory;
        }
        throw err;
      }
    });

    if (outcome.status === 'APPLIED') {
      for (const cb of postCommitCallbacks) {
        try {
          await cb();
        } catch (error) {
          this.logger.warn(
            `[PendingProposal] afterCommit failed proposalId=${proposalId}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
    }

    return outcome;
  }

  private async applyDayMarkerProposal(
    tx: PrismaTx,
    userId: string,
    payload: DayMarkerProposalPayload,
  ) {
    const uniqueDateStrings = Array.from(new Set(payload.dates)).sort();
    const parsedDates = uniqueDateStrings.map(
      (dateStr) => new Date(`${dateStr}T00:00:00.000Z`),
    );
    if (parsedDates.length === 0) return;

    if (
      Array.isArray(payload.existingMarkers) &&
      typeof tx.calendarDayMarker?.findMany === 'function'
    ) {
      const currentRows = await tx.calendarDayMarker.findMany({
        where: {
          userId,
          date: { in: parsedDates },
        },
        orderBy: { date: 'asc' },
      });
      const currentByDate = new Map(
        currentRows.map((row) => [
          row.date.toISOString().slice(0, 10),
          {
            type: String(row.type),
            note: row.note ?? null,
            updatedAt:
              row.updatedAt instanceof Date
                ? row.updatedAt.toISOString()
                : typeof row.updatedAt === 'string'
                  ? row.updatedAt
                  : null,
          },
        ]),
      );
      const expectedByDate = new Map(
        payload.existingMarkers.map((item) => [
          item.date,
          {
            type: String(item.type),
            note: item.note ?? null,
            updatedAt: item.updatedAt ?? undefined,
          },
        ]),
      );
      for (const dateStr of uniqueDateStrings) {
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

    const fitnessMetricsRepo =
      typeof this.userQuery?.fitnessMetrics === 'function'
        ? this.userQuery.fitnessMetrics(tx)
        : null;
    if (
      (payload.targetDateManualRecordId !== undefined ||
        payload.previousValueSource !== undefined) &&
      typeof fitnessMetricsRepo?.findFirst === 'function'
    ) {
      const datePart = String(payload.effectiveDate ?? '')
        .trim()
        .slice(0, 10);
      const recordedAt = new Date(`${datePart}T00:00:00.000Z`);
      const currentRow = await fitnessMetricsRepo.findFirst({
        where: {
          userId,
          type: metricType,
          source: MetricSource.MANUAL,
          sport,
          recordedAt,
        },
        select: { id: true, value: true, value2: true },
      });
      const expectedHadManual =
        payload.targetDateManualRecordId != null ||
        payload.targetDateManualValue != null ||
        payload.previousValueSource === 'TARGET_DATE_MANUAL';
      if (!expectedHadManual) {
        if (currentRow) {
          throw new ConflictException({
            code: 'VERSION_CONFLICT',
            message: `${metricType} (${sport}) on ${datePart} was updated concurrently; refresh and review before confirming`,
          });
        }
      } else {
        const valueMismatch =
          !currentRow ||
          (payload.targetDateManualRecordId != null &&
            currentRow.id !== payload.targetDateManualRecordId) ||
          (payload.targetDateManualValue != null &&
            Math.abs(Number(currentRow.value) - payload.targetDateManualValue) >
              1e-6) ||
          (payload.targetDateManualValue2 !== undefined &&
            ((currentRow.value2 == null) !==
              (payload.targetDateManualValue2 == null) ||
              (currentRow.value2 != null &&
                payload.targetDateManualValue2 != null &&
                Math.abs(
                  Number(currentRow.value2) - payload.targetDateManualValue2,
                ) > 1e-6)));
        if (valueMismatch) {
          throw new ConflictException({
            code: 'VERSION_CONFLICT',
            message: `${metricType} (${sport}) on ${datePart} changed since proposal preview; refresh and review before confirming`,
          });
        }
      }
    }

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

  private async applyAssessmentFitnessProposalInTransaction(
    tx: PrismaTx,
    userId: string,
    payload: FitnessMetricProposalPayload,
  ): Promise<(() => Promise<void>) | undefined> {
    const assessment = payload.assessment;
    if (!assessment) return undefined;
    if (!this.fitnessApply) {
      throw new Error('Fitness assessment apply service is unavailable');
    }

    // Run full strong verification (proposalDigest, hashes, baseline, expiry)
    // and metric write inside the same user-locked transaction as CoachDecision.
    const applied = await this.fitnessApply.applyFromPendingProposal(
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
      { tx },
    );
    return (applied as { afterCommit?: () => Promise<void> })?.afterCommit;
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
    batchState?: {
      detachedFromWorkout: Map<string, Set<string>>;
      batchSwapReleasedByWorkout: Map<string, Set<string>>;
    },
  ): Promise<(() => Promise<void>) | undefined> {
    const alreadyDetachedOnTarget = batchState?.detachedFromWorkout.get(
      payload.workoutId,
    );
    const expectedTargetActivityHashId =
      payload.replacedActivityHashId !== undefined
        ? payload.replacedActivityHashId &&
          alreadyDetachedOnTarget?.has(payload.replacedActivityHashId)
          ? null
          : payload.replacedActivityHashId
        : undefined;
    const expectedCurrentWorkoutId =
      payload.previousWorkoutId !== undefined
        ? payload.previousWorkoutId &&
          batchState?.detachedFromWorkout
            .get(payload.previousWorkoutId)
            ?.has(payload.hashId)
          ? null
          : payload.previousWorkoutId
        : undefined;
    const targetIsSwappedInBatch = Boolean(
      payload.replacedActivityHashId &&
        (alreadyDetachedOnTarget?.has(payload.replacedActivityHashId) ||
          batchState?.batchSwapReleasedByWorkout
            .get(payload.workoutId)
            ?.has(payload.replacedActivityHashId)),
    );

    const linked = await this.planService.replaceActivityPlanLinkByHash(
      userId,
      payload.hashId,
      {
        workoutId: payload.workoutId,
        ...(payload.expectedWorkoutDate
          ? { expectedScheduledDate: payload.expectedWorkoutDate }
          : {}),
        ...(!targetIsSwappedInBatch &&
        typeof payload.expectedWorkoutRevision === 'number'
          ? { expectedWorkoutRevision: payload.expectedWorkoutRevision }
          : {}),
        ...(expectedCurrentWorkoutId !== undefined
          ? { expectedCurrentWorkoutId }
          : {}),
        ...(expectedTargetActivityHashId !== undefined
          ? { expectedTargetActivityHashId }
          : {}),
      },
      {
        source: 'ai',
        action: 'activity_plan_link',
        decisionId: proposalId,
      },
      undefined,
      { tx },
    );
    if (batchState && payload.previousWorkoutId) {
      const set =
        batchState.detachedFromWorkout.get(payload.previousWorkoutId) ??
        new Set<string>();
      set.add(payload.hashId);
      batchState.detachedFromWorkout.set(payload.previousWorkoutId, set);
    }
    if (batchState && payload.replacedActivityHashId) {
      const set =
        batchState.detachedFromWorkout.get(payload.workoutId) ??
        new Set<string>();
      set.add(payload.replacedActivityHashId);
      batchState.detachedFromWorkout.set(payload.workoutId, set);
    }
    const linkedPlanId =
      linked?.linkedPlanWorkout?.planId ?? payload.planId ?? null;
    const affectedWorkoutIds = Array.from(
      new Set([
        ...(linked?.affectedWorkoutIds ?? [payload.workoutId]),
        ...(payload.previousWorkoutId ? [payload.previousWorkoutId] : []),
      ]),
    );
    const affectedDays = linked?.affectedDays ?? [];
    if (
      typeof this.planService.notifyActivityLinkChanged === 'function' &&
      (affectedWorkoutIds.length > 0 || affectedDays.length > 0)
    ) {
      return () =>
        this.planService.notifyActivityLinkChanged(
          userId,
          'activity_link',
          affectedWorkoutIds,
          linkedPlanId,
          affectedDays.length > 0 ? affectedDays : undefined,
        );
    }
    return undefined;
  }

  private async applyActivityPlanUnlinkProposal(
    tx: PrismaTx,
    userId: string,
    payload: ActivityPlanUnlinkProposalPayload,
    batchState?: {
      detachedFromWorkout: Map<string, Set<string>>;
      batchSwapReleasedByWorkout: Map<string, Set<string>>;
    },
  ): Promise<(() => Promise<void>) | undefined> {
    const expectedLinks = payload.linkedWorkouts?.length
      ? payload.linkedWorkouts.map((item) => ({
          ...(item.linkId ? { linkId: item.linkId } : {}),
          workoutId: item.workoutId,
        }))
      : undefined;
    const removed = await this.planService.removeActivityPlanLinkByHash(
      userId,
      payload.hashId,
      expectedLinks ? { tx, expectedLinks } : { tx },
    );
    const affectedWorkoutIds = Array.from(
      new Set([
        ...(removed?.affectedWorkoutIds ?? []),
        ...(payload.linkedWorkouts?.map((item) => item.workoutId) ?? []),
      ]),
    );
    const affectedDays = Array.from(
      new Set([
        ...(removed?.affectedDays ?? []),
        ...(payload.linkedWorkouts
          ?.map((item) => item.workoutDate)
          .filter((d): d is string => Boolean(d)) ?? []),
        ...(payload.activityDate ? [payload.activityDate] : []),
      ]),
    );
    const affectedPlanId =
      removed?.affectedPlanId ??
      (payload.linkedWorkouts?.length === 1
        ? (payload.linkedWorkouts[0].planId ?? null)
        : null);
    if (batchState) {
      for (const wid of affectedWorkoutIds) {
        const set =
          batchState.detachedFromWorkout.get(wid) ?? new Set<string>();
        set.add(payload.hashId);
        batchState.detachedFromWorkout.set(wid, set);
      }
    }
    if (
      typeof this.planService.notifyActivityLinkChanged === 'function' &&
      (affectedWorkoutIds.length > 0 || affectedDays.length > 0)
    ) {
      return () =>
        this.planService.notifyActivityLinkChanged(
          userId,
          'activity_unlink',
          affectedWorkoutIds,
          affectedPlanId,
          affectedDays.length > 0 ? affectedDays : undefined,
        );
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

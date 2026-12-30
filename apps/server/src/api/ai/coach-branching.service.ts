import { parsePositiveIntEnv } from '@/utils/config-number.util';
import { pendingCalendarCoursePreviews } from './pending-calendar-course-previews';
import { I18nContext } from 'nestjs-i18n';
import { PlanCalendarDraftService } from '../plan/application/plan-calendar-draft.service';
import { requiresCourseDateCheck } from '../plan/application/calendar-proposal-dates';
import { publicRuntimeText } from '@/utils/public-runtime-copy';
import { WorkoutDefinitionService } from '@/api/workout/workout-definition.service';
import {
  isPrismaSerializableConflict,
  MAX_SERIALIZABLE_ATTEMPTS,
  serializableRetryDelayMs,
} from '@/prisma/prisma-transaction-errors';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import { PlanLinkMatcherService } from '../plan/application/plan-link-matcher.service';
import { ConflictException, Injectable, Optional } from '@nestjs/common';
import {
  CoachApplyResult,
  CoachDecisionRiskTier,
  CoachDecisionState,
  CoachFlowStatus,
  CoachThreadKind,
  type Prisma,
} from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import type { PrismaTx } from '@/prisma/prisma-db';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';
import { PlanService } from '../plan/plan.service';
import { PlanQueryService } from '../plan/application/plan-query.service';
import { PlanProposalApplyService } from '../plan/application/plan-proposal-apply.service';
import { PlanProposalService } from '../plan/application/plan-proposal.service';
import type {
  PlanProposalPreviewRequest,
  PlanProposalPreviewResult,
} from '@shared/plan-proposal';
import { CoachContextService } from '../plan/coach-context.service';
import { UpdatePlanWorkoutDto } from '../plan/dto/update-plan-workout.dto';
import { UpdatePlanDto } from '../plan/dto/update-plan.dto';
import {
  PLAN_SPORT_TYPES,
  PLAN_WORKOUT_STATUSES,
  type PlanSportType,
  type PlanWorkoutStatus,
} from '../plan/plan.constants';
import { asRecord } from './core/ai-common.util';
import {
  isListablePendingCoachDecision,
  presentPendingCoachDecision,
  presentReviewGuidance,
  rankPendingCoachDecisions,
} from './pending-coach-decision.presenter';
import {
  canApplyCoachDecisionOnContext,
  canOpenCoachBranch,
  isOpenNextLifecyclePayload,
} from './coach-branching-finalized';
import { isOwnDecisionHeadAdvance } from './coach-decision-apply-conflict';
import {
  currentDecisionConfirmation,
  workoutChangeDiff,
  workoutChangeSnapshot,
} from './core/coach-workout-change';
import { getStoredCoachLegacyMessage } from './core/coach-history-messages';
import { CoachAssessmentCaseQueryService } from './athlete-state/coach-assessment-case-query.service';
import { PREVIEW_BACKED_PLAN_DECISION_TYPES } from './coach-state-context.service';
import { ALL_ENTITY_PROPOSAL_DECISION_TYPES } from '@shared/coach-pending-proposal';

function toSafeString(v: unknown): string {
  return String(v ?? '').trim();
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return (value ?? {}) as Prisma.InputJsonValue;
}

function isPlanWorkoutStatus(value: string): value is PlanWorkoutStatus {
  return (PLAN_WORKOUT_STATUSES as readonly string[]).includes(value);
}

function asPlanSportType(value: unknown): PlanSportType | null {
  const raw = String(value ?? '');
  return (PLAN_SPORT_TYPES as readonly string[]).includes(raw)
    ? (raw as PlanSportType)
    : null;
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function asNullableString(value: unknown): string | null | undefined {
  if (value === null) return null;
  return typeof value === 'string' ? value : undefined;
}

function asUpdatePlanWorkoutDto(value: unknown): UpdatePlanWorkoutDto | null {
  const rec = asRecord(value);
  if (!rec) return null;
  const sportType = asPlanSportType(rec.sportType);
  const weekIndex = Number(rec.weekIndex);
  const dayIndex = Number(rec.dayIndex);
  if (
    !sportType ||
    !Number.isInteger(weekIndex) ||
    weekIndex < 1 ||
    weekIndex > 520 ||
    !Number.isInteger(dayIndex) ||
    dayIndex < 1 ||
    dayIndex > 7 ||
    (rec.sessionIndex !== undefined &&
      (!Number.isInteger(rec.sessionIndex) || Number(rec.sessionIndex) < 1))
  ) {
    return null;
  }
  return {
    weekIndex,
    dayIndex,
    sessionIndex:
      typeof rec.sessionIndex === 'number' ? rec.sessionIndex : undefined,
    sportType,
    sportDefinitionCode: asNullableString(rec.sportDefinitionCode),
    text: asOptionalString(rec.text),
    notes: asNullableString(rec.notes),
    name: asNullableString(rec.name),
    reason: asOptionalString(rec.reason),
    expectedRevision:
      typeof rec.expectedRevision === 'number' &&
      Number.isInteger(rec.expectedRevision) &&
      rec.expectedRevision >= 1
        ? rec.expectedRevision
        : undefined,
    definition:
      rec.definition && typeof rec.definition === 'object'
        ? (rec.definition as UpdatePlanWorkoutDto['definition'])
        : undefined,
    blocks: rec.blocks,
  };
}

function asUpdatePlanWorkoutInput(
  value: unknown,
): NonNullable<UpdatePlanDto['workouts']>[number] | null {
  const dto = asUpdatePlanWorkoutDto(value);
  if (!dto) return null;
  const rec = asRecord(value);
  return {
    ...dto,
    sportType: dto.sportType ?? 'UNKNOWN',
    id: typeof rec?.id === 'string' ? rec.id : undefined,
  };
}

@Injectable()
export class CoachBranchingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly planService: PlanService,
    private readonly coachContext: CoachContextService,
    private readonly planQuery: PlanQueryService,
    private readonly planProposals: PlanProposalApplyService,
    private readonly planProposalPreviews: PlanProposalService,
    @Optional()
    private readonly assessmentCases?: CoachAssessmentCaseQueryService,
    @Optional() private readonly workoutMatcher?: PlanLinkMatcherService,
    @Optional() private readonly calendarDrafts?: PlanCalendarDraftService,
    @Optional() private readonly workoutDefinitions?: WorkoutDefinitionService,
  ) {}

  private fail(message: string): never {
    throw new BusinessException({
      code: BUSINESS_ERROR_CODE.COMMON,
      message,
    });
  }

  private async requireContextOwner(
    userId: string,
    contextId: string,
    tx?: PrismaTx,
  ) {
    const context = await this.planQuery.findContextById(
      contextId,
      undefined,
      tx,
    );
    if (!context || context.userId !== userId) {
      this.fail(
        publicRuntimeText(I18nContext.current()?.lang, 'coachContextMissing'),
      );
    }
    return context;
  }

  private async requireBranchOwner(
    userId: string,
    branchId: string,
    tx?: PrismaTx,
  ) {
    const branch = await (tx ?? this.prisma).coachBranch.findUnique({
      where: { id: branchId },
      include: {
        context: true,
        thread: true,
      },
    });
    if (!branch || branch.context.userId !== userId) {
      this.fail('Coach branch not found');
    }
    return branch;
  }

  private async requireDecisionOwner(userId: string, decisionId: string) {
    const decision = await this.prisma.coachDecision.findUnique({
      where: { id: decisionId },
      include: {
        context: true,
        branch: true,
      },
    });
    if (!decision || decision.context.userId !== userId) {
      this.fail('Coach decision not found');
    }
    return decision;
  }

  private async getOrCreateMainThread(tx: PrismaTx, contextId: string) {
    const existing = await tx.coachThread.findFirst({
      where: { contextId, kind: CoachThreadKind.MAIN },
    });
    if (existing) return existing;
    return tx.coachThread.create({
      data: {
        contextId,
        kind: CoachThreadKind.MAIN,
        status: CoachFlowStatus.OPEN,
      },
    });
  }

  /**
   * `msgSeq` is unique across the whole thread, not per branch. Always allocate
   * it by atomically advancing the thread head so concurrent writers and new
   * branch source messages share the same sequence.
   */
  private async nextThreadMessageSeq(tx: PrismaTx, threadId: string) {
    const thread = await tx.coachThread.update({
      where: { id: threadId },
      data: {
        headMsgSeq: { increment: 1 },
      },
      select: { headMsgSeq: true },
    });
    return thread.headMsgSeq;
  }

  async openBranch(
    args: {
      userId: string;
      contextId?: string;
      planId?: string;
      anchor?: { baseEventSeq?: number; baseCommitId?: string | null };
      openReason?: string;
      sourceNode?: unknown;
      allowFinalized?: boolean;
    },
    transaction?: PrismaTx,
  ) {
    const context = args.contextId
      ? await this.requireContextOwner(args.userId, args.contextId, transaction)
      : args.planId
        ? await this.coachContext.ensureContext({
            userId: args.userId,
            planId: args.planId,
            tx: transaction,
          })
        : null;
    if (!context || context.userId !== args.userId) {
      this.fail('Coach context not found');
    }
    if (
      !canOpenCoachBranch({
        status: context.status,
        allowFinalized: args.allowFinalized,
      })
    ) {
      this.fail('Context is not active');
    }

    const baseEventSeq =
      typeof args.anchor?.baseEventSeq === 'number'
        ? args.anchor.baseEventSeq
        : context.headEventSeq;
    if (
      typeof args.anchor?.baseEventSeq === 'number' &&
      args.anchor.baseEventSeq !== context.headEventSeq
    ) {
      this.fail('BASE_VERSION_MISMATCH');
    }

    const write = async (tx: PrismaTx) => {
      const thread = await this.getOrCreateMainThread(tx, context.id);
      const latestCommit = await tx.coachCommit.findFirst({
        where: { contextId: context.id },
        orderBy: [{ eventToSeq: 'desc' }, { createdAt: 'desc' }],
      });
      let branch = await tx.coachBranch.create({
        data: {
          threadId: thread.id,
          contextId: context.id,
          status: CoachFlowStatus.OPEN,
          baseEventSeq,
          baseCommitId:
            toSafeString(args.anchor?.baseCommitId) || latestCommit?.id || null,
          openedBy: args.userId,
          openReason: toSafeString(args.openReason) || null,
        },
      });

      if (args.sourceNode != null) {
        const msgSeq = await this.nextThreadMessageSeq(tx, thread.id);
        await tx.coachBranchMessage.create({
          data: {
            threadId: thread.id,
            branchId: branch.id,
            msgSeq,
            role: 'system',
            content: {
              kind: 'branch_open',
              sourceNode: asJson(args.sourceNode),
            } as Prisma.InputJsonValue,
          },
        });
        branch = await tx.coachBranch.update({
          where: { id: branch.id },
          data: { headMsgSeq: msgSeq },
        });
      }

      return { branch };
    };
    return transaction ? write(transaction) : this.prisma.$transaction(write);
  }

  async bindStartConversationBranch(args: {
    userId: string;
    sid: string;
    branchId: string | null;
    revision: number;
    preserveClosedBranch?: boolean;
  }) {
    return this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, args.userId);
      const session = await tx.aiCoachSession.findUnique({
        where: { userId_id: { userId: args.userId, id: args.sid } },
      });
      if (
        !session?.planStartPlanId ||
        session.planStartRevision !== args.revision ||
        (args.branchId &&
          session.planStartBranchId &&
          args.branchId !== session.planStartBranchId)
      )
        this.fail('START_SESSION_CHANGED');
      if (session.planStartBranchId) {
        const branch = await tx.coachBranch.findFirst({
          where: {
            id: session.planStartBranchId,
            context: { userId: args.userId, planId: session.planStartPlanId },
          },
        });
        if (!branch) this.fail('START_SESSION_MISMATCH');
        if (branch.status !== 'CLOSED' || args.preserveClosedBranch)
          return branch;
      }
      if (args.branchId && !session.planStartBranchId)
        this.fail('START_SESSION_MISMATCH');
      const context = await this.coachContext.ensureContext({
        userId: args.userId,
        planId: session.planStartPlanId,
        tx,
      });
      const thread = await this.getOrCreateMainThread(tx, context.id);
      const branch = await tx.coachBranch.create({
        data: {
          threadId: thread.id,
          contextId: context.id,
          baseEventSeq: context.headEventSeq,
          openedBy: args.userId,
          openReason: 'plan_start',
        },
      });
      await tx.aiCoachSession.update({
        where: { userId_id: { userId: args.userId, id: args.sid } },
        data: { planStartBranchId: branch.id },
      });
      return branch;
    });
  }

  async closeBranch(args: {
    userId: string;
    branchId: string;
    mode: 'CLOSED' | 'ABANDONED';
    reason?: string;
  }) {
    const branch = await this.requireBranchOwner(args.userId, args.branchId);
    const mode = args.mode === 'ABANDONED' ? 'ABANDONED' : 'CLOSED';
    const updated = await this.prisma.coachBranch.update({
      where: { id: branch.id },
      data: {
        status: mode,
        closedAt: new Date(),
        openReason:
          toSafeString(args.reason) ||
          (branch.openReason ? branch.openReason : null),
      },
    });
    return { branch: updated };
  }

  async appendBranchMessage(args: {
    userId: string;
    branchId: string;
    role?: string;
    message: unknown;
    toolCalls?: unknown;
    toolResults?: unknown;
    parentMsgId?: string | null;
    tokenIn?: number | null;
    tokenOut?: number | null;
    allowTerminalWrite?: boolean;
  }) {
    const branch = await this.requireBranchOwner(args.userId, args.branchId);
    if (
      branch.status !== CoachFlowStatus.OPEN &&
      branch.status !== CoachFlowStatus.SQUASHED &&
      branch.status !== CoachFlowStatus.REBASE_REQUIRED &&
      !args.allowTerminalWrite
    ) {
      this.fail('Branch is not writable');
    }

    return this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(
        tx,
        `coach-thread:${branch.threadId}`,
      );
      const msgSeq = await this.nextThreadMessageSeq(tx, branch.threadId);

      const msg = await tx.coachBranchMessage.create({
        data: {
          threadId: branch.threadId,
          branchId: branch.id,
          msgSeq,
          role: toSafeString(args.role) || 'user',
          content: asJson(args.message),
          toolCalls:
            args.toolCalls == null ? undefined : asJson(args.toolCalls),
          toolResults:
            args.toolResults == null ? undefined : asJson(args.toolResults),
          parentMsgId: toSafeString(args.parentMsgId) || null,
          tokenIn:
            typeof args.tokenIn === 'number' ? Math.trunc(args.tokenIn) : null,
          tokenOut:
            typeof args.tokenOut === 'number'
              ? Math.trunc(args.tokenOut)
              : null,
        },
      });

      await tx.coachBranch.update({
        where: { id: branch.id },
        data: {
          headMsgSeq: msgSeq,
        },
      });

      return { message: msg };
    });
  }

  async compactBranch(args: {
    userId: string;
    branchId: string;
    fromSeq: number;
    toSeq: number;
    summaryText?: string;
    summaryJson?: unknown;
    model?: string;
  }) {
    const branch = await this.requireBranchOwner(args.userId, args.branchId);
    if (args.fromSeq > args.toSeq) {
      this.fail('Invalid seq range');
    }

    const messages = await this.prisma.coachBranchMessage.findMany({
      where: {
        branchId: branch.id,
        msgSeq: { gte: args.fromSeq, lte: args.toSeq },
      },
      orderBy: { msgSeq: 'asc' },
      take: 200,
    });

    const fallbackSummary = messages
      .map((m) => {
        const c = asRecord(m.content);
        if (!c) return '';
        if (typeof c.text === 'string') return c.text;
        if (Array.isArray(c.content)) {
          return c.content
            .map((block) => {
              const b = asRecord(block);
              return b?.type === 'text' && typeof b.text === 'string'
                ? b.text
                : '';
            })
            .filter(Boolean)
            .join(' ');
        }
        return '';
      })
      .filter(Boolean)
      .join(' ')
      .slice(0, 1000);

    const compaction = await this.prisma.coachBranchCompaction.create({
      data: {
        branchId: branch.id,
        fromSeq: args.fromSeq,
        toSeq: args.toSeq,
        summaryText: toSafeString(args.summaryText) || fallbackSummary || null,
        summaryJson:
          args.summaryJson == null ? undefined : asJson(args.summaryJson),
        model: toSafeString(args.model) || null,
      },
    });

    return { compaction };
  }

  async squashBranch(
    args: {
      userId: string;
      branchId: string;
      mode?: 'AUTO' | 'MANUAL';
      riskTier?: 'LOW' | 'HIGH';
      decisionType?: string;
      binding?: { sid: string; branchId: string; userMessageId?: string };
      payload?: unknown;
      rationale?: string;
      confidence?: number;
      options?: Array<{
        optionKey: string;
        title?: string;
        pros?: unknown;
        cons?: unknown;
        impact?: unknown;
        isSelected?: boolean;
      }>;
    },
    transaction?: PrismaTx,
  ) {
    const branch = await this.requireBranchOwner(
      args.userId,
      args.branchId,
      transaction,
    );
    if (
      branch.status !== CoachFlowStatus.OPEN &&
      branch.status !== CoachFlowStatus.SQUASHED &&
      branch.status !== CoachFlowStatus.REBASE_REQUIRED
    ) {
      this.fail('Branch cannot be squashed in current status');
    }

    const decisionType = toSafeString(args.decisionType);
    if (!decisionType) {
      this.fail('decisionType is required');
    }

    let payload = args.payload;
    if (payload == null || typeof payload !== 'object') {
      this.fail('decision payload is required');
    }
    const rec = asRecord(payload)!;
    if (rec.planId && rec.planId !== branch.context.planId)
      this.fail('Decision must target the branch plan');
    if (
      decisionType === 'PLAN_ADAPTATION' ||
      decisionType === 'PLAN_START' ||
      decisionType === 'PLAN_SCHEDULE' ||
      decisionType === 'PLAN_SUPERSESSION'
    ) {
      const previewId = toSafeString(rec.previewId);
      if (!previewId) this.fail('previewId is required');
      const expectedMode =
        decisionType === 'PLAN_ADAPTATION'
          ? 'ADAPT'
          : decisionType === 'PLAN_SCHEDULE'
            ? 'SCHEDULE'
            : decisionType === 'PLAN_START'
              ? 'START'
              : 'SUPERSEDE';
      payload = await this.planProposalPreviews.resolveDecisionPayload({
        userId: args.userId,
        sourcePlanId: branch.context.planId,
        previewId,
        mode: expectedMode,
        binding: args.binding,
      });
    }
    if (
      decisionType === 'PLAN_WORKOUT_UPDATE' ||
      decisionType === 'PLAN_WORKOUT_BATCH_UPDATE' ||
      decisionType === 'PLAN_WORKOUT_SCHEDULE'
    ) {
      const changes = this.workoutChanges(decisionType, rec);
      const detail = await this.planService.getPlanDetail(
        args.userId,
        branch.context.planId,
      );
      const workouts = detail.plan?.workouts ?? [];
      if (decisionType === 'PLAN_WORKOUT_BATCH_UPDATE') {
        const scope = asRecord(rec.scope);
        const from = Number(scope?.weekFrom),
          to = Number(scope?.weekTo);
        if (
          !Number.isInteger(from) ||
          !Number.isInteger(to) ||
          from < 1 ||
          to < from ||
          (detail.plan?.planningMode !== 'ROLLING' &&
            to > (detail.plan?.periodWeeks ?? 0))
        )
          this.fail('Batch scope must specify a valid inclusive week range');
        const expected = workouts.filter(
          (w) =>
            w.weekIndex >= from &&
            w.weekIndex <= to &&
            w.status !== 'DONE' &&
            w.status !== 'SKIPPED',
        );
        if (
          expected.length !== changes.length ||
          expected.some((w) => !changes.some((c) => c.workoutId === w.id))
        )
          this.fail(
            'Batch changes must cover every pending workout in the agreed scope; do not silently reduce it to one week',
          );
      }
      const verified = changes.map((change) => {
        const before = workouts.find((w) => w.id === change.workoutId);
        if (!before || before.status === 'DONE' || before.status === 'SKIPPED')
          this.fail('Editable workout not found in branch plan');
        const dto = {
          ...change.dto,
          ...(typeof before.revision === 'number' &&
          Number.isInteger(before.revision) &&
          before.revision >= 1
            ? { expectedRevision: before.revision }
            : {}),
          sessionIndex: change.dto.sessionIndex ?? before.sessionIndex,
          name: change.dto.name === undefined ? before.name : change.dto.name,
          notes:
            change.dto.notes === undefined ? before.notes : change.dto.notes,
          sportDefinitionCode:
            change.dto.sportDefinitionCode === undefined &&
            change.dto.sportType === before.sportType
              ? before.sportDefinitionCode
              : change.dto.sportDefinitionCode,
        };
        return {
          ...change,
          dto,
          before: workoutChangeSnapshot(before),
          diff: workoutChangeDiff(before, { ...before, ...dto }),
        };
      });
      const additions =
        decisionType === 'PLAN_WORKOUT_SCHEDULE'
          ? this.workoutAdditions(decisionType, rec)
          : [];
      if (decisionType === 'PLAN_WORKOUT_SCHEDULE') {
        const targetDtos = [
          ...verified.map((change) => change.dto),
          ...additions,
        ];
        const targetPositions = targetDtos.map(
          (dto) => `${dto.weekIndex}:${dto.dayIndex}:${dto.sessionIndex ?? 1}`,
        );
        if (new Set(targetPositions).size !== targetPositions.length)
          this.fail('Workout schedule contains duplicate target positions');
        const changedIds = new Set(verified.map((change) => change.workoutId));
        for (const dto of targetDtos) {
          if (
            detail.plan?.planningMode !== 'ROLLING' &&
            dto.weekIndex > (detail.plan?.periodWeeks ?? 0)
          )
            this.fail('Workout target is outside the plan period');
          const occupied = workouts.find(
            (workout) =>
              workout.weekIndex === dto.weekIndex &&
              workout.dayIndex === dto.dayIndex &&
              workout.sessionIndex === (dto.sessionIndex ?? 1) &&
              !changedIds.has(workout.id),
          );
          if (occupied)
            this.fail('Workout addition target position is already occupied');
        }
      }
      payload = {
        ...rec,
        planId: branch.context.planId,
        verifiedChanges: verified,
        ...(additions.length
          ? {
              verifiedAdditions: additions.map((dto) => ({ dto })),
              additions: additions.map((dto) => ({ dto })),
            }
          : {}),
        ...(decisionType === 'PLAN_WORKOUT_UPDATE'
          ? { dto: verified[0].dto }
          : {
              changes: verified.map(({ workoutId, dto }) => ({
                workoutId,
                dto,
              })),
            }),
      };
    }
    if (decisionType === 'PLAN_WORKOUT_ADD') {
      const additions = this.workoutAdditions(decisionType, rec);
      const detail = await this.planService.getPlanDetail(
        args.userId,
        branch.context.planId,
      );
      const dto = additions[0];
      if (
        detail.plan?.planningMode !== 'ROLLING' &&
        dto.weekIndex > (detail.plan?.periodWeeks ?? 0)
      )
        this.fail('Workout target is outside the plan period');
      const occupied = (detail.plan?.workouts ?? []).find(
        (workout) =>
          workout.weekIndex === dto.weekIndex &&
          workout.dayIndex === dto.dayIndex &&
          workout.sessionIndex === (dto.sessionIndex ?? 1),
      );
      if (occupied)
        this.fail('Workout addition target position is already occupied');
      payload = {
        ...rec,
        planId: branch.context.planId,
        dto,
        verifiedAdditions: [{ dto }],
      };
    }

    const write = async (tx: PrismaTx) => {
      await acquireHashtextAdvisoryXactLock(tx, args.userId);
      const latestContext =
        typeof tx.coachContext?.findUnique === 'function'
          ? await tx.coachContext.findUnique({
              where: { id: branch.contextId },
              select: { headEventSeq: true },
            })
          : null;
      const effectiveBaseEventSeq =
        typeof latestContext?.headEventSeq === 'number'
          ? latestContext.headEventSeq
          : branch.baseEventSeq;
      const decision = await tx.coachDecision.create({
        data: {
          branchId: branch.id,
          contextId: branch.contextId,
          state: CoachDecisionState.PROPOSED,
          riskTier:
            args.riskTier === 'LOW'
              ? CoachDecisionRiskTier.LOW
              : CoachDecisionRiskTier.HIGH,
          decisionType,
          payload: asJson(payload),
          rationale: toSafeString(args.rationale) || null,
          confidence:
            decisionType !== 'PLAN_ADAPTATION' &&
            decisionType !== 'PLAN_START' &&
            decisionType !== 'PLAN_SCHEDULE' &&
            decisionType !== 'PLAN_SUPERSESSION' &&
            typeof args.confidence === 'number'
              ? Number(args.confidence)
              : null,
          createdBy: args.userId,
          baseEventSeq: effectiveBaseEventSeq,
        },
      });

      if (
        decisionType === 'PLAN_ADAPTATION' ||
        decisionType === 'PLAN_START' ||
        decisionType === 'PLAN_SCHEDULE' ||
        decisionType === 'PLAN_SUPERSESSION'
      ) {
        await this.planProposalPreviews.claimDecision({
          previewId: toSafeString(asRecord(payload)?.previewId),
          decisionId: decision.id,
          userId: args.userId,
          sourcePlanId: branch.context.planId,
          tx,
        });
      }

      await tx.coachDecision.updateMany({
        where: {
          branchId: branch.id,
          id: { not: decision.id },
          OR: [
            { decisionType: { not: 'PLAN_SCHEDULE' } },
            { planProposalPreview: { is: null } },
            { planProposalPreview: { is: { calendarAdjustmentId: null } } },
          ],
          state: {
            in: [
              CoachDecisionState.DRAFT,
              CoachDecisionState.PROPOSED,
              CoachDecisionState.APPROVED,
            ],
          },
        },
        data: {
          state: CoachDecisionState.SUPERSEDED,
          supersededByDecisionId: decision.id,
        },
      });

      if (branch.openReason === 'decision_rebase') {
        const source = await tx.coachBranchMessage.findFirst({
          where: {
            branchId: branch.id,
            role: 'system',
            content: { path: ['kind'], equals: 'decision_rebase' },
          },
          orderBy: { msgSeq: 'asc' },
          select: { content: true },
        });
        const sourceId = toSafeString(
          asRecord(source?.content)?.sourceDecisionId,
        );
        if (sourceId)
          await tx.coachDecision.updateMany({
            where: {
              id: sourceId,
              contextId: branch.contextId,
              state: { in: ['DRAFT', 'PROPOSED', 'APPROVED'] },
            },
            data: {
              state: CoachDecisionState.SUPERSEDED,
              supersededByDecisionId: decision.id,
            },
          });
      }
      if (Array.isArray(args.options) && args.options.length > 0) {
        await tx.coachDecisionOption.createMany({
          data: args.options
            .map((o) => ({
              decisionId: decision.id,
              optionKey: toSafeString(o.optionKey),
              title: toSafeString(o.title) || null,
              pros: o.pros == null ? undefined : asJson(o.pros),
              cons: o.cons == null ? undefined : asJson(o.cons),
              impact: o.impact == null ? undefined : asJson(o.impact),
              isSelected: Boolean(o.isSelected),
            }))
            .filter((o) => o.optionKey.length > 0),
          skipDuplicates: true,
        });
      }

      await tx.coachBranch.update({
        where: { id: branch.id },
        data: {
          status: CoachFlowStatus.SQUASHED,
          baseEventSeq: effectiveBaseEventSeq,
        },
      });

      await tx.coachAssessmentCase.updateMany({
        where: {
          branchId: branch.id,
          status: 'DECISION_READY',
        },
        data: { decisionId: decision.id, revision: { increment: 1 } },
      });

      const options = await tx.coachDecisionOption.findMany({
        where: { decisionId: decision.id },
        orderBy: { createdAt: 'asc' },
      });

      return { decision, options };
    };
    return transaction ? write(transaction) : this.prisma.$transaction(write);
  }

  async canUseDecisionTools(args: {
    userId: string;
    branchId: string;
  }): Promise<boolean> {
    const branch = await this.prisma.coachBranch.findUnique({
      where: { id: args.branchId },
      select: {
        status: true,
        context: {
          select: {
            userId: true,
            status: true,
          },
        },
      },
    });
    return Boolean(
      branch &&
      branch.context.userId === args.userId &&
      branch.context.status === 'ACTIVE' &&
      (branch.status === CoachFlowStatus.OPEN ||
        branch.status === CoachFlowStatus.SQUASHED ||
        branch.status === CoachFlowStatus.REBASE_REQUIRED),
    );
  }

  async currentConversationBranch(args: {
    userId: string;
    sid: string;
    userMessageId: string;
    planId?: string;
  }) {
    return this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, args.userId);
      const latest = await tx.aiCoachMessage.findFirst({
        where: { userId: args.userId, sessionId: args.sid, role: 'USER' },
        orderBy: { sequence: 'desc' },
        select: { id: true },
      });
      const attempt = await tx.coachRunAttempt.findFirst({
        where: {
          userId: args.userId,
          inputMessageId: args.userMessageId,
          cancelRequestedAt: null,
          status: 'running',
          run: { userId: args.userId, sessionId: args.sid, status: 'running' },
        },
        include: { run: true },
      });
      if (
        latest?.id !== args.userMessageId ||
        !attempt ||
        attempt.run.activeAttemptId !== attempt.id
      )
        this.fail('SCHEDULE_RUN_CHANGED');
      if (attempt.run.branchId || !args.planId) return attempt.run.branchId;
      const plan = await this.planQuery.findPlan(
        {
          where: {
            id: args.planId,
            userId: args.userId,
            status: { in: ['ACTIVE', 'PAUSED'] },
          },
          select: { id: true },
        },
        tx,
      );
      if (!plan) this.fail('SCHEDULE_PLAN_NOT_FOUND');
      const context = await this.coachContext.ensureContext({
        userId: args.userId,
        planId: args.planId,
        tx,
      });
      const thread = await this.getOrCreateMainThread(tx, context.id);
      const branch = await tx.coachBranch.create({
        data: {
          threadId: thread.id,
          contextId: context.id,
          baseEventSeq: context.headEventSeq,
          openedBy: args.userId,
          openReason: 'conversation_schedule',
        },
      });
      await tx.coachRun.update({
        where: { id: attempt.runId },
        data: { branchId: branch.id },
      });
      return branch.id;
    });
  }

  /**
   * Reuse an open/squashed branch already attached to this conversation and plan
   * so repeated drafts in the same general chat supersede earlier drafts instead
   * of creating orphaned parallel branches.
   */
  async ensureConversationBranch(args: {
    userId: string;
    sid?: string | null;
    userMessageId?: string | null;
    planId: string;
    openReason?: string;
    sourceNode?: unknown;
  }) {
    const sid = toSafeString(args.sid);
    if (!sid) {
      const opened = await this.openBranch({
        userId: args.userId,
        planId: args.planId,
        openReason: args.openReason ?? 'conversation_adjustment',
        sourceNode: args.sourceNode,
      });
      return opened.branch.id;
    }

    return this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, args.userId);
      const context = await this.coachContext.ensureContext({
        userId: args.userId,
        planId: args.planId,
        tx,
      });
      if (!canOpenCoachBranch({ status: context.status })) {
        this.fail('Context is not active');
      }

      const existingRun = await tx.coachRun.findFirst({
        where: {
          userId: args.userId,
          sessionId: sid,
          branchId: { not: null },
        },
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        select: { id: true, branchId: true },
      });
      let branchId: string | null = null;
      if (existingRun?.branchId) {
        const existingBranch = await tx.coachBranch.findFirst({
          where: {
            id: existingRun.branchId,
            contextId: context.id,
            status: {
              in: [
                CoachFlowStatus.OPEN,
                CoachFlowStatus.SQUASHED,
                CoachFlowStatus.REBASE_REQUIRED,
              ],
            },
          },
          select: { id: true },
        });
        if (existingBranch) branchId = existingBranch.id;
      }

      if (!branchId) {
        const thread = await this.getOrCreateMainThread(tx, context.id);
        const latestCommit = await tx.coachCommit.findFirst({
          where: { contextId: context.id },
          orderBy: [{ eventToSeq: 'desc' }, { createdAt: 'desc' }],
        });
        let branch = await tx.coachBranch.create({
          data: {
            threadId: thread.id,
            contextId: context.id,
            status: CoachFlowStatus.OPEN,
            baseEventSeq: context.headEventSeq,
            baseCommitId: latestCommit?.id || null,
            openedBy: args.userId,
            openReason:
              toSafeString(args.openReason) || 'conversation_adjustment',
          },
        });
        if (args.sourceNode != null) {
          const msgSeq = await this.nextThreadMessageSeq(tx, thread.id);
          await tx.coachBranchMessage.create({
            data: {
              threadId: thread.id,
              branchId: branch.id,
              msgSeq,
              role: 'system',
              content: {
                kind: 'branch_open',
                sourceNode: asJson(args.sourceNode),
              } as Prisma.InputJsonValue,
            },
          });
          branch = await tx.coachBranch.update({
            where: { id: branch.id },
            data: { headMsgSeq: msgSeq },
          });
        }
        branchId = branch.id;
      }

      const userMessageId = toSafeString(args.userMessageId);
      if (userMessageId) {
        const attempt = await tx.coachRunAttempt.findFirst({
          where: {
            userId: args.userId,
            inputMessageId: userMessageId,
            status: 'running',
            run: { userId: args.userId, sessionId: sid, status: 'running' },
          },
          select: { runId: true, run: { select: { branchId: true } } },
        });
        if (attempt && !attempt.run.branchId) {
          await tx.coachRun.update({
            where: { id: attempt.runId },
            data: { branchId },
          });
        }
      }

      return branchId;
    });
  }

  async decisionConversationBranch(
    userId: string,
    sid: string,
    decisionId: string,
  ) {
    const decision = await this.requireDecisionOwner(userId, decisionId);
    if (['PLAN_START', 'PLAN_SCHEDULE'].includes(decision.decisionType)) {
      const previewId = toSafeString(asRecord(decision.payload)?.previewId);
      const preview = await this.prisma.planProposalPreview.findUnique({
        where: { id: previewId },
      });
      const binding = asRecord(asRecord(preview?.proposal)?.binding);
      return preview?.userId === userId &&
        binding?.sid === sid &&
        binding?.branchId === decision.branchId
        ? decision.branchId
        : null;
    }

    // For non-START/non-SCHEDULE decisions drafted in a general chat, verify the
    // decision card actually belongs to an assistant turn in this session.
    const assistantMessages = await this.prisma.aiCoachMessage.findMany({
      where: { userId, sessionId: sid, role: 'ASSISTANT' },
      orderBy: { sequence: 'desc' },
      take: 30,
      select: { message: true },
    });
    const matched = assistantMessages.some((row) => {
      const content = asRecord(
        getStoredCoachLegacyMessage(row.message),
      )?.content;
      if (!Array.isArray(content)) return false;
      return content.some((block) => {
        const entry = asRecord(block);
        const input = asRecord(entry?.input);
        return (
          entry?.type === 'tool_use' &&
          (entry.name === 'CoachDecisionDraft' ||
            entry.name === 'PlanWorkoutAdjustmentDraft' ||
            entry.name === 'present_plan_workout_adjustment_draft') &&
          input?.decisionId === decision.id
        );
      });
    });
    return matched ? decision.branchId : null;
  }

  listCalendarAdjustments(userId: string, planId: string) {
    return this.planProposalPreviews.listCalendarAdjustments(userId, planId);
  }

  async createPlanProposalPreview(args: {
    userId: string;
    request: PlanProposalPreviewRequest;
    binding?: { sid: string; branchId: string; userMessageId?: string };
  }): Promise<PlanProposalPreviewResult> {
    if (args.request.mode === 'SCHEDULE' && !args.binding?.branchId) {
      if (!args.binding?.sid || !args.binding.userMessageId)
        this.fail('SCHEDULE_RUN_REQUIRED');
      const branchId = await this.currentConversationBranch({
        userId: args.userId,
        sid: args.binding.sid,
        userMessageId: args.binding.userMessageId,
        planId: args.request.planId,
      });
      if (!branchId) this.fail('SCHEDULE_BRANCH_REQUIRED');
      args = { ...args, binding: { ...args.binding, branchId } };
    }
    return this.planProposalPreviews.createPreview(
      args.userId,
      args.request,
      args.binding,
    );
  }

  async approveDecision(args: {
    userId: string;
    decisionId: string;
    selectedOptionKey?: string;
    comment?: string;
    branchId?: string;
    proposedBefore?: Date;
    confirmation?: { sid: string; assistantMessageId: string };
  }) {
    const decision = await this.requireDecisionOwner(
      args.userId,
      args.decisionId,
    );
    if (args.branchId && decision.branchId !== args.branchId)
      this.fail('Decision does not belong to the current branch');
    if (args.proposedBefore && decision.createdAt >= args.proposedBefore)
      this.fail(
        'A newly created proposal must be reviewed before confirmation in a later turn',
      );
    if (args.selectedOptionKey === 'keep')
      this.fail(
        'Keeping the plan requires rejecting, not applying, the decision',
      );
    if (
      (decision.decisionType === 'PLAN_START' ||
        decision.decisionType === 'PLAN_SCHEDULE') &&
      !args.confirmation
    )
      this.fail('START_CONFIRMATION_REQUIRED');
    if (decision.state !== CoachDecisionState.APPLIED) {
      await this.assertNextCycleEligible(args.userId, decision);
    }
    if (
      decision.state !== CoachDecisionState.PROPOSED &&
      decision.state !== CoachDecisionState.DRAFT &&
      decision.state !== CoachDecisionState.APPROVED
    ) {
      if (
        decision.state === CoachDecisionState.APPLIED ||
        decision.state === CoachDecisionState.SUPERSEDED
      ) {
        return { decision };
      }
      this.fail('DECISION_STATE_INVALID');
    }

    return this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, args.userId);
      if (PREVIEW_BACKED_PLAN_DECISION_TYPES.includes(decision.decisionType)) {
        const preview = await tx.planProposalPreview.findUnique({
          where: { decisionId: decision.id },
          select: {
            id: true,
            userId: true,
            sourcePlanId: true,
            appliedAt: true,
            discardedAt: true,
            expiresAt: true,
          },
        });
        if (
          !preview ||
          preview.id !== asRecord(decision.payload)?.previewId ||
          preview.userId !== args.userId ||
          preview.sourcePlanId !== decision.context.planId ||
          preview.discardedAt
        ) {
          this.fail(
            publicRuntimeText(
              I18nContext.current()?.lang,
              'coachPreviewMissing',
            ),
          );
        }
        if (preview.appliedAt) {
          const current = await tx.coachDecision.findUniqueOrThrow({
            where: { id: decision.id },
          });
          if (current.state === CoachDecisionState.APPLIED)
            return { decision: current };
          this.fail('DECISION_STATE_CHANGED');
        }
        if (preview.expiresAt.getTime() <= Date.now()) {
          throw new BusinessException({
            code: BUSINESS_ERROR_CODE.PLAN_PROPOSAL_EXPIRED,
            message: publicRuntimeText(
              I18nContext.current()?.lang,
              'coachPreviewExpired',
            ),
          });
        }
      }
      const startConfirmation =
        decision.decisionType === 'PLAN_START' ||
        decision.decisionType === 'PLAN_SCHEDULE'
          ? await this.verifyStartConfirmation(args, decision, tx)
          : null;
      if (toSafeString(args.selectedOptionKey)) {
        await tx.coachDecisionOption.updateMany({
          where: { decisionId: decision.id },
          data: { isSelected: false },
        });
        await tx.coachDecisionOption.updateMany({
          where: {
            decisionId: decision.id,
            optionKey: toSafeString(args.selectedOptionKey),
          },
          data: { isSelected: true },
        });
      }

      const approvalData = {
        state: CoachDecisionState.APPROVED,
        approvedBy: args.userId,
        approvedAt: new Date(),
        ...(startConfirmation
          ? {
              payload: asJson({
                ...asRecord(decision.payload),
                startConfirmation,
              }),
            }
          : {}),
        rationale:
          toSafeString(args.comment) && !decision.rationale
            ? toSafeString(args.comment)
            : decision.rationale,
      };

      // Guard every decision type with a conditional CAS transition so late
      // approvals cannot regress APPLIED / REJECTED / SUPERSEDED back to APPROVED.
      const claim = await tx.coachDecision.updateMany({
        where: {
          id: decision.id,
          state: { in: ['DRAFT', 'PROPOSED', 'APPROVED'] },
        },
        data: approvalData,
      });
      const updated = await tx.coachDecision.findUnique({
        where: { id: decision.id },
      });
      if (
        !updated ||
        (claim.count !== 1 && updated.state !== CoachDecisionState.APPLIED)
      ) {
        this.fail('DECISION_STATE_CHANGED');
      }

      return { decision: updated };
    });
  }

  private async verifyStartConfirmation(
    args: {
      userId: string;
      branchId?: string;
      proposedBefore?: Date;
      confirmation?: { sid: string; assistantMessageId: string };
      userMessageId?: string;
      sessionRevision?: number;
    },
    decision: {
      id: string;
      branchId: string;
      payload: unknown;
      context: { planId: string };
      decisionType?: string;
    },
    tx: PrismaTx,
  ) {
    const confirmation = args.confirmation;
    if (
      !confirmation?.sid ||
      !confirmation.assistantMessageId ||
      !args.proposedBefore ||
      args.branchId !== decision.branchId
    )
      this.fail('START_CONFIRMATION_REQUIRED');
    const session = await tx.aiCoachSession.findUnique({
      where: { userId_id: { userId: args.userId, id: confirmation.sid } },
    });
    const schedule = decision.decisionType === 'PLAN_SCHEDULE';
    const previewId = toSafeString(asRecord(decision.payload)?.previewId);
    const preview = schedule
      ? await tx.planProposalPreview.findUnique({ where: { id: previewId } })
      : null;
    const previewBinding = asRecord(asRecord(preview?.proposal)?.binding);
    if (
      !session ||
      (schedule
        ? preview?.mode !== 'SCHEDULE' ||
          preview.userId !== args.userId ||
          previewBinding?.sid !== confirmation.sid ||
          previewBinding?.branchId !== decision.branchId
        : session.planStartPlanId !== decision.context.planId ||
          session.planStartBranchId !== decision.branchId) ||
      (args.sessionRevision !== undefined &&
        args.sessionRevision !== session.planStartRevision)
    )
      this.fail('START_SESSION_MISMATCH');
    const assistant = await tx.aiCoachMessage.findFirst({
      where: {
        id: confirmation.assistantMessageId,
        userId: args.userId,
        sessionId: confirmation.sid,
        role: 'ASSISTANT',
        createdAt: { lt: args.proposedBefore },
      },
    });
    const payload = asRecord(decision.payload);
    const content = asRecord(
      getStoredCoachLegacyMessage(assistant?.message),
    )?.content;
    const hasCard =
      Array.isArray(content) &&
      content.some((block) => {
        const row = asRecord(block),
          card = asRecord(row?.input);
        const target = asRecord(card?.payload);
        return (
          row?.type === 'tool_use' &&
          row.name === 'CoachDecisionDraft' &&
          card?.decisionId === decision.id &&
          card.branchId === decision.branchId &&
          target?.planId === decision.context.planId &&
          target.previewId === payload?.previewId
        );
      });
    if (!assistant || !hasCard) this.fail('START_CARD_MISMATCH');
    // Only the latest persisted athlete turn may authorize this card.
    const user = await tx.aiCoachMessage.findFirst({
      where: {
        userId: args.userId,
        sessionId: confirmation.sid,
        role: 'USER',
        createdAt: { lte: args.proposedBefore },
      },
      orderBy: { sequence: 'desc' },
    });
    const reply = currentDecisionConfirmation(
      getStoredCoachLegacyMessage(user?.message),
    );
    if (
      !user ||
      user.createdAt <= assistant.createdAt ||
      reply?.decisionId !== decision.id ||
      reply.assistantMessageId !== assistant.id
    )
      this.fail('START_CONFIRMATION_REQUIRED');
    return {
      sid: confirmation.sid,
      assistantMessageId: assistant.id,
      userMessageId: user.id,
      sessionRevision: session.planStartRevision,
    };
  }

  async rejectDecision(args: {
    userId: string;
    decisionId: string;
    reason?: string;
  }) {
    const decision = await this.requireDecisionOwner(
      args.userId,
      args.decisionId,
    );
    const reason = toSafeString(args.reason);
    const data = {
      state: CoachDecisionState.REJECTED,
      rationale:
        reason.length > 0
          ? [decision.rationale, `[rejected] ${reason}`]
              .filter(Boolean)
              .join('\n')
          : decision.rationale,
    };
    return this.prisma.$transaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, args.userId);
      // Compete atomically with apply/supersede without rewriting a committed decision.
      await tx.coachDecision.updateMany({
        where: {
          id: decision.id,
          state: { in: ['DRAFT', 'PROPOSED', 'APPROVED'] },
        },
        data,
      });
      const current = await tx.coachDecision.findUniqueOrThrow({
        where: { id: decision.id },
      });
      if (current.state !== CoachDecisionState.REJECTED) {
        this.fail('DECISION_STATE_CHANGED');
      }
      return { decision: current };
    });
  }

  private async recordApplyAttempt(
    args: {
      decisionId: string;
      result: CoachApplyResult;
      baseEventSeq?: number | null;
      headEventSeq?: number | null;
      error?: unknown;
    },
    tx?: PrismaTx,
  ) {
    const db = tx ?? this.prisma;
    const maxAttempts = tx ? 1 : 3;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const last = await db.coachApplyAttempt.findFirst({
        where: { decisionId: args.decisionId },
        orderBy: { attemptNo: 'desc' },
        select: { attemptNo: true },
      });
      try {
        return await db.coachApplyAttempt.create({
          data: {
            decisionId: args.decisionId,
            attemptNo: (last?.attemptNo ?? 0) + 1,
            baseEventSeq:
              typeof args.baseEventSeq === 'number' ? args.baseEventSeq : null,
            headEventSeq:
              typeof args.headEventSeq === 'number' ? args.headEventSeq : null,
            result: args.result,
            error: args.error == null ? undefined : asJson(args.error),
          },
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const uniqueConflict =
          message.includes(
            't_coach_apply_attempt_decision_id_attempt_no_key',
          ) ||
          message.includes('Unique constraint failed') ||
          (error as { code?: unknown })?.code === 'P2002';
        if (!uniqueConflict || attempt + 1 >= maxAttempts) throw error;
      }
    }
    return null;
  }

  private workoutChanges(
    decisionType: string,
    payload: Record<string, unknown>,
  ) {
    const raw =
      decisionType === 'PLAN_WORKOUT_BATCH_UPDATE' ||
      decisionType === 'PLAN_WORKOUT_SCHEDULE'
        ? payload.changes
        : [
            {
              workoutId: payload.workoutId,
              dto: payload.dto ?? payload.change,
            },
          ];
    if (!Array.isArray(raw) || !raw.length || raw.length > 200)
      this.fail('Expected 1–200 workout changes');
    const changes = raw.map((item: unknown) => {
      const rec = asRecord(item);
      const workoutId = toSafeString(rec?.workoutId);
      const dto = asUpdatePlanWorkoutDto(rec?.dto);
      if (!workoutId || !dto) this.fail('Invalid workout change');
      return { workoutId, dto };
    });
    if (new Set(changes.map((c) => c.workoutId)).size !== changes.length)
      this.fail('Duplicate workout changes');
    return changes;
  }

  private workoutAdditions(
    decisionType: string,
    payload: Record<string, unknown>,
  ) {
    const raw =
      decisionType === 'PLAN_WORKOUT_SCHEDULE'
        ? payload.additions
        : [{ dto: payload.dto ?? payload.change }];
    if (!Array.isArray(raw) || !raw.length || raw.length > 20)
      this.fail('Expected 1–20 workout additions');
    return raw.map((item: unknown) => {
      const rec = asRecord(item);
      const dto = asUpdatePlanWorkoutInput(rec?.dto ?? item);
      if (!dto) this.fail('Invalid workout addition');
      return dto;
    });
  }

  private async executeDecisionMutation(args: {
    userId: string;
    decisionId: string;
    branchId: string;
    decisionType: string;
    payload: Record<string, unknown>;
    tx: PrismaTx;
  }): Promise<{
    afterCommit?: () => Promise<void>;
    notifyPlanId?: string | null;
  }> {
    const meta = {
      source: 'ai' as const,
      action: `decision_apply_${args.decisionType.toLowerCase()}`,
      reason: 'decision_apply',
      toolCallId: null,
      decisionId: args.decisionId,
      branchId: args.branchId,
      commitId: null,
    };

    switch (args.decisionType) {
      case 'PLAN_LIFECYCLE': {
        const planId = toSafeString(args.payload.planId);
        const action = toSafeString(args.payload.action).toLowerCase();
        if (!planId || !action) this.fail('Invalid PLAN_LIFECYCLE payload');
        if (action === 'activate') {
          await this.planService.activatePlan(
            args.userId,
            planId,
            toSafeString(args.payload.startDate) || undefined,
            meta,
            { tx: args.tx },
          );
          return { notifyPlanId: planId };
        }
        if (action === 'pause') {
          await this.planService.pausePlan(
            args.userId,
            planId,
            toSafeString(args.payload.reason) || undefined,
            meta,
            { tx: args.tx },
          );
          return { notifyPlanId: planId };
        }
        if (action === 'complete') {
          const completed = await this.planService.completePlan(
            args.userId,
            planId,
            toSafeString(args.payload.completedAt) || undefined,
            toSafeString(args.payload.reason) || undefined,
            meta,
            { tx: args.tx },
          );
          return { afterCommit: completed.afterCommit, notifyPlanId: planId };
        }
        if (action === 'cancel') {
          const cancelled = await this.planService.cancelPlan(
            args.userId,
            planId,
            toSafeString(args.payload.reason) || undefined,
            meta,
            { tx: args.tx },
          );
          return { afterCommit: cancelled.afterCommit, notifyPlanId: planId };
        }
        if (action === 'open_next') {
          await this.assertNextCycleEligible(args.userId, {
            decisionType: 'PLAN_LIFECYCLE',
            payload: args.payload,
            context: { planId },
          });
          await this.coachContext.appendEvent({
            tx: args.tx,
            userId: args.userId,
            planId,
            type: 'ADAPTATION_APPLIED',
            source: 'ai',
            decisionId: args.decisionId,
            branchId: args.branchId,
            payload: {
              action: 'open_next',
              summaryId: toSafeString(args.payload.summaryId) || null,
            },
          });
          return {};
        }
        this.fail('Unsupported lifecycle action');
      }
      case 'PLAN_WORKOUT_STATUS': {
        const planId = toSafeString(args.payload.planId);
        const workoutId = toSafeString(args.payload.workoutId);
        const statusRaw = toSafeString(args.payload.status);
        if (!planId || !workoutId || !isPlanWorkoutStatus(statusRaw)) {
          this.fail('Invalid PLAN_WORKOUT_STATUS payload');
        }
        await this.planService.updateWorkoutStatus(
          args.userId,
          planId,
          workoutId,
          statusRaw,
          meta,
          { tx: args.tx },
        );
        return { notifyPlanId: planId };
      }
      case 'PLAN_WORKOUT_POSTPONE':
      case 'PLAN_WORKOUT_RESCHEDULE': {
        const planId = toSafeString(args.payload.planId);
        const workoutId = toSafeString(args.payload.workoutId);
        const weekIndex = Number(args.payload.weekIndex);
        const dayIndex = Number(args.payload.dayIndex);
        if (
          !planId ||
          !workoutId ||
          !Number.isFinite(weekIndex) ||
          !Number.isFinite(dayIndex)
        ) {
          this.fail(`Invalid ${args.decisionType} payload`);
        }
        const detail = await this.planService.getWorkoutDetail(
          args.userId,
          planId,
          workoutId,
          args.tx,
        );
        const workout = detail.workout;
        const sportType = asPlanSportType(workout.sportType);
        if (!sportType) this.fail(`Invalid ${args.decisionType} payload`);
        const expectedRevision =
          typeof args.payload.expectedRevision === 'number' &&
          Number.isInteger(args.payload.expectedRevision)
            ? args.payload.expectedRevision
            : typeof workout.revision === 'number'
              ? workout.revision
              : undefined;
        const updated = await this.planService.updateWorkout(
          args.userId,
          planId,
          workoutId,
          {
            weekIndex,
            dayIndex,
            sessionIndex: workout.sessionIndex ?? 1,
            sportType,
            text: workout.text,
            notes: workout.notes ?? undefined,
            name: workout.name ?? undefined,
            expectedRevision,
            reason:
              args.decisionType === 'PLAN_WORKOUT_POSTPONE'
                ? 'postpone'
                : 'reschedule_missed',
          },
          meta,
          { tx: args.tx },
        );
        return { afterCommit: updated.afterCommit, notifyPlanId: planId };
      }
      case 'ACTIVITY_PLAN_LINK': {
        const hashId = toSafeString(args.payload.hashId);
        const workoutId = toSafeString(args.payload.workoutId);
        if (!hashId || !workoutId) {
          this.fail('Invalid ACTIVITY_PLAN_LINK payload');
        }
        const linked = await this.planService.replaceActivityPlanLinkByHash(
          args.userId,
          hashId,
          { workoutId },
          meta,
          undefined,
          { tx: args.tx },
        );
        return { notifyPlanId: linked.linkedPlanWorkout.planId ?? null };
      }
      default:
        this.fail(`Unsupported decisionType: ${args.decisionType}`);
    }
  }

  async applyDecision(args: {
    userId: string;
    decisionId: string;
    expectedBaseEventSeq?: number;
    conflictAcknowledgement?: string;
  }) {
    return this.applyDecisionAttempt(args);
  }

  private async applyDecisionAttempt(
    args: {
      userId: string;
      decisionId: string;
      expectedBaseEventSeq?: number;
      conflictAcknowledgement?: string;
    },
    retryAttempt = 0,
  ) {
    const decision = await this.requireDecisionOwner(
      args.userId,
      args.decisionId,
    );
    if (decision.state === CoachDecisionState.APPLIED) {
      const commit = await this.prisma.coachCommit.findFirst({
        where: { decisionId: decision.id },
        orderBy: { createdAt: 'desc' },
      });
      return {
        result: 'APPLIED',
        decisionId: decision.id,
        commit,
        receipt: asRecord(decision.payload)?.appliedReceipt ?? null,
        branch: {
          id: decision.branchId,
          status: 'CLOSED',
        },
      };
    }

    if (decision.state === CoachDecisionState.SUPERSEDED) {
      await this.recordApplyAttempt({
        decisionId: decision.id,
        result: CoachApplyResult.FAILED,
        baseEventSeq: decision.baseEventSeq ?? decision.branch.baseEventSeq,
        headEventSeq: decision.context.headEventSeq,
        error: {
          reason: 'SUPERSEDED',
        },
      });
      return {
        result: 'SKIPPED',
        reason: 'SUPERSEDED',
        decisionId: decision.id,
        branch: {
          id: decision.branchId,
          status: decision.branch.status,
        },
      };
    }

    if (decision.state !== CoachDecisionState.APPROVED) {
      this.fail('DECISION_STATE_INVALID');
    }
    await this.assertNextCycleEligible(args.userId, decision);
    if (
      !canApplyCoachDecisionOnContext({
        contextStatus: decision.context.status,
        decisionType: decision.decisionType,
        payload: decision.payload,
      })
    ) {
      this.fail('CONTEXT_FINALIZED');
    }

    const headEventSeq = decision.context.headEventSeq;
    const expectedBaseEventSeq =
      decision.baseEventSeq ?? decision.branch.baseEventSeq ?? headEventSeq;
    if (
      args.expectedBaseEventSeq !== undefined &&
      args.expectedBaseEventSeq !== expectedBaseEventSeq
    )
      this.fail('BASE_EVENT_SEQ_MISMATCH');

    if (expectedBaseEventSeq !== headEventSeq) {
      const intervening = await this.prisma.coachEvent.findMany({
        where: {
          contextId: decision.contextId,
          seq: { gt: expectedBaseEventSeq, lte: headEventSeq },
        },
        select: { decisionId: true },
      });
      if (
        !isOwnDecisionHeadAdvance({
          expectedBaseEventSeq,
          headEventSeq,
          intervening,
          decisionId: decision.id,
        })
      ) {
        await this.recordApplyAttempt({
          decisionId: decision.id,
          result: CoachApplyResult.REBASE_REQUIRED,
          baseEventSeq: expectedBaseEventSeq,
          headEventSeq,
        });
        await this.prisma.coachBranch.update({
          where: { id: decision.branchId },
          data: { status: CoachFlowStatus.REBASE_REQUIRED },
        });
        return {
          result: 'REBASE_REQUIRED',
          decisionId: decision.id,
          branch: {
            id: decision.branchId,
            status: 'REBASE_REQUIRED',
          },
          conflict: {
            expectedBaseEventSeq,
            currentHeadEventSeq: headEventSeq,
          },
        };
      }
    }

    const payload = (decision.payload ?? {}) as Record<string, unknown>;
    if (
      (decision.decisionType === 'PLAN_START' ||
        decision.decisionType === 'PLAN_SCHEDULE') &&
      !asRecord(payload.startConfirmation)
    )
      this.fail('START_CONFIRMATION_REQUIRED');
    const beforeHead = headEventSeq;
    const isWorkoutChange =
      decision.decisionType === 'PLAN_WORKOUT_UPDATE' ||
      decision.decisionType === 'PLAN_WORKOUT_BATCH_UPDATE' ||
      decision.decisionType === 'PLAN_WORKOUT_ADD' ||
      decision.decisionType === 'PLAN_WORKOUT_SCHEDULE';
    const isPlanProposal =
      decision.decisionType === 'PLAN_ADAPTATION' ||
      decision.decisionType === 'PLAN_START' ||
      decision.decisionType === 'PLAN_SCHEDULE' ||
      decision.decisionType === 'PLAN_SUPERSESSION';

    try {
      const result = await this.prisma.$transaction(
        async (tx) => {
          let receipt: Record<string, unknown> | null = null;
          let afterCommit: (() => Promise<void>) | undefined;
          let notifyPlanId: string | null =
            isWorkoutChange || isPlanProposal ? decision.context.planId : null;

          // Serialize every decision apply per user and claim APPROVED -> APPLIED
          // atomically before performing any domain write so concurrent applies,
          // rejects, or supersedes cannot double-apply or split state.
          await acquireHashtextAdvisoryXactLock(tx, args.userId);
          if (
            requiresCourseDateCheck(decision.decisionType) &&
            this.calendarDrafts
          ) {
            const legacySchedule = decision.decisionType === 'PLAN_SCHEDULE';
            const context = await this.calendarDrafts.proposalContext(
              args.userId,
              decision.context.planId,
              legacySchedule
                ? String(payload.previewId ?? decision.id)
                : decision.id,
              legacySchedule ? { presentation: payload.presentation } : payload,
              tx,
              isPlanProposal,
            );
            if (
              context.conflicts.length &&
              args.conflictAcknowledgement !== context.confirmationToken
            )
              throw new ConflictException({
                code: 'CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED',
                message:
                  'Explain the dated calendar conflicts and obtain separate approval before applying.',
                calendarContext: context,
              });
          }
          const claimed = await tx.coachDecision.updateMany({
            where: { id: decision.id, state: CoachDecisionState.APPROVED },
            data: { state: CoachDecisionState.APPLIED },
          });
          if (claimed.count !== 1) this.fail('DECISION_STATE_CHANGED');
          const current = await this.planQuery.findContextById(
            decision.contextId,
            { headEventSeq: true },
            tx,
          );
          if (current?.headEventSeq !== beforeHead)
            this.fail('REBASE_REQUIRED');
          if (
            (isWorkoutChange || isPlanProposal || payload.planId != null) &&
            payload.planId !== decision.context.planId
          )
            this.fail('Decision must target the branch plan');

          if (
            decision.decisionType === 'PLAN_START' ||
            decision.decisionType === 'PLAN_SCHEDULE'
          ) {
            const authorization = asRecord(payload.startConfirmation);
            if (
              !authorization ||
              typeof authorization.sid !== 'string' ||
              typeof authorization.assistantMessageId !== 'string' ||
              typeof authorization.userMessageId !== 'string' ||
              typeof authorization.sessionRevision !== 'number'
            )
              this.fail('START_CONFIRMATION_REQUIRED');
            await this.verifyStartConfirmation(
              {
                userId: args.userId,
                branchId: decision.branchId,
                proposedBefore: new Date(),
                confirmation: {
                  sid: authorization.sid,
                  assistantMessageId: authorization.assistantMessageId,
                },
                userMessageId: authorization.userMessageId,
                sessionRevision: authorization.sessionRevision,
              },
              decision,
              tx,
            );
          }
          if (isPlanProposal) {
            const previewId = toSafeString(payload.previewId);
            if (!previewId) this.fail('Plan proposal previewId is required');
            receipt = await this.planProposals.apply({
              userId: args.userId,
              decisionId: decision.id,
              branchId: decision.branchId,
              contextPlanId: decision.context.planId,
              previewId,
              tx,
            });
            if (typeof receipt?.createdPlanId === 'string') {
              notifyPlanId = receipt.createdPlanId;
            }
          } else if (isWorkoutChange) {
            const changes =
              decision.decisionType === 'PLAN_WORKOUT_ADD'
                ? []
                : this.workoutChanges(decision.decisionType, payload);
            const additions =
              decision.decisionType === 'PLAN_WORKOUT_ADD' ||
              decision.decisionType === 'PLAN_WORKOUT_SCHEDULE'
                ? this.workoutAdditions(decision.decisionType, payload)
                : [];
            const changed = changes.length
              ? await this.planService.updateWorkouts(
                  args.userId,
                  decision.context.planId,
                  changes,
                  {
                    source: 'ai',
                    action: 'decision_apply_workout_changes',
                    decisionId: decision.id,
                    branchId: decision.branchId,
                  },
                  { tx },
                )
              : null;
            const workoutReceipt = {
              planId: decision.context.planId,
              changedWorkoutCount: 0,
              changes: changed
                ? changes.map((c, index) => ({
                    workoutId: c.workoutId,
                    after: workoutChangeSnapshot(changed.after[index]),
                    fields: workoutChangeDiff(
                      changed.before[index],
                      changed.after[index],
                    ),
                  }))
                : [],
            };
            for (const dto of additions) {
              const added = await this.planService.addWorkout(
                args.userId,
                decision.context.planId,
                dto,
                {
                  source: 'ai',
                  action: 'decision_apply_workout_addition',
                  decisionId: decision.id,
                  branchId: decision.branchId,
                },
                { tx },
              );
              workoutReceipt.changes.push({
                workoutId: added.workout.id,
                after: workoutChangeSnapshot(added.workout),
                fields: workoutChangeDiff({}, added.workout),
              });
            }
            workoutReceipt.changedWorkoutCount = workoutReceipt.changes.filter(
              (change) => change.fields.length > 0,
            ).length;
            receipt = workoutReceipt;
          } else {
            const executed = await this.executeDecisionMutation({
              userId: args.userId,
              decisionId: decision.id,
              branchId: decision.branchId,
              decisionType: decision.decisionType,
              payload,
              tx,
            });
            afterCommit = executed.afterCommit;
            notifyPlanId = executed.notifyPlanId ?? null;
          }
          const refreshedContext = await this.planQuery.findContextById(
            decision.contextId,
            { headEventSeq: true },
            tx,
          );
          const afterHead = Number(
            refreshedContext?.headEventSeq ?? beforeHead,
          );
          const eventFromSeq = afterHead > beforeHead ? beforeHead + 1 : null;
          const eventToSeq = afterHead > beforeHead ? afterHead : null;
          const parentCommit = await tx.coachCommit.findFirst({
            where: { contextId: decision.contextId },
            orderBy: [{ eventToSeq: 'desc' }, { createdAt: 'desc' }],
          });

          const commit = await tx.coachCommit.create({
            data: {
              contextId: decision.contextId,
              parentCommitId: parentCommit?.id ?? null,
              decisionId: decision.id,
              eventFromSeq,
              eventToSeq,
              commitMessage:
                toSafeString(payload.commitMessage) ||
                `apply ${decision.decisionType}`,
            },
          });

          if (eventFromSeq != null && eventToSeq != null) {
            await tx.coachEvent.updateMany({
              where: {
                contextId: decision.contextId,
                seq: { gte: eventFromSeq, lte: eventToSeq },
              },
              data: {
                decisionId: decision.id,
                branchId: decision.branchId,
                commitId: commit.id,
              },
            });
          }

          const updatedDecision = await tx.coachDecision.update({
            where: { id: decision.id },
            data: {
              state: CoachDecisionState.APPLIED,
              appliedAt: new Date(),
              ...(receipt
                ? { payload: asJson({ ...payload, appliedReceipt: receipt }) }
                : {}),
            },
          });

          await tx.coachBranch.update({
            where: { id: decision.branchId },
            data: {
              status: CoachFlowStatus.CLOSED,
              closedAt: new Date(),
            },
          });

          await this.recordApplyAttempt(
            {
              decisionId: decision.id,
              result: CoachApplyResult.APPLIED,
              baseEventSeq: expectedBaseEventSeq,
              headEventSeq: afterHead,
            },
            tx,
          );
          return {
            commit,
            decision: updatedDecision,
            headEventSeq: afterHead,
            receipt,
            afterCommit,
            notifyPlanId,
          };
        },
        { isolationLevel: 'Serializable', timeout: 60_000 },
      );

      if (result.afterCommit) {
        await result.afterCommit();
      } else if (result.notifyPlanId) {
        await this.planService.notifyWorkoutChanges(
          args.userId,
          result.notifyPlanId,
        );
      }

      return {
        result: 'APPLIED',
        decisionId: decision.id,
        commit: result.commit,
        receipt: result.receipt,
        branch: {
          id: decision.branchId,
          status: 'CLOSED',
        },
      };
    } catch (error) {
      const committed = await this.requireDecisionOwner(
        args.userId,
        args.decisionId,
      );
      if (
        committed.state === CoachDecisionState.APPLIED ||
        committed.state === CoachDecisionState.SUPERSEDED
      )
        return this.applyDecision(args);
      if (
        isPrismaSerializableConflict(error) &&
        retryAttempt + 1 < MAX_SERIALIZABLE_ATTEMPTS
      ) {
        await new Promise((resolve) =>
          setTimeout(resolve, serializableRetryDelayMs(retryAttempt + 1)),
        );
        return this.applyDecisionAttempt(args, retryAttempt + 1);
      }
      await this.recordApplyAttempt({
        decisionId: decision.id,
        result: CoachApplyResult.FAILED,
        baseEventSeq: expectedBaseEventSeq,
        headEventSeq: beforeHead,
        error: {
          message: error instanceof Error ? error.message : String(error),
        },
      });
      throw error;
    }
  }

  async rebaseDecision(args: {
    userId: string;
    decisionId: string;
    strategy?: 'AUTO_REPLAN' | string;
  }) {
    const decision = await this.requireDecisionOwner(
      args.userId,
      args.decisionId,
    );
    const context = decision.context;
    if (context.status !== 'ACTIVE') {
      this.fail('CONTEXT_FINALIZED');
    }

    return this.prisma.$transaction(async (tx) => {
      const latestCommit = await tx.coachCommit.findFirst({
        where: { contextId: context.id },
        orderBy: [{ eventToSeq: 'desc' }, { createdAt: 'desc' }],
      });
      const sourceMessages = await tx.coachBranchMessage.findMany({
        where: {
          branchId: decision.branchId,
          role: { not: 'system' },
        },
        orderBy: { msgSeq: 'desc' },
        take: parsePositiveIntEnv(
          process.env.AI_COACH_REBASE_COPY_MESSAGES,
          80,
          { min: 1, max: 200, outOfRange: 'clamp' },
        ),
      });
      sourceMessages.reverse();

      const branch = await tx.coachBranch.create({
        data: {
          contextId: decision.contextId,
          threadId: decision.branch.threadId,
          status: CoachFlowStatus.OPEN,
          baseEventSeq: context.headEventSeq,
          baseCommitId: latestCommit?.id ?? decision.branch.baseCommitId,
          openedBy: args.userId,
          openReason: 'decision_rebase',
        },
      });

      let branchHeadMsgSeq = 0;
      const appendBranchMessage = async (data: {
        role: string;
        content: unknown;
        toolCalls?: unknown;
        toolResults?: unknown;
        parentMsgId?: string | null;
        tokenIn?: number | null;
        tokenOut?: number | null;
      }) => {
        const msgSeq = await this.nextThreadMessageSeq(
          tx,
          decision.branch.threadId,
        );
        branchHeadMsgSeq = msgSeq;
        await tx.coachBranchMessage.create({
          data: {
            threadId: decision.branch.threadId,
            branchId: branch.id,
            msgSeq,
            role: data.role,
            content: asJson(data.content),
            toolCalls:
              data.toolCalls == null ? undefined : asJson(data.toolCalls),
            toolResults:
              data.toolResults == null ? undefined : asJson(data.toolResults),
            parentMsgId: toSafeString(data.parentMsgId) || null,
            tokenIn:
              typeof data.tokenIn === 'number'
                ? Math.trunc(data.tokenIn)
                : null,
            tokenOut:
              typeof data.tokenOut === 'number'
                ? Math.trunc(data.tokenOut)
                : null,
          },
        });
      };

      await appendBranchMessage({
        role: 'system',
        content: {
          kind: 'decision_rebase',
          strategy: toSafeString(args.strategy) || 'AUTO_REPLAN',
          sourceBranchId: decision.branchId,
          sourceDecisionId: decision.id,
          rebaseFromEventSeq:
            decision.baseEventSeq ?? decision.branch.baseEventSeq,
          rebaseToEventSeq: context.headEventSeq,
          decision: {
            id: decision.id,
            state: decision.state,
            riskTier: decision.riskTier,
            decisionType: decision.decisionType,
            payload: decision.payload,
            rationale: decision.rationale,
            confidence: decision.confidence,
          },
        },
      });

      for (const message of sourceMessages) {
        await appendBranchMessage({
          role: message.role,
          content: message.content,
          toolCalls: message.toolCalls,
          toolResults: message.toolResults,
          parentMsgId: message.parentMsgId,
          tokenIn: message.tokenIn,
          tokenOut: message.tokenOut,
        });
      }

      await tx.coachBranch.update({
        where: { id: branch.id },
        data: { headMsgSeq: branchHeadMsgSeq },
      });

      return {
        branch: {
          ...branch,
          headMsgSeq: branchHeadMsgSeq,
        },
        source: {
          branchId: decision.branchId,
          decisionId: decision.id,
          fromEventSeq: decision.baseEventSeq ?? decision.branch.baseEventSeq,
          toEventSeq: context.headEventSeq,
        },
      };
    });
  }

  async listContextBranches(args: {
    userId: string;
    contextId: string;
    status?: string;
  }) {
    await this.requireContextOwner(args.userId, args.contextId);
    const status = toSafeString(args.status);
    const branches = await this.prisma.coachBranch.findMany({
      where: {
        contextId: args.contextId,
        ...(status ? { status: status as CoachFlowStatus } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return { branches };
  }

  async getBranchTimeline(args: {
    userId: string;
    branchId: string;
    limit?: number;
  }) {
    const branch = await this.requireBranchOwner(args.userId, args.branchId);
    const take =
      typeof args.limit === 'number' && args.limit > 0
        ? Math.min(Math.trunc(args.limit), 200)
        : 100;

    const [messages, compactions, decisions, attempts] = await Promise.all([
      this.prisma.coachBranchMessage.findMany({
        where: { branchId: branch.id },
        orderBy: { msgSeq: 'asc' },
        take,
      }),
      this.prisma.coachBranchCompaction.findMany({
        where: { branchId: branch.id },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      this.prisma.coachDecision.findMany({
        where: { branchId: branch.id },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      this.prisma.coachApplyAttempt.findMany({
        where: {
          decision: {
            branchId: branch.id,
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    ]);

    return {
      branch,
      messages,
      compactions,
      decisions,
      attempts,
    };
  }

  async listContextCommits(args: { userId: string; contextId: string }) {
    await this.requireContextOwner(args.userId, args.contextId);
    const commits = await this.prisma.coachCommit.findMany({
      where: { contextId: args.contextId },
      orderBy: [{ eventToSeq: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    });
    return { commits };
  }

  /** List actionable decisions, including approved decisions that can still be retried. */
  async listPendingDecisions(args: {
    userId: string;
    allCourseChanges?: boolean;
  }) {
    const [decisions, latestReview, inquiry, workoutMatching] =
      await Promise.all([
        this.prisma.coachDecision.findMany({
          where: {
            ...(args.allCourseChanges
              ? {
                  AND: [
                    {
                      OR: [
                        { decisionType: { startsWith: 'PLAN_WORKOUT_' } },
                        {
                          decisionType: {
                            in: [
                              'PLAN_ADAPTATION',
                              'PLAN_SCHEDULE',
                              'PLAN_SUPERSESSION',
                            ],
                          },
                        },
                      ],
                    },
                  ],
                }
              : {}),
            state: {
              in: [CoachDecisionState.PROPOSED, CoachDecisionState.APPROVED],
            },
            context: {
              userId: args.userId,
            },
            NOT: {
              decisionType: { in: ALL_ENTITY_PROPOSAL_DECISION_TYPES },
            },
            OR: [
              {
                decisionType: { notIn: PREVIEW_BACKED_PLAN_DECISION_TYPES },
                planProposalPreview: { is: null },
              },
              {
                planProposalPreview: {
                  is: {
                    expiresAt: { gt: new Date() },
                    discardedAt: null,
                    appliedAt: null,
                  },
                },
              },
            ],
          },
          include: {
            options: { orderBy: { createdAt: 'asc' } },
            branch: {
              select: { id: true, openReason: true, baseEventSeq: true },
            },
            planProposalPreview: {
              select: {
                id: true,
                calendarAdjustmentId: true,
                calendarVersion: true,
              },
            },
            context: {
              select: {
                id: true,
                planId: true,
                status: true,
                headEventSeq: true,
                plan: { select: { id: true, title: true, startDate: true } },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
          ...(args.allCourseChanges ? {} : { take: 20 }),
        }),
        this.prisma.coachEvent.findFirst({
          where: {
            type: { in: ['REVIEW_DAILY', 'REVIEW_WEEKLY', 'REVIEW_MONTHLY'] },
            occurredAt: { gte: new Date(Date.now() - 48 * 60 * 60 * 1000) },
            context: { userId: args.userId, status: 'ACTIVE' },
          },
          orderBy: { occurredAt: 'desc' },
          select: {
            id: true,
            occurredAt: true,
            payload: true,
            context: {
              select: {
                id: true,
                planId: true,
                plan: { select: { id: true, title: true } },
              },
            },
          },
        }),
        this.assessmentCases?.pendingInquiry(args.userId) ?? null,
        this.workoutMatcher?.listMatchingReviews(args.userId) ?? [],
      ]);

    const nextCycleIds = decisions
      .filter((decision) =>
        isOpenNextLifecyclePayload(decision.decisionType, decision.payload),
      )
      .map((decision) => decision.context.planId);
    const eligibleNextCycles = new Set(
      await this.planQuery.findNextCycleEligiblePlanIds(
        args.userId,
        nextCycleIds,
      ),
    );
    const calendarPlanIds = [
      ...new Set(
        decisions
          .filter((d) => d.planProposalPreview?.calendarAdjustmentId)
          .map((d) => d.context.planId),
      ),
    ];
    const readyAdjustmentDecisions = new Set<string>();
    const checkedAdjustmentPlans = new Set<string>();
    if (
      calendarPlanIds.length &&
      typeof this.planProposalPreviews?.listCalendarAdjustments === 'function'
    ) {
      for (const planId of calendarPlanIds) {
        const adjustments =
          await this.planProposalPreviews.listCalendarAdjustments(
            args.userId,
            planId,
          );
        checkedAdjustmentPlans.add(planId);
        for (const adjustment of adjustments) {
          if (adjustment.state === 'READY' && adjustment.decisionId) {
            readyAdjustmentDecisions.add(adjustment.decisionId);
          }
        }
      }
    }

    const listable = decisions.filter(
      (decision) =>
        (!isOpenNextLifecyclePayload(decision.decisionType, decision.payload) ||
          eligibleNextCycles.has(decision.context.planId)) &&
        (!decision.planProposalPreview?.calendarAdjustmentId ||
          !checkedAdjustmentPlans.has(decision.context.planId) ||
          readyAdjustmentDecisions.has(decision.id)) &&
        isListablePendingCoachDecision({
          contextStatus: decision.context.status,
          decisionType: decision.decisionType,
          payload: decision.payload,
        }),
    );
    const ranked = args.allCourseChanges
      ? listable
      : rankPendingCoachDecisions(listable).slice(0, 8);

    return {
      decisions: await Promise.all(
        ranked.map(async (decision) => {
          const previews = args.allCourseChanges
            ? pendingCalendarCoursePreviews(decision, this.workoutDefinitions)
            : undefined;
          return {
            ...presentPendingCoachDecision(decision),
            ...(previews
              ? {
                  calendarWorkouts: previews.additions,
                  calendarCourseVersions: previews.versions,
                }
              : {}),
            needsRebase:
              (decision.baseEventSeq ?? decision.branch.baseEventSeq) !==
              decision.context.headEventSeq,
            ...(this.calendarDrafts &&
            requiresCourseDateCheck(decision.decisionType)
              ? {
                  calendarContext: await this.calendarDrafts.proposalContext(
                    args.userId,
                    decision.context.planId,
                    decision.decisionType === 'PLAN_SCHEDULE'
                      ? String(
                          asRecord(decision.payload)?.previewId ?? decision.id,
                        )
                      : decision.id,
                    decision.decisionType === 'PLAN_SCHEDULE'
                      ? {
                          presentation: asRecord(decision.payload)
                            ?.presentation,
                        }
                      : (asRecord(decision.payload) ?? {}),
                    this.prisma,
                    [
                      'PLAN_ADAPTATION',
                      'PLAN_START',
                      'PLAN_SCHEDULE',
                      'PLAN_SUPERSESSION',
                    ].includes(decision.decisionType),
                  ),
                }
              : {}),
          };
        }),
      ),
      guidance: presentReviewGuidance(latestReview),
      inquiry,
      workoutMatching,
    };
  }

  private async assertNextCycleEligible(
    userId: string,
    decision: {
      decisionType: string;
      payload: unknown;
      context: { planId: string };
    },
  ) {
    if (!isOpenNextLifecyclePayload(decision.decisionType, decision.payload))
      return;
    const eligible = await this.planQuery.findNextCycleEligiblePlanIds(userId, [
      decision.context.planId,
    ]);
    if (!eligible.length)
      this.fail(
        'This next-plan suggestion is no longer applicable. Refresh to view your current plan.',
      );
  }
}

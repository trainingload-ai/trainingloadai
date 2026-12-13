import { TodaySuggestionGuidanceService } from './today-suggestion/today-suggestion-guidance.service';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Optional,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUserId } from '@/utils/decorators/current-user-id.decorator';
import { CoachBranchingService } from './coach-branching.service';
import { CoachPendingProposalService } from './coach-pending-proposal.service';
import { CoachAssessmentCaseService } from './athlete-state/coach-assessment-case.service';
import { RequiresRuntimeCapability } from '@/runtime-capabilities/requires-runtime-capability.decorator';
import { AllowPublicDemo } from '@/public-demo/allow-public-demo.decorator';
import { PUBLIC_DEMO_CAPABILITIES } from '@shared/public-demo-policy';
import { SkipThrottle } from '@nestjs/throttler';

type OpenBranchBody = {
  planId?: string;
  anchor?: { baseEventSeq?: number; baseCommitId?: string | null };
  openReason?: string;
  sourceNode?: unknown;
};

type CloseBranchBody = {
  mode?: string;
  reason?: string;
};

type AppendBranchMessageBody = {
  role?: string;
  message?: unknown;
  toolCalls?: unknown;
  toolResults?: unknown;
  parentMsgId?: string | null;
  tokenIn?: number | null;
  tokenOut?: number | null;
};

type CompactBranchBody = {
  fromSeq?: number;
  toSeq?: number;
  summaryText?: string;
  summaryJson?: unknown;
  model?: string;
};

type SquashBranchBody = {
  mode?: 'AUTO' | 'MANUAL';
  riskTier?: 'LOW' | 'HIGH';
  decisionType?: string;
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
};

type ApproveDecisionBody = {
  selectedOptionKey?: string;
  comment?: string;
};

type RejectDecisionBody = {
  reason?: string;
};

type ApplyDecisionBody = {
  expectedBaseEventSeq?: number;
  conflictAcknowledgement?: string;
};

type RebaseDecisionBody = {
  strategy?: string;
};

@Controller('ai/coach')
@RequiresRuntimeCapability('ai')
export class CoachBranchingController {
  constructor(
    private readonly branching: CoachBranchingService,
    private readonly assessmentCases: CoachAssessmentCaseService,
    private readonly guidance: TodaySuggestionGuidanceService,
    @Optional() private readonly pendingProposals?: CoachPendingProposalService,
  ) {}

  @Post('assessment-cases/:caseId/open')
  async openAssessmentCase(
    @Param('caseId') caseId: string,
    @CurrentUserId() userId: string,
  ) {
    await this.guidance.reconcile(userId, 'en');
    return this.assessmentCases.open(userId, caseId);
  }

  @Post('assessment-cases/:caseId/dismiss')
  dismissAssessmentCase(
    @Param('caseId') caseId: string,
    @CurrentUserId() userId: string,
  ) {
    return this.assessmentCases.dismiss(userId, caseId);
  }

  @Post('contexts/:contextId/branches')
  async openBranch(
    @Param('contextId') contextId: string,
    @CurrentUserId() userId: string,
    @Body() body?: OpenBranchBody,
  ) {
    return this.branching.openBranch({
      userId,
      contextId,
      planId: body?.planId,
      anchor: body?.anchor,
      openReason: body?.openReason,
      sourceNode: body?.sourceNode,
    });
  }

  @Post('branches/:branchId/close')
  async closeBranch(
    @Param('branchId') branchId: string,
    @CurrentUserId() userId: string,
    @Body() body?: CloseBranchBody,
  ) {
    return this.branching.closeBranch({
      userId,
      branchId,
      mode: body?.mode === 'ABANDONED' ? 'ABANDONED' : 'CLOSED',
      reason: body?.reason,
    });
  }

  @Post('branches/:branchId/messages')
  async appendBranchMessage(
    @Param('branchId') branchId: string,
    @CurrentUserId() userId: string,
    @Body() body?: AppendBranchMessageBody,
  ) {
    return this.branching.appendBranchMessage({
      userId,
      branchId,
      role: body?.role,
      message: body?.message,
      toolCalls: body?.toolCalls,
      toolResults: body?.toolResults,
      parentMsgId: body?.parentMsgId,
      tokenIn: body?.tokenIn,
      tokenOut: body?.tokenOut,
    });
  }

  @Post('branches/:branchId/compact')
  async compactBranch(
    @Param('branchId') branchId: string,
    @CurrentUserId() userId: string,
    @Body() body?: CompactBranchBody,
  ) {
    return this.branching.compactBranch({
      userId,
      branchId,
      fromSeq: Number(body?.fromSeq),
      toSeq: Number(body?.toSeq),
      summaryText: body?.summaryText,
      summaryJson: body?.summaryJson,
      model: body?.model,
    });
  }

  @Post('branches/:branchId/squash')
  async squashBranch(
    @Param('branchId') branchId: string,
    @CurrentUserId() userId: string,
    @Body() body?: SquashBranchBody,
  ) {
    return this.branching.squashBranch({
      userId,
      branchId,
      mode: body?.mode,
      riskTier: body?.riskTier,
      decisionType: body?.decisionType,
      payload: body?.payload,
      rationale: body?.rationale,
      confidence: body?.confidence,
      options: body?.options,
    });
  }

  @Post('decisions/:decisionId/approve')
  async approveDecision(
    @Param('decisionId') decisionId: string,
    @CurrentUserId() userId: string,
    @Body() body?: ApproveDecisionBody,
  ) {
    return this.branching.approveDecision({
      userId,
      decisionId,
      selectedOptionKey: body?.selectedOptionKey,
      comment: body?.comment,
    });
  }

  @Post('decisions/:decisionId/reject')
  async rejectDecision(
    @Param('decisionId') decisionId: string,
    @CurrentUserId() userId: string,
    @Body() body?: RejectDecisionBody,
  ) {
    const result = await this.branching.rejectDecision({
      userId,
      decisionId,
      reason: body?.reason,
    });
    await this.assessmentCases.decisionChanged(userId, decisionId, 'REJECTED');
    return result;
  }

  @Post('decisions/:decisionId/apply')
  async applyDecision(
    @Param('decisionId') decisionId: string,
    @CurrentUserId() userId: string,
    @Body() body?: ApplyDecisionBody,
  ) {
    const result = await this.branching.applyDecision({
      userId,
      decisionId,
      conflictAcknowledgement: body?.conflictAcknowledgement,
      expectedBaseEventSeq:
        typeof body?.expectedBaseEventSeq === 'number'
          ? body.expectedBaseEventSeq
          : undefined,
    });
    await this.assessmentCases.decisionChanged(
      userId,
      decisionId,
      result.result === 'APPLIED'
        ? 'APPLIED'
        : result.result === 'REBASE_REQUIRED'
          ? 'REBASE_REQUIRED'
          : 'SKIPPED',
    );
    return result;
  }

  @Post('decisions/:decisionId/rebase')
  async rebaseDecision(
    @Param('decisionId') decisionId: string,
    @CurrentUserId() userId: string,
    @Body() body?: RebaseDecisionBody,
  ) {
    return this.branching.rebaseDecision({
      userId,
      decisionId,
      strategy: body?.strategy,
    });
  }

  @Get('contexts/:contextId/branches')
  async listContextBranches(
    @Param('contextId') contextId: string,
    @CurrentUserId() userId: string,
    @Query('status') status?: string,
  ) {
    return this.branching.listContextBranches({
      userId,
      contextId,
      status,
    });
  }

  @Get('branches/:branchId/timeline')
  async getBranchTimeline(
    @Param('branchId') branchId: string,
    @CurrentUserId() userId: string,
    @Query('limit') limit?: string,
  ) {
    const parsed = Number(limit);
    return this.branching.getBranchTimeline({
      userId,
      branchId,
      limit: Number.isFinite(parsed) ? parsed : undefined,
    });
  }

  @Get('contexts/:contextId/commits')
  async listContextCommits(
    @Param('contextId') contextId: string,
    @CurrentUserId() userId: string,
  ) {
    return this.branching.listContextCommits({
      userId,
      contextId,
    });
  }

  @Get('pending-decisions')
  @SkipThrottle({ default: true, ai: true })
  async listPendingDecisions(@CurrentUserId() userId: string) {
    return this.branching.listPendingDecisions({ userId });
  }
  @Get('pending-course-changes')
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.AI_HISTORY_READ)
  @SkipThrottle({ default: true, ai: true })
  async listPendingCourseChanges(@CurrentUserId() userId: string) {
    return this.branching.listPendingDecisions({
      userId,
      allCourseChanges: true,
    });
  }

  @Get('pending-proposals')
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.AI_HISTORY_READ)
  @SkipThrottle({ default: true, ai: true })
  async listPendingProposals(@CurrentUserId() userId: string) {
    const proposals = this.pendingProposals
      ? await this.pendingProposals.listPending(userId)
      : [];
    return { proposals };
  }

  private parseRequiredProposalIds(body?: { proposalIds?: unknown }): string[] {
    const raw = body?.proposalIds;
    if (!Array.isArray(raw) || raw.length === 0) {
      throw new BadRequestException({
        code: 'INVALID_PROPOSAL_IDS',
        message: 'proposalIds must be a non-empty array of valid proposal IDs',
      });
    }
    const normalized: string[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
      if (typeof item !== 'string' || item.trim().length === 0) {
        throw new BadRequestException({
          code: 'INVALID_PROPOSAL_IDS',
          message: 'Every proposalId must be a non-empty string',
        });
      }
      const trimmed = item.trim();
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

  @Post('pending-proposals/confirm')
  @SkipThrottle({ default: true, ai: true })
  async confirmPendingProposals(
    @CurrentUserId() userId: string,
    @Body() body?: { proposalIds?: string[] },
  ) {
    const proposalIds = this.parseRequiredProposalIds(body);
    if (!this.pendingProposals) {
      return { appliedIds: [], results: [], failed: [] };
    }
    return this.pendingProposals.confirmProposals(userId, proposalIds);
  }

  @Post('pending-proposals/discard')
  @SkipThrottle({ default: true, ai: true })
  async discardPendingProposals(
    @CurrentUserId() userId: string,
    @Body() body?: { proposalIds?: string[] },
  ) {
    const proposalIds = this.parseRequiredProposalIds(body);
    if (!this.pendingProposals) {
      return { discarded: 0, discardedIds: [] };
    }
    return this.pendingProposals.discardAll(userId, proposalIds);
  }

  @Delete('pending-proposals/:proposalId')
  @SkipThrottle({ default: true, ai: true })
  async withdrawPendingProposal(
    @CurrentUserId() userId: string,
    @Param('proposalId') proposalId: string,
  ) {
    if (!this.pendingProposals) {
      return { id: proposalId, withdrawn: false };
    }
    return this.pendingProposals.withdrawProposal(userId, proposalId);
  }
}

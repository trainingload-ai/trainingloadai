import { PlanQueryService } from '../application/plan-query.service';
import { PlanStartService } from '../application/plan-start.service';
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpStatus,
  Logger,
  Optional,
  Param,
  Patch,
  ParseBoolPipe,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUserId } from '@/utils/decorators/current-user-id.decorator';
import { OAuthHybridAuthGuard } from '@/oauth/oauth-hybrid-auth.guard';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';
import { PlanService } from '../plan.service';
import { PlanSummaryService } from '../application/plan-summary.service';
import { CreatePlanDto } from '../dto/create-plan.dto';
import { UpdatePlanDto } from '../dto/update-plan.dto';
import {
  ActivatePlanDto,
  StartOfficialPlanDraftDto,
} from '../dto/activate-plan.dto';
import { PauseOrCancelPlanDto } from '../dto/pause-or-cancel-plan.dto';
import { CompletePlanDto } from '../dto/complete-plan.dto';
import { LinkPlanWorkoutActivityDto } from '../dto/link-plan-workout-activity.dto';
import { UpdatePlanWorkoutStatusDto } from '../dto/update-plan-workout-status.dto';
import { UpdatePlanWorkoutDto } from '../dto/update-plan-workout.dto';
import {
  CreateCalendarWorkoutDto,
  TransitionIndependentWorkoutDraftDto,
  UpdateIndependentWorkoutDto,
} from '../dto/create-scheduled-workout.dto';
import { PreviewCalendarMoveDto } from '../dto/preview-calendar-move.dto';
import {
  ReviseCalendarAdjustmentDto,
  SaveCalendarAdjustmentDto,
  RebaseCalendarAdjustmentDto,
} from '../dto/apply-calendar-edits.dto';
import { AllowPublicDemo } from '@/public-demo/allow-public-demo.decorator';
import { PUBLIC_DEMO_CAPABILITIES } from '@shared/public-demo-policy';
import { PlanCalendarDraftService } from '../application/plan-calendar-draft.service';
import {
  formatDeliveryWindowEtag,
  matchesIfNoneMatch,
  parseDeliveryWindowDays,
  PlanDeliveryWindowService,
} from '../application/plan-delivery-window.service';
import { ConflictException, GoneException } from '@nestjs/common';

export type LegacyRetiredPlanAutomationStatus = {
  enabled: false;
  retired: true;
  revision: null;
  blockedReason: null;
  jobs: [];
};

@Controller('plans')
@UseGuards(OAuthHybridAuthGuard)
export class PlanController {
  private readonly logger = new Logger(PlanController.name);

  constructor(
    private readonly planService: PlanService,
    private readonly planSummary: PlanSummaryService,
    private readonly starts: PlanStartService,
    private readonly queries: PlanQueryService,
    private readonly calendarDrafts: PlanCalendarDraftService,
    @Optional() private readonly deliveryWindow?: PlanDeliveryWindowService,
  ) {}

  @Post(':planId/workouts/:workoutId/calendar-move')
  previewCalendarMove(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
    @Param('workoutId') workoutId: string,
    @Body() input: PreviewCalendarMoveDto,
  ) {
    return this.starts.previewCalendarMove(userId, planId, workoutId, input);
  }

  @Get(':planId/calendar-adjustments')
  listCalendarAdjustments(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
  ) {
    return this.starts.listCalendarAdjustments(userId, planId);
  }

  @Get(':planId/calendar-adjustments/:id')
  getCalendarAdjustment(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
    @Param('id') id: string,
    @Query('versionId') versionId?: string,
  ) {
    return this.starts.getCalendarAdjustment(userId, planId, id, versionId);
  }

  @Put(':planId/calendar-adjustments/:id')
  saveCalendarAdjustment(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
    @Param('id') id: string,
    @Body() input: SaveCalendarAdjustmentDto,
  ) {
    return this.starts.saveCalendarAdjustment(userId, planId, id, input);
  }

  @Post(':planId/calendar-adjustments/:id/rebase')
  rebaseCalendarAdjustment(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
    @Param('id') id: string,
    @Body() input: RebaseCalendarAdjustmentDto,
  ) {
    return this.starts.rebaseCalendarAdjustment(userId, planId, id, input);
  }

  @Post(':planId/calendar-adjustments/:id/versions/:versionId/confirm')
  confirmCalendarAdjustment(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @Body() input?: { conflictAcknowledgement?: string },
  ) {
    return this.starts.confirmCalendarAdjustment(
      userId,
      planId,
      id,
      versionId,
      undefined,
      async (presentation, tx) => {
        const context = await this.calendarDrafts.proposalContext(
          userId,
          planId,
          versionId,
          { presentation },
          tx,
          true,
        );
        if (
          context.conflicts.length &&
          input?.conflictAcknowledgement !== context.confirmationToken
        )
          throw new ConflictException({
            code: 'CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED',
            calendarContext: context,
          });
      },
    );
  }

  @Delete(':planId/calendar-adjustments/:id/versions/:versionId')
  discardCalendarAdjustment(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
    @Param('id') id: string,
    @Param('versionId') versionId: string,
  ) {
    return this.starts.discardCalendarAdjustment(userId, planId, id, versionId);
  }

  @Get(':planId/calendar-moves/:previewId')
  readCalendarMove(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
    @Param('previewId') previewId: string,
  ) {
    return this.starts.readCalendarMove(userId, planId, previewId);
  }

  @Delete(':planId/calendar-moves/:previewId')
  cancelCalendarMove(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
    @Param('previewId') previewId: string,
  ) {
    return this.starts.cancelCalendarMove(userId, planId, previewId);
  }

  @Post(':planId/calendar-moves/:previewId/confirm')
  confirmCalendarMove(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
    @Param('previewId') previewId: string,
    @Body('confirmationId', new ParseUUIDPipe({ version: '4', optional: true }))
    confirmationId?: string,
  ) {
    return this.starts.confirmCalendarMove(
      userId,
      planId,
      previewId,
      confirmationId,
    );
  }

  @Put(':planId/calendar-moves/:previewId')
  reviseCalendarAdjustment(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
    @Param('previewId') previewId: string,
    @Body() input: ReviseCalendarAdjustmentDto,
  ) {
    return this.starts.reviseCalendarAdjustment(
      userId,
      planId,
      previewId,
      input,
    );
  }

  @Post(':planId/calendar-moves/:previewId/coach')
  openCalendarMoveCoach(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
    @Param('previewId') previewId: string,
    @Body('background', new ParseBoolPipe({ optional: true }))
    background?: boolean,
  ) {
    return this.starts.openCalendarMoveCoach(
      userId,
      planId,
      previewId,
      background,
    );
  }

  @Get()
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.PLANS_READ)
  async listPlans(@CurrentUserId() userId: string) {
    return this.planService.listPlans(userId);
  }

  @Get('active')
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.PLANS_READ)
  async getActive(
    @CurrentUserId() userId: string,
    @Query('scope') scope?: 'home' | 'full',
    @Query('from') from?: string,
    @Query('through') through?: string,
  ) {
    const normalizedScope =
      scope === 'home' || scope === 'full' ? scope : undefined;
    return this.planService.getActivePlan(
      userId,
      normalizedScope || from || through
        ? { scope: normalizedScope, from, through }
        : undefined,
    );
  }

  @Get('scheduled-workouts')
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.PLANS_READ)
  async listScheduledWorkouts(
    @CurrentUserId() userId: string,
    @Query('start') start?: string,
    @Query('end') end?: string,
  ) {
    return this.planService.listScheduledWorkouts(userId, start, end);
  }

  @Get('delivery-window')
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.PLANS_READ)
  async getDeliveryWindow(
    @CurrentUserId() userId: string,
    @Query('days') daysRaw?: string,
    @Headers('if-none-match') ifNoneMatch?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const days = parseDeliveryWindowDays(daysRaw);
    if (!this.deliveryWindow) {
      throw new Error('PlanDeliveryWindowService is not available');
    }
    const payload = await this.deliveryWindow.getWindow(userId, { days });
    const etag = formatDeliveryWindowEtag(payload.windowHash);
    res?.setHeader('ETag', etag);
    res?.setHeader('Cache-Control', 'private, no-cache');
    if (matchesIfNoneMatch(ifNoneMatch, etag)) {
      res?.status(HttpStatus.NOT_MODIFIED).end();
      return undefined;
    }
    return payload;
  }

  @Get('workouts/independent-drafts/:id')
  getIndependentWorkoutDraft(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ) {
    return this.planService.getIndependentWorkoutDraft(userId, id);
  }
  @Get('workouts/independent-drafts')
  async listIndependentWorkoutDrafts(@CurrentUserId() userId: string) {
    await this.calendarDrafts.list(userId);
    const drafts = await this.planService.listIndependentWorkoutDrafts(userId);
    return Promise.all(
      drafts.map(async (draft) => ({
        ...draft,
        calendarContext: await this.calendarDrafts.independentDraftContext(
          userId,
          draft,
        ),
      })),
    );
  }

  @Put('workouts/independent-drafts/:id')
  transitionIndependentWorkoutDraft(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() input: TransitionIndependentWorkoutDraftDto,
  ) {
    return this.planService.transitionIndependentWorkoutDraft(
      userId,
      id,
      input,
      async (draft, tx) => {
        const context = await this.calendarDrafts.independentDraftContext(
          userId,
          draft,
          tx,
        );
        if (
          context.conflicts.length &&
          input.conflictAcknowledgement !== context.confirmationToken
        )
          throw new ConflictException({
            code: 'CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED',
            calendarContext: context,
          });
      },
    );
  }

  @Post('workouts/independent')
  async createIndependentWorkout(
    @CurrentUserId() userId: string,
    @Body() dto: CreateCalendarWorkoutDto,
  ) {
    return this.planService.createIndependentWorkout(userId, dto);
  }

  @Get('workouts/independent/:workoutId')
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.PLANS_READ)
  async getIndependentWorkoutDetail(
    @Param('workoutId') workoutId: string,
    @CurrentUserId() userId: string,
  ) {
    return this.planService.getIndependentWorkoutDetail(userId, workoutId);
  }

  @Put('workouts/independent/:workoutId')
  async updateIndependentWorkout(
    @Param('workoutId') workoutId: string,
    @CurrentUserId() userId: string,
    @Body() dto: UpdateIndependentWorkoutDto,
  ) {
    return this.planService.updateIndependentWorkout(userId, workoutId, dto);
  }

  @Delete('workouts/independent/:workoutId')
  async deleteIndependentWorkout(
    @Param('workoutId') workoutId: string,
    @CurrentUserId() userId: string,
  ) {
    return this.planService.deleteIndependentWorkout(userId, workoutId);
  }

  @Get(':planId')
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.PLANS_READ)
  async getPlanDetail(
    @Param('planId') planId: string,
    @CurrentUserId() userId: string,
  ) {
    return this.planService.getPlanDetail(userId, planId);
  }

  /**
   * Read-only compatibility fallback for legacy Mobile clients that still poll
   * GET /plans/:planId/automation every 15s on active rolling plans.
   *
   * Legacy Mobile's RollingPlanAutomationNotice hides itself cleanly only when:
   * - HTTP 200 succeeds (isError is false),
   * - blockedReason is null and jobs is empty,
   * - hasAuthorization is NOT false (otherwise it shows rollingPlan.needsAttention),
   * - and !(hasAuthorization && !enabled) (otherwise it shows a broken Resume button
   *   targeting the retired PUT /plans/:planId/automation endpoint).
   *
   * Omitting hasAuthorization with enabled: false satisfies all guards while
   * truthfully reporting that rolling plan automation is retired.
   */
  @Get(':planId/automation')
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.PLANS_READ)
  async getAutomationStatus(
    @Param('planId') planId: string,
    @CurrentUserId() userId: string,
  ): Promise<LegacyRetiredPlanAutomationStatus> {
    await this.planService.getPlanDetail(userId, planId, { scope: 'home' });
    return {
      enabled: false,
      retired: true,
      revision: null,
      blockedReason: null,
      jobs: [],
    };
  }

  @Get(':planId/window-snapshot')
  async windowSnapshot(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
    @Query('from') from: string,
    @Query('through') through: string,
  ) {
    return this.queries.windowSnapshot(userId, planId, from, through);
  }

  @Get(':planId/summary')
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.PLANS_READ)
  async getPlanSummary(
    @Param('planId') planId: string,
    @CurrentUserId() userId: string,
  ) {
    try {
      const summary = await this.planSummary.summarize(userId, planId);
      return { summary };
    } catch (err) {
      if (err instanceof Error && err.message === 'Plan not found') {
        throw new BusinessException({
          code: BUSINESS_ERROR_CODE.COMMON,
          message: 'Plan not found',
        });
      }
      throw err;
    }
  }

  @Post()
  async createPlan(
    @CurrentUserId() _userId: string,
    @Body() _dto?: CreatePlanDto,
  ) {
    throw new GoneException(
      'Single primary plan mode is active; creating additional draft plans is retired.',
    );
  }

  @Post(':planId/workouts')
  async createPlanWorkout(
    @Param('planId') planId: string,
    @CurrentUserId() userId: string,
    @Body() dto: CreateCalendarWorkoutDto,
  ) {
    return this.planService.createPlanWorkout(userId, planId, dto);
  }

  @Post(':planId/workouts/:workoutId/attach')
  async attachWorkoutToPlan(
    @Param('planId') planId: string,
    @Param('workoutId') workoutId: string,
    @CurrentUserId() userId: string,
  ) {
    return this.planService.attachWorkoutToPlan(userId, planId, workoutId);
  }

  @Put(':planId')
  async updatePlan(
    @Param('planId') planId: string,
    @CurrentUserId() userId: string,
    @Body() dto?: UpdatePlanDto,
  ) {
    return this.planService.updatePlan(userId, planId, dto!, undefined, {
      requireDeleteExpectedRevision: true,
    });
  }

  @Get(':planId/official-start')
  async officialDraft(
    @Param('planId') planId: string,
    @CurrentUserId() userId: string,
  ) {
    return this.starts.officialDraft(userId, planId);
  }

  @Post(':planId/official-start')
  async startOfficialDraft(
    @Param('planId') _planId: string,
    @CurrentUserId() _userId: string,
    @Body() _dto: StartOfficialPlanDraftDto,
  ) {
    throw new GoneException(
      'Single primary plan mode is active; draft plan activation is retired.',
    );
  }

  @Patch(':planId/official-start')
  async saveOfficialStartDate(
    @Param('planId') _planId: string,
    @CurrentUserId() _userId: string,
    @Body() _dto: StartOfficialPlanDraftDto,
  ) {
    throw new GoneException(
      'Single primary plan mode is active; draft plan scheduling is retired.',
    );
  }

  @Post(':planId/start-conversation')
  async startConversation(
    @Param('planId') _planId: string,
    @CurrentUserId() _userId: string,
    @Body() _dto?: ActivatePlanDto,
  ) {
    throw new GoneException(
      'Single primary plan mode is active; draft start conversations are retired.',
    );
  }

  @Post(':planId/activate')
  async activatePlan(
    @Param('planId') _planId: string,
    @CurrentUserId() _userId: string,
    @Body() _dto?: ActivatePlanDto,
  ) {
    throw new GoneException(
      'Single primary plan mode is active; multi-plan activation is retired.',
    );
  }

  @Post(':planId/pause')
  async pausePlan(
    @Param('planId') _planId: string,
    @CurrentUserId() _userId: string,
    @Body() _dto?: PauseOrCancelPlanDto,
  ) {
    throw new GoneException(
      'Single primary plan mode is active; pausing plans is retired.',
    );
  }

  @Post(':planId/complete')
  async completePlan(
    @Param('planId') _planId: string,
    @CurrentUserId() _userId: string,
    @Body() _dto?: CompletePlanDto,
  ) {
    throw new GoneException(
      'Single primary plan mode is active; completing plans is retired.',
    );
  }

  @Post(':planId/cancel')
  async cancelPlan(
    @Param('planId') _planId: string,
    @CurrentUserId() _userId: string,
    @Body() _dto?: PauseOrCancelPlanDto,
  ) {
    throw new GoneException(
      'Single primary plan mode is active; cancelling plans is retired.',
    );
  }

  @Delete(':planId')
  async deletePlan(
    @Param('planId') planId: string,
    @CurrentUserId() userId: string,
  ) {
    this.logger.debug(`[计划] 删除计划，planId=${planId}`);
    return this.planService.deletePlan(userId, planId);
  }

  @Get(':planId/workouts/:workoutId')
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.PLANS_READ)
  async getWorkoutDetail(
    @Param('planId') planId: string,
    @Param('workoutId') workoutId: string,
    @CurrentUserId() userId: string,
  ) {
    return this.planService.getWorkoutDetail(userId, planId, workoutId);
  }

  @Post(':planId/workouts/:workoutId/status')
  async updateWorkoutStatus(
    @Param('planId') planId: string,
    @Param('workoutId') workoutId: string,
    @CurrentUserId() userId: string,
    @Body() dto?: UpdatePlanWorkoutStatusDto,
  ) {
    return this.planService.updateWorkoutStatus(
      userId,
      planId,
      workoutId,
      dto!.status,
      undefined,
      {
        expectedRevision: dto?.expectedRevision,
        expectedStatus: dto?.expectedStatus,
      },
    );
  }

  @Put(':planId/workouts/:workoutId')
  async updateWorkout(
    @Param('planId') planId: string,
    @Param('workoutId') workoutId: string,
    @CurrentUserId() userId: string,
    @Body() dto?: UpdatePlanWorkoutDto,
  ) {
    return this.planService.updateWorkout(userId, planId, workoutId, dto!, {
      source: 'manual',
      action: 'workout_update',
    });
  }

  @Get(':planId/workouts/:workoutId/links')
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.PLANS_READ)
  async getWorkoutLinks(
    @Param('planId') planId: string,
    @Param('workoutId') workoutId: string,
    @CurrentUserId() userId: string,
  ) {
    return this.planService.getWorkoutLinks(userId, planId, workoutId);
  }

  @Post(':planId/workouts/:workoutId/links')
  async linkWorkoutActivity(
    @Param('planId') planId: string,
    @Param('workoutId') workoutId: string,
    @CurrentUserId() userId: string,
    @Body() dto?: LinkPlanWorkoutActivityDto,
  ) {
    return this.planService.linkWorkoutActivity(
      userId,
      planId,
      workoutId,
      dto!,
    );
  }

  @Delete(':planId/workouts/:workoutId/links/:linkId')
  async unlinkWorkoutActivity(
    @Param('planId') planId: string,
    @Param('workoutId') workoutId: string,
    @Param('linkId') linkId: string,
    @CurrentUserId() userId: string,
  ) {
    return this.planService.unlinkWorkoutActivity(
      userId,
      planId,
      workoutId,
      linkId,
    );
  }
}

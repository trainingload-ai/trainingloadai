import { OmitType } from '@nestjs/mapped-types';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  Min,
  ValidateNested,
  IsIn,
  ValidateIf,
  Matches,
  IsString,
  ArrayMinSize,
  IsOptional,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CurrentUserId } from '@/utils/decorators/current-user-id.decorator';
import { OAuthHybridAuthGuard } from '@/oauth/oauth-hybrid-auth.guard';
import { AllowPublicDemo } from '@/public-demo/allow-public-demo.decorator';
import { PUBLIC_DEMO_CAPABILITIES } from '@shared/public-demo-policy';
import { PlanCalendarDraftService } from '../application/plan-calendar-draft.service';
import { CalendarEditDto } from '../dto/apply-calendar-edits.dto';
class DraftRevisionDto {
  @IsInt() @Min(1) revision!: number;
}
class DraftConfirmDto extends DraftRevisionDto {
  @IsOptional()
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  conflictAcknowledgement?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  pendingProposalIds?: string[];
}
class WorkingCalendarEditDto extends OmitType(CalendarEditDto, [
  'kind',
  'targetDate',
] as const) {
  @IsIn(['ADD', 'UPDATE', 'DELETE', 'SKIP']) kind!:
    | 'ADD'
    | 'UPDATE'
    | 'DELETE'
    | 'SKIP';
  @IsOptional() @IsIn(['MOVE', 'POSTPONE']) intent?: 'MOVE' | 'POSTPONE';
  @ValidateIf((e) => e.kind === 'ADD' || e.kind === 'UPDATE')
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  targetDate?: string;
}
class DraftUndoDto extends DraftRevisionDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2000)
  @IsString({ each: true })
  workoutIds!: string[];
}
class DraftPatchDto extends DraftRevisionDto {
  @IsArray()
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => WorkingCalendarEditDto)
  edits!: WorkingCalendarEditDto[];
}
@Controller('plans/:planId/calendar-working-draft')
@UseGuards(OAuthHybridAuthGuard)
export class PlanCalendarDraftController {
  constructor(private readonly drafts: PlanCalendarDraftService) {}
  @Get()
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.PLANS_READ)
  current(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
  ) {
    return this.drafts.current(userId, planId);
  }
  @Post() begin(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
  ) {
    return this.drafts.begin(userId, planId);
  }
  private async autoReviewIfEditing(
    userId: string,
    planId: string,
    draft: Awaited<ReturnType<PlanCalendarDraftService['patch']>>,
  ) {
    if (draft.stage === 'EDITING' && draft.edits.length > 0) {
      const reviewed = await this.drafts.review(
        userId,
        planId,
        draft.id,
        draft.revision,
      );
      return draft.warnings?.length && !reviewed.warnings?.length
        ? { ...reviewed, warnings: draft.warnings }
        : reviewed;
    }
    return draft;
  }
  @Put(':id') async patch(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
    @Param('id') id: string,
    @Body() input: DraftPatchDto,
  ) {
    // Skip intermediate loadPreview when auto-review immediately computes a fresh one.
    const patched = await this.drafts.patch(
      userId,
      planId,
      id,
      input.revision,
      input.edits as Parameters<PlanCalendarDraftService['patch']>[4],
      { skipLoadPreview: true },
    );
    return this.autoReviewIfEditing(userId, planId, patched);
  }
  @Post(':id/undo') async undo(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
    @Param('id') id: string,
    @Body() input: DraftUndoDto,
  ) {
    const undone = await this.drafts.undo(
      userId,
      planId,
      id,
      input.revision,
      input.workoutIds,
    );
    return this.autoReviewIfEditing(userId, planId, undone);
  }
  @Post(':id/resume') async resume(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
    @Param('id') id: string,
    @Body() input: DraftRevisionDto,
  ) {
    const resumed = await this.drafts.resume(
      userId,
      planId,
      id,
      input.revision,
    );
    return this.autoReviewIfEditing(userId, planId, resumed);
  }
  @Post(':id/review') review(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
    @Param('id') id: string,
    @Body() input: DraftRevisionDto,
  ) {
    return this.drafts.review(userId, planId, id, input.revision);
  }
  @Post(':id/confirm') confirm(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
    @Param('id') id: string,
    @Body() input: DraftConfirmDto,
  ) {
    return this.drafts.confirm(
      userId,
      planId,
      id,
      input.revision,
      input.conflictAcknowledgement,
      input.pendingProposalIds,
    );
  }
  @Delete(':id') discard(
    @CurrentUserId() userId: string,
    @Param('planId') planId: string,
    @Param('id') id: string,
    @Body() input: DraftRevisionDto,
  ) {
    return this.drafts.discard(userId, planId, id, input.revision);
  }
}

@Controller('calendar-working-drafts')
@UseGuards(OAuthHybridAuthGuard)
export class CalendarWorkingDraftListController {
  constructor(private readonly drafts: PlanCalendarDraftService) {}
  @Get()
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.PLANS_READ)
  list(@CurrentUserId() userId: string) {
    return this.drafts.list(userId);
  }
}

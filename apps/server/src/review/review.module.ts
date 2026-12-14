import { Module } from '@nestjs/common';
import { PrismaModule } from '@/prisma/prisma.module';
import { UsersModule } from '@/api/user/user.module';
import { PlanModule } from '@/api/plan/plan.module';
import { AiModule } from '@/api/ai/ai.module';
import { LoadReadoutModule } from '@/api/activity/load-readout.module';
import { CoachReviewContextService } from './coach-review-context.service';
import { WorkoutModule } from '@/api/workout/workout.module';
import { PMCModule } from '@/training-load/pmc.module';
import { CoachReviewAdjustmentService } from './coach-review-adjustment.service';
import { ReviewModelCallGuard } from './review-model-call-guard';
import { AthleteStateDecisionService } from './athlete-state-decision.service';
import { AthleteStateMemoryDecisionInvalidationService } from './athlete-state-memory-decision-invalidation.service';
import { AthleteStateModule } from '@/athlete-state/athlete-state.module';

/** Keep assessment-driven plan proposals and memory invalidation independent of digests. */
@Module({
  imports: [
    PrismaModule,
    UsersModule,
    PlanModule,
    AiModule,
    LoadReadoutModule,
    WorkoutModule,
    PMCModule,
    AthleteStateModule,
  ],
  providers: [
    CoachReviewContextService,
    CoachReviewAdjustmentService,
    ReviewModelCallGuard,
    AthleteStateDecisionService,
    AthleteStateMemoryDecisionInvalidationService,
  ],
})
export class ReviewModule {}

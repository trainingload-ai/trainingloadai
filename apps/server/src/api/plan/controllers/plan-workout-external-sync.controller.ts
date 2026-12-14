import { Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { OAuthHybridAuthGuard } from '@/oauth/oauth-hybrid-auth.guard';
import { CurrentUserId } from '@/utils/decorators/current-user-id.decorator';
import { PlanWorkoutExternalSyncService } from '../application/plan-workout-external-sync.service';

@Controller('plan-workouts')
@UseGuards(OAuthHybridAuthGuard)
export class PlanWorkoutExternalSyncController {
  constructor(
    private readonly externalSync: PlanWorkoutExternalSyncService,
  ) {}

  @Get(':workoutId/external-sync-status')
  getExternalSyncStatus(
    @CurrentUserId() userId: string,
    @Param('workoutId') workoutId: string,
  ) {
    return this.externalSync.getExternalSyncStatus(userId, workoutId);
  }

  @Post(':workoutId/external-sync/:provider')
  syncWorkoutToProvider(
    @CurrentUserId() userId: string,
    @Param('workoutId') workoutId: string,
    @Param('provider') provider: string,
  ) {
    return this.externalSync.syncWorkoutToProvider(userId, workoutId, provider);
  }
}

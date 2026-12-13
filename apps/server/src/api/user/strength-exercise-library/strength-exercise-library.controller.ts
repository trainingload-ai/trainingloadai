import { Body, Controller, ForbiddenException, Get, Post, Query } from '@nestjs/common';
import { AllowPublicDemo } from '@/public-demo/allow-public-demo.decorator';
import { CurrentPublicDemo, type PublicDemoRequestContext } from '@/public-demo/current-public-demo.decorator';
import { CurrentUserId } from '@/utils/decorators/current-user-id.decorator';
import { PUBLIC_DEMO_CAPABILITIES } from '@shared/public-demo-policy';
import { StrengthExerciseLibraryService } from './strength-exercise-library.service';

@Controller('users/strength-exercises')
export class StrengthExerciseLibraryController {
  constructor(private readonly library: StrengthExerciseLibraryService) {}

  private assertOwner(userId: string, expectedUserId: unknown) {
    if (!expectedUserId || expectedUserId !== userId) throw new ForbiddenException('Exercise library account changed');
  }

  @Get()
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.PROFILE_READ)
  get(
    @CurrentUserId() userId: string,
    @Query('ownerId') ownerId: string,
    @CurrentPublicDemo() publicDemo?: PublicDemoRequestContext | null,
  ) {
    if (!(publicDemo && ownerId === publicDemo.subject)) {
      this.assertOwner(userId, ownerId);
    }
    return this.library.get(userId);
  }

  @Post('sync')
  sync(@CurrentUserId() userId: string, @Body() body: { ownerId?: unknown; operations?: unknown } | null) {
    this.assertOwner(userId, body?.ownerId);
    return this.library.sync(userId, body?.operations);
  }
}

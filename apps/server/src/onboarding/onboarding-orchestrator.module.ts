import { Global, Module } from '@nestjs/common';
import { AthleteMemoryModule } from '@/athlete-memory/athlete-memory.module';
import { CompetitionModule } from '@/api/competition/competition.module';
import { UserQueryModule } from '@/api/user/user-query.module';
import { PrismaModule } from '@/prisma/prisma.module';
import { OnboardingCompletionOrchestrator } from './onboarding-completion-orchestrator.service';

@Global()
@Module({
  imports: [PrismaModule, UserQueryModule, AthleteMemoryModule, CompetitionModule],
  providers: [OnboardingCompletionOrchestrator],
  exports: [OnboardingCompletionOrchestrator],
})
export class OnboardingOrchestratorModule {}

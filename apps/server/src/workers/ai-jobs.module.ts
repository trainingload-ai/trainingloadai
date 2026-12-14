import { Module } from '@nestjs/common';
import { AiModule } from '@/api/ai/ai.module';
import { FitnessAssessmentWorker } from './workers/fitness-assessment.worker';

@Module({
  imports: [AiModule],
  providers: [FitnessAssessmentWorker],
})
export class AiJobsModule {}

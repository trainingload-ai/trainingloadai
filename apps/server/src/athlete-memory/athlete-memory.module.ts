import { Module } from '@nestjs/common';
import { PrismaModule } from '@/prisma/prisma.module';
import { UserQueryModule } from '@/api/user/user-query.module';
import { AiDataConsentModule } from '@/ai-data-consent/ai-data-consent.module';
import { AthleteStateUpdatesModule } from '@/athlete-state/updates/athlete-state-updates.module';
import { ATHLETE_MEMORY_DOCUMENT_STORE } from './application/ports/athlete-memory-document-store';
import { PrismaAthleteMemoryDocumentStore } from './infrastructure/persistence/prisma-athlete-memory-document.store';
import { AthleteMemoryDocumentService } from './application/athlete-memory-document.service';
import { AthleteMemoryQueryService } from './application/athlete-memory-query.service';
import { AmbientMemoryContextService } from './application/ambient-memory-context.service';
import { AthleteMemoryPreferenceService } from './application/athlete-memory-preference.service';
import { AthleteMemoryController } from './presentation/athlete-memory.controller';

@Module({
  imports: [
    AthleteStateUpdatesModule,
    PrismaModule,
    UserQueryModule,
    AiDataConsentModule,
  ],
  controllers: [AthleteMemoryController],
  providers: [
    PrismaAthleteMemoryDocumentStore,
    {
      provide: ATHLETE_MEMORY_DOCUMENT_STORE,
      useExisting: PrismaAthleteMemoryDocumentStore,
    },
    AthleteMemoryDocumentService,
    AthleteMemoryQueryService,
    AmbientMemoryContextService,
    AthleteMemoryPreferenceService,
  ],
  exports: [
    AthleteMemoryDocumentService,
    AthleteMemoryQueryService,
    AthleteMemoryPreferenceService,
  ],
})
export class AthleteMemoryModule {}

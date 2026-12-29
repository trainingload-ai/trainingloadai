import { AthleteStateUpdates } from '@/athlete-state/updates/athlete-state-updates.service';
import { Module } from '@nestjs/common';
import { PrismaModule } from '@/prisma/prisma.module';
import { HealthDataIngestService } from './health-data-ingest.service';
import { HealthSessionAssociationService } from './health-session-association.service';
import { HealthDataRepository } from './persistence/health-data.repository';

/**
 * Minimal domain wiring for historical health projection repair and backfill.
 *
 * This maintenance command only touches PostgreSQL source facts and canonical
 * projections and never reads object storage. Do not import HealthDataModule,
 * which would boot StorageModule and couple DB maintenance to storage adapters.
 */
@Module({
  imports: [PrismaModule],
  providers: [
    HealthDataRepository,
    HealthDataIngestService,
    HealthSessionAssociationService,
    {
      provide: AthleteStateUpdates,
      // Historical link repair and backfill rebuild facts without enqueuing AI.
      useValue: {
        requestUpdate: async () => ({
          status: 'SKIPPED',
          reason: 'MAINTENANCE',
        }),
      },
    },
  ],
  exports: [
    HealthDataRepository,
    HealthDataIngestService,
    HealthSessionAssociationService,
  ],
})
export class RepairHealthDailyLinksModule {}

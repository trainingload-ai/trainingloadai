import { Module } from '@nestjs/common';

import { IntervalsIcuExportService } from '@/api/intervals-icu/intervals-icu-export.service';
import { ExternalProviderIntegrationModule } from '@/integrations/external-provider/external-provider-integration.module';
import { IntervalsIcuIntegrationModule } from '@/integrations/intervals-icu/intervals-icu-integration.module';
import { PrismaModule } from '@/prisma/prisma.module';
import { ThirdPartyActivityExportModule } from '@/sync/third-party-activity-export.module';
import { ThirdPartyAutoExportModule } from './third-party-auto-export.module';

/**
 * Public-candidate Intervals.icu worker module.
 * Outbound completed-activity auto-export is disabled globally (inbound-only).
 */
@Module({
  imports: [
    PrismaModule,
    IntervalsIcuIntegrationModule,
    ExternalProviderIntegrationModule,
    ThirdPartyActivityExportModule,
    ThirdPartyAutoExportModule,
  ],
  providers: [IntervalsIcuExportService],
})
export class IntervalsJobsModule {}

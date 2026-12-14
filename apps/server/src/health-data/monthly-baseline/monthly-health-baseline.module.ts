import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { UserQueryModule } from '@/api/user/user-query.module';
import { HealthDataModule } from '@/health-data/health-data.module';
import { NotificationDomainModule } from '@/notification/notification-domain.module';
import { PrismaModule } from '@/prisma/prisma.module';
import { TimezoneModule } from '@/timezone/timezone.module';
import { MonthlyHealthBaselineSchedulerService } from './monthly-health-baseline.scheduler';
import { MonthlyHealthBaselineService } from './monthly-health-baseline.service';

/**
 * Monthly health baseline auto-calibration module (RESTING_HR & WEIGHT).
 * Imported by AppModule so both Self-host and Managed deployments register it.
 */
@Module({
  imports: [
    PrismaModule,
    HealthDataModule,
    UserQueryModule,
    TimezoneModule,
    NotificationDomainModule,
    // ScheduleModule.forRoot() is initialized once by the deployment root.
    ScheduleModule,
  ],
  providers: [
    MonthlyHealthBaselineService,
    MonthlyHealthBaselineSchedulerService,
  ],
  exports: [
    MonthlyHealthBaselineService,
    MonthlyHealthBaselineSchedulerService,
  ],
})
export class MonthlyHealthBaselineModule {}

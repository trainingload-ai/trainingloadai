import { SessionOnly } from '@/oauth/session-only.decorator';
import { HealthObservationService } from './health-observation.service';
import {
  Controller,
  DefaultValuePipe,
  Get,
  ParseIntPipe,
  Query,
  Body,
  Param,
  Patch,
} from '@nestjs/common';
import { IsIn, IsString, Matches } from 'class-validator';
import type { SleepRole } from '@shared/health-sleep';
import { SleepClassificationService } from './sleep/sleep-classification.service';
import { CurrentUserId } from '@/utils/decorators/current-user-id.decorator';
import { HealthDataQueryService } from './health-data-query.service';
import type { HealthIntradayMetricKey } from './health-data-query.service';
import { AllowPublicDemo } from '@/public-demo/allow-public-demo.decorator';
import { PUBLIC_DEMO_CAPABILITIES } from '@shared/public-demo-policy';

class SleepRoleCorrection {
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  revision: string;

  @IsIn(['MAIN', 'NAP', 'UNKNOWN', null])
  role: SleepRole | null;
}

/** Authenticated Health projections and revision-scoped sleep corrections. */
@Controller('health-data')
export class HealthDataController {
  constructor(
    private readonly healthDataQuery: HealthDataQueryService,
    private readonly observations: HealthObservationService,
    private readonly sleep: SleepClassificationService,
  ) {}

  @Patch('sleep/:sourceId/role')
  @SessionOnly()
  correctSleepRole(
    @CurrentUserId() userId: string,
    @Param('sourceId') sourceId: string,
    @Body() body: SleepRoleCorrection,
  ) {
    return this.sleep.correctRole(userId, sourceId, body.revision, body.role);
  }

  /** 返回有界的每日概览；服务层会限制请求范围。 */
  @Get('overview')
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.TRAINING_READ)
  overview(
    @CurrentUserId() userId: string,
    @Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number,
    @Query('endDate') endDate?: string,
  ) {
    return this.healthDataQuery.getOverview(userId, days, endDate);
  }

  /** 返回某个指标键对应的已选 provider 有效日内序列。 */
  @Get('intraday')
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.TRAINING_READ)
  intraday(
    @CurrentUserId() userId: string,
    @Query('key') key: HealthIntradayMetricKey,
    @Query('endDate') endDate?: string,
    @Query('hrvType') hrvType?: string,
  ) {
    return this.healthDataQuery.getIntraday(userId, key, endDate, hrvType);
  }
  /** Return merged daily body weight history from health facts and user body metrics. */
  @Get('body-weight')
  @AllowPublicDemo(PUBLIC_DEMO_CAPABILITIES.TRAINING_READ)
  bodyWeight(
    @CurrentUserId() userId: string,
    @Query('days', new DefaultValuePipe(365), ParseIntPipe) days: number,
    @Query('endDate') endDate?: string,
  ) {
    return this.healthDataQuery.getBodyWeightHistory(userId, days, endDate);
  }

  @Get('observations')
  @SessionOnly()
  observationsOverview(
    @CurrentUserId() userId: string,
    @Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number,
    @Query('endDate') endDate?: string,
  ) {
    return this.observations.overview(userId, days, endDate);
  }
}

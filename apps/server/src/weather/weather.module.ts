import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AiDataConsentModule } from '@/ai-data-consent/ai-data-consent.module';
import { UserQueryModule } from '@/api/user/user-query.module';
import { PrismaModule } from '@/prisma/prisma.module';
import { SensorDataModule } from '@/sensor/sensor-data.module';
import { ActivityWeatherService } from './activity-weather.service';
import {
  WEATHER_PROVIDER,
  createDeploymentWeatherProvider,
} from './providers/weather-provider';
import { UserLocationActivityListener } from './user-location-activity.listener';
import { UserLocationContextService } from './user-location-context.service';
import { WeatherContextService } from './weather-context.service';
import { WeatherImpactDeriver } from './weather-impact.deriver';

@Module({
  imports: [
    PrismaModule,
    SensorDataModule,
    AiDataConsentModule,
    UserQueryModule,
  ],
  providers: [
    WeatherImpactDeriver,
    WeatherContextService,
    ActivityWeatherService,
    UserLocationContextService,
    UserLocationActivityListener,
    {
      provide: WEATHER_PROVIDER,
      useFactory: createDeploymentWeatherProvider,
      inject: [ConfigService],
    },
  ],
  exports: [
    WeatherContextService,
    ActivityWeatherService,
    UserLocationContextService,
  ],
})
export class WeatherModule {}

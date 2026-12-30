import {
  type DynamicModule,
  Module,
  type ModuleMetadata,
  type Provider,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ActivityModule } from '@/api/activity/activity.module';
import { CompetitionModule } from '@/api/competition/competition.module';
import { IntervalsIcuModule } from '@/api/intervals-icu/intervals-icu.module';
import { PaceModule } from '@/api/pace/pace.module';
import { PlanModule } from '@/api/plan/plan.module';
import { UsersModule } from '@/api/user/user.module';
import { WorkoutModule } from '@/api/workout/workout.module';
import { AthleteMemoryModule } from '@/athlete-memory/athlete-memory.module';
import { HealthDataModule } from '@/health-data/health-data.module';
import { ExternalProviderIntegrationModule } from '@/integrations/external-provider/external-provider-integration.module';
import { OAuthModule } from '@/oauth/oauth.module';
import { PrismaModule } from '@/prisma/prisma.module';
import { PrismaService } from '@/prisma/prisma.service';
import { SensorDataModule } from '@/sensor/sensor-data.module';
import { SportCatalogModule } from '@/sports/sport-catalog.module';
import { StorageModule } from '@/storage/storage.module';
import { TrainingInsightModule } from '@/training-insights/training-insight.module';
import { ActivityWindowStatsService } from './activity/activity-window-stats.service';
import { TrainingAnalysisService } from './analysis/training-analysis.service';
import { AgentBearerAuthService } from './auth/agent-bearer-auth.service';
import { McpAccessTokenController } from './auth/mcp-access-token.controller';
import { McpAccessTokenService } from './auth/mcp-access-token.service';
import { McpAuditLogController } from './auth/mcp-audit-log.controller';
import {
  InMemoryCapabilityAdmissionStore,
  PostgresCapabilityAdmissionStore,
  isPGliteDialect,
} from './capability-admission.store';
import { CapabilityAuditService } from './capability-audit.service';
import { CapabilityCatalogService } from './capability-catalog.service';
import { CapabilityExecutorService } from './capability-executor.service';
import { CapabilityGuardService } from './capability-guard.service';
import { CapabilityObservabilityService } from './capability-observability.service';
import { CapabilityPolicyService } from './capability-policy.service';
import { CapabilityRegistryService } from './capability-registry.service';
import { CapabilityResultService } from './capability-result.service';
import { CapabilitySanitizerService } from './capability-sanitizer.service';
import { CalendarChangesService } from './changes/calendar-changes.service';
import { DeliveryChangesService } from './changes/delivery-changes.service';
import { DeliveryExecutionService } from './changes/delivery-execution.service';
import { MemoryChangesController } from './changes/memory-changes.controller';
import { MemoryChangesService } from './changes/memory-changes.service';
import { TrainingContextService } from './context/training-context.service';
import { CoreWorkoutDeliveryPolicyService } from './delivery/core-workout-delivery-policy.service';
import { DefaultDeliveryKillSwitchService } from './delivery/delivery-kill-switch';
import { McpCursorService } from './mcp-cursor.service';
import { McpServerService } from './mcp-server.service';
import { McpController } from './mcp.controller';
import { PlanSyncCapabilityProvider } from './plan-sync/plan-sync-capability.provider';
import { PlanSyncPlatformRegistry } from './plan-sync/plan-sync-platform.registry';
import { PlanSyncService } from './plan-sync/plan-sync.service';
import {
  CAPABILITY_ADMISSION_STORE,
  DELIVERY_KILL_SWITCH_PORT,
  MCP_WORKOUT_DELIVERY_POLICY,
} from './ports/agent-capabilities-extensions.port';
import {
  MCP_ANALYTICS_PORT,
  NOOP_MCP_ANALYTICS_PORT,
} from './ports/mcp-analytics.port';
import { PreviewConversion } from './preview/conversion';
import { WorkoutPreviewService } from './preview/workout-preview.service';
import { ActivityCapabilityProvider } from './providers/activity-capability.provider';
import { AthleteMemoryCapabilityProvider } from './providers/athlete-memory-capability.provider';
import { BridgeGuideCapabilityProvider } from './providers/bridge-guide-capability.provider';
import { CompetitionCapabilityProvider } from './providers/competition-capability.provider';
import { FitnessCapabilityProvider } from './providers/fitness-capability.provider';
import { HealthCapabilityProvider } from './providers/health-capability.provider';
import { IntegrationCapabilityProvider } from './providers/integration-capability.provider';
import { PlanCapabilityProvider } from './providers/plan-capability.provider';
import { ProfileCapabilityProvider } from './providers/profile-capability.provider';
import { TrainingAnalysisCapabilityProvider } from './providers/training-analysis-capability.provider';
import { TrainingCapabilityProvider } from './providers/training-capability.provider';
import { UpdatesCapabilityProvider } from './providers/updates-capability.provider';
import { AgentUpdatesQueryService } from './updates/agent-updates-query.service';

export type AgentCapabilitiesCoreModuleOptions = {
  imports?: ModuleMetadata['imports'];
  controllers?: ModuleMetadata['controllers'];
  providers?: Provider[];
  exports?: ModuleMetadata['exports'];
  /** Set true when the caller provides its own `MCP_WORKOUT_DELIVERY_POLICY` token. */
  overrideDeliveryPolicy?: boolean;
  /** Set true when the caller provides its own `DELIVERY_KILL_SWITCH_PORT` token. */
  overrideKillSwitch?: boolean;
  /** Set true when the caller provides its own `CAPABILITY_ADMISSION_STORE` token. */
  overrideAdmissionStore?: boolean;
  /** Set true when the caller provides its own `MCP_ANALYTICS_PORT` token. */
  overrideMcpAnalytics?: boolean;
};

const CORE_IMPORTS: NonNullable<ModuleMetadata['imports']> = [
  ConfigModule,
  AthleteMemoryModule,
  PrismaModule,
  OAuthModule,
  UsersModule,
  ActivityModule,
  PaceModule,
  TrainingInsightModule,
  HealthDataModule,
  PlanModule,
  WorkoutModule,
  CompetitionModule,
  ExternalProviderIntegrationModule,
  SportCatalogModule,
  SensorDataModule,
  StorageModule,
  IntervalsIcuModule,
];

const CORE_CONTROLLERS: NonNullable<ModuleMetadata['controllers']> = [
  MemoryChangesController,
  McpController,
  McpAccessTokenController,
  McpAuditLogController,
];

const CORE_PROVIDERS: Provider[] = [
  CoreWorkoutDeliveryPolicyService,
  DefaultDeliveryKillSwitchService,
  MemoryChangesService,
  CalendarChangesService,
  DeliveryExecutionService,
  DeliveryChangesService,
  ActivityWindowStatsService,
  TrainingContextService,
  WorkoutPreviewService,
  PreviewConversion,
  TrainingAnalysisService,
  ActivityCapabilityProvider,
  BridgeGuideCapabilityProvider,
  CompetitionCapabilityProvider,
  HealthCapabilityProvider,
  PlanCapabilityProvider,
  ProfileCapabilityProvider,
  TrainingCapabilityProvider,
  TrainingAnalysisCapabilityProvider,
  FitnessCapabilityProvider,
  IntegrationCapabilityProvider,
  AgentUpdatesQueryService,
  UpdatesCapabilityProvider,
  AthleteMemoryCapabilityProvider,
  PlanSyncPlatformRegistry,
  PlanSyncService,
  PlanSyncCapabilityProvider,
  McpCursorService,
  CapabilityAuditService,
  CapabilityGuardService,
  CapabilityObservabilityService,
  CapabilityCatalogService,
  CapabilityExecutorService,
  CapabilityPolicyService,
  CapabilityResultService,
  CapabilitySanitizerService,
  CapabilityRegistryService,
  McpAccessTokenService,
  AgentBearerAuthService,
  McpServerService,
];

const CORE_EXPORTS: NonNullable<ModuleMetadata['exports']> = [
  CapabilityCatalogService,
  CapabilityRegistryService,
  CapabilityExecutorService,
  CapabilityAuditService,
  CapabilityPolicyService,
  CapabilityResultService,
  CapabilityGuardService,
  McpAccessTokenService,
  AgentBearerAuthService,
  McpServerService,
  PlanSyncPlatformRegistry,
  PlanSyncService,
  WorkoutPreviewService,
  PreviewConversion,
  MemoryChangesService,
  CalendarChangesService,
  DeliveryChangesService,
  DeliveryExecutionService,
  TrainingContextService,
  TrainingAnalysisService,
  CoreWorkoutDeliveryPolicyService,
  MCP_WORKOUT_DELIVERY_POLICY,
  DELIVERY_KILL_SWITCH_PORT,
  CAPABILITY_ADMISSION_STORE,
  MCP_ANALYTICS_PORT,
];

/**
 * Shared Public Core MCP Kernel module.
 * - Self-host & Desktop import `AgentCapabilitiesCoreModule.forRoot()` directly (PAT auth,
 *   23 tools, 6 resources, 5 prompts, Intervals.icu delivery, PGlite/PG dual admission).
 * - Managed Cloud composes `AgentCapabilitiesCoreModule.forRoot({ ... })` to inject
 *   OAuth 2.1 + Grants, Garmin/Suunto/Wahoo/COROS adapters & compilers, Managed delivery policy,
 *   and Managed controllers (McpGrantsController, McpSummaryController, GptActionsController).
 */
@Module({})
export class AgentCapabilitiesCoreModule {
  static forRoot(
    options: AgentCapabilitiesCoreModuleOptions = {},
  ): DynamicModule {
    const defaultPortProviders: Provider[] = [];

    if (!options.overrideDeliveryPolicy) {
      defaultPortProviders.push({
        provide: MCP_WORKOUT_DELIVERY_POLICY,
        useExisting: CoreWorkoutDeliveryPolicyService,
      });
    }

    if (!options.overrideKillSwitch) {
      defaultPortProviders.push({
        provide: DELIVERY_KILL_SWITCH_PORT,
        useExisting: DefaultDeliveryKillSwitchService,
      });
    }

    if (!options.overrideAdmissionStore) {
      defaultPortProviders.push({
        provide: CAPABILITY_ADMISSION_STORE,
        inject: [PrismaService],
        useFactory: (prisma: PrismaService) =>
          isPGliteDialect()
            ? new InMemoryCapabilityAdmissionStore()
            : new PostgresCapabilityAdmissionStore(prisma),
      });
    }

    if (!options.overrideMcpAnalytics) {
      defaultPortProviders.push({
        provide: MCP_ANALYTICS_PORT,
        useValue: NOOP_MCP_ANALYTICS_PORT,
      });
    }

    return {
      module: AgentCapabilitiesCoreModule,
      imports: [...CORE_IMPORTS, ...(options.imports ?? [])],
      controllers: [...CORE_CONTROLLERS, ...(options.controllers ?? [])],
      providers: [
        ...CORE_PROVIDERS,
        ...defaultPortProviders,
        ...(options.providers ?? []),
      ],
      exports: [...CORE_EXPORTS, ...(options.exports ?? [])],
    };
  }
}

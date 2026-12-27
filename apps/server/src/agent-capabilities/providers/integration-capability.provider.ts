import { Injectable, Optional } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '@/prisma/prisma.service';
import { ExternalProviderStatusQueryService } from '@/integrations/external-provider/external-provider-status-query.service';
import type { ThirdPartyProviderId } from '@shared/third-party-integration';
import { THIRD_PARTY_PROVIDER_IDS } from '@deployment/provider-catalog';
import { MCP_SCOPE } from '@/oauth/oauth-scopes';
import { MCP_BRIDGE_CATALOG_VERSION } from '../mcp-catalog-version';
import {
  buildActivityDataLimitation,
  dataLimitationSchema,
} from '../profile/athlete-readiness-check';
import type {
  AgentCapabilityDefinition,
  AgentCapabilityProvider,
} from '../capability.types';
import {
  PLAN_SYNC_PROVIDERS,
  planSyncPlatformCapabilitiesSchema,
  type PlanSyncPlatformCapabilities,
  type PlanSyncProviderId,
} from '../plan-sync/plan-sync.contract';
import { settingsIntegrationsUrl } from '../plan-sync/plan-sync-error.mapper';
import { PlanSyncService } from '../plan-sync/plan-sync.service';

const provider = z.enum(THIRD_PARTY_PROVIDER_IDS);
const inputSchema = z.object({ provider: provider.optional() }).strict();
const operationState = z.enum([
  'UNSUPPORTED',
  'INTEGRATION_DISABLED',
  'NOT_CONNECTED',
  'MISSING_PERMISSION',
  'MANUAL_AVAILABLE',
  'MANUAL_REQUIRES_CONNECTION',
  'AUTOMATIC_DISABLED',
  'AUTOMATIC_ENABLED',
]);
const outputSchema = z.object({
  asOf: z.string().datetime({ offset: true }),
  catalogVersion: z.string(),
  directionSemantics: z.object({
    import: z.literal('third_party_to_trainingload'),
    export: z.literal('trainingload_to_third_party'),
  }),
  items: z
    .array(
      z.object({
        provider,
        enabled: z.boolean(),
        connected: z.boolean(),
        connectionState: z.enum([
          'NOT_CONNECTED',
          'ACTIVE',
          'INVALID',
          'REVOKED',
        ]),
        operations: z.object({
          completedActivitiesImport: operationState,
          completedActivitiesExport: operationState,
          plannedWorkoutsImport: operationState,
          plannedWorkoutsExport: operationState,
          wellnessImport: operationState,
          athleteProfileImport: operationState,
        }),
        planExport: planSyncPlatformCapabilitiesSchema,
        sync: z.object({
          startedAt: z.string().datetime({ offset: true }).nullable(),
          completedAt: z.string().datetime({ offset: true }).nullable(),
          latestActivityAt: z.string().datetime({ offset: true }).nullable(),
          hasError: z.boolean(),
        }),
        dataLimitation: dataLimitationSchema.nullable().optional(),
      }),
    )
    .max(THIRD_PARTY_PROVIDER_IDS.length),
  garminAutoRollingSync: z
    .object({
      enabled: z.boolean(),
      windowDays: z.number().int().positive(),
      lastSyncedAt: z.string().datetime({ offset: true }).nullable(),
      lastDailySyncedLocalDate: z.string().nullable(),
      blockedReason: z.string().nullable(),
    })
    .optional(),
  appleWatchCompanion: z
    .object({
      paired: z.boolean(),
      deviceCount: z.number().int().nonnegative(),
      lastSeenAt: z.string().datetime({ offset: true }).nullable(),
    })
    .optional(),
});

function unsupportedPlanExport(): PlanSyncPlatformCapabilities {
  return {
    supported: false,
    exportEnabled: false,
    syncMode: 'unsupported',
    supportedSports: [],
    supportedStructureKinds: [],
    maxSteps: null,
    maxBatchSize: null,
    requiredOptions: [],
    missingPermissions: [],
    settingsUrl: settingsIntegrationsUrl(),
  };
}

@Injectable()
export class IntegrationCapabilityProvider implements AgentCapabilityProvider {
  constructor(
    private readonly integrations: ExternalProviderStatusQueryService,
    @Optional() private readonly planSync?: PlanSyncService,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  async describePlatform(userId: string, provider: ThirdPartyProviderId) {
    const [row] = await this.integrations.listForUser(userId, provider);
    if (!row) return null;
    const planExport =
      this.planSync &&
      (PLAN_SYNC_PROVIDERS as readonly string[]).includes(provider)
        ? await this.planSync.describePlatform(
            userId,
            provider as PlanSyncProviderId,
          )
        : this.fallbackPlanExport(provider, row);
    return {
      provider,
      connected: row.connected,
      connectionState: row.connectionState,
      activityImport: row.operations.completedActivities.import.state,
      activityExport: row.operations.completedActivities.export.state,
      workoutImport: row.operations.plannedWorkouts.import.state,
      workoutExport: row.operations.plannedWorkouts.export.state,
      planExport,
    };
  }

  definitions(): AgentCapabilityDefinition[] {
    return [this.integrationStatus()];
  }

  private integrationStatus(): AgentCapabilityDefinition<
    typeof inputSchema,
    typeof outputSchema
  > {
    return {
      name: 'get_integration_status',
      title: 'Get integration status and plan export capabilities',
      description:
        'Read connection status, sync readiness, and planned-workout export capabilities/constraints (supported sports, step limits, required options, sync mode, missing permissions) for third-party platforms without returning credentials or raw error messages.',
      inputSchema,
      outputSchema,
      requiredScopes: [MCP_SCOPE.PROFILE_READ],
      execute: async (context, input) => {
        const [rows, exportCapabilities, extraSync] = await Promise.all([
          this.integrations.listForUser(
            context.userId,
            input.provider as ThirdPartyProviderId | undefined,
          ),
          this.planSync
            ? this.planSync.describeAllPlatforms(context.userId)
            : Promise.resolve(null),
          this.loadCompanionAndRollingStatus(context.userId),
        ]);
        return {
          asOf: new Date().toISOString(),
          catalogVersion: MCP_BRIDGE_CATALOG_VERSION,
          directionSemantics: {
            import: 'third_party_to_trainingload' as const,
            export: 'trainingload_to_third_party' as const,
          },
          items: rows.map((row) => {
            const providerId = row.provider as z.infer<typeof provider>;
            const planExport =
              exportCapabilities &&
              (PLAN_SYNC_PROVIDERS as readonly string[]).includes(providerId)
                ? exportCapabilities[providerId as PlanSyncProviderId]
                : this.fallbackPlanExport(providerId, row);
            return {
              provider: providerId,
              enabled: row.enabled,
              connected: row.connected,
              connectionState: row.connectionState,
              operations: {
                completedActivitiesImport:
                  row.operations.completedActivities.import.state,
                completedActivitiesExport:
                  row.operations.completedActivities.export.state,
                plannedWorkoutsImport:
                  row.operations.plannedWorkouts.import.state,
                plannedWorkoutsExport:
                  row.operations.plannedWorkouts.export.state,
                wellnessImport: row.operations.wellness.import.state,
                athleteProfileImport:
                  row.operations.athleteProfile.import.state,
              },
              planExport,
              sync: {
                startedAt: this.iso(row.sync.startedAt),
                completedAt: this.iso(row.sync.completedAt),
                latestActivityAt: this.iso(row.sync.latestActivityAt),
                hasError: Boolean(row.sync.lastError),
              },
              ...(row.connected && String(providerId) === 'strava'
                ? {
                    dataLimitation: buildActivityDataLimitation({
                      provider: 'STRAVA',
                    }),
                  }
                : {}),
            };
          }),
          ...(extraSync.garminAutoRollingSync
            ? { garminAutoRollingSync: extraSync.garminAutoRollingSync }
            : {}),
          ...(extraSync.appleWatchCompanion
            ? { appleWatchCompanion: extraSync.appleWatchCompanion }
            : {}),
        };
      },
    };
  }

  private fallbackPlanExport(
    providerId: string,
    row: {
      enabled: boolean;
      connected: boolean;
      operations: { plannedWorkouts: { export: { state: string } } };
    },
  ): PlanSyncPlatformCapabilities {
    if (!(PLAN_SYNC_PROVIDERS as readonly string[]).includes(providerId)) {
      return unsupportedPlanExport();
    }
    const exportState = row.operations.plannedWorkouts.export.state;
    const exportEnabled =
      row.enabled &&
      row.connected &&
      (exportState === 'AUTOMATIC_ENABLED' ||
        exportState === 'MANUAL_AVAILABLE');
    const syncMode =
      providerId === 'garmin' ? ('async_queue' as const) : ('sync' as const);
    return {
      supported: row.enabled,
      exportEnabled,
      syncMode: row.enabled ? syncMode : 'unsupported',
      supportedSports:
        providerId === 'hevy' || providerId === 'lyfta' || providerId === 'wger'
          ? ['STRENGTH']
          : providerId === 'wahoo'
            ? ['RUN', 'CYCLING']
            : providerId === 'suunto'
              ? ['RUN', 'CYCLING', 'SWIM']
              : ['RUN', 'CYCLING', 'SWIM', 'STRENGTH'],
      supportedStructureKinds:
        providerId === 'hevy' || providerId === 'lyfta' || providerId === 'wger'
          ? ['STRENGTH']
          : providerId === 'intervals_icu'
            ? ['ENDURANCE', 'STRENGTH', 'FREEFORM']
            : providerId === 'garmin' || providerId === 'coros'
              ? ['ENDURANCE', 'STRENGTH']
              : ['ENDURANCE'],
      maxSteps:
        providerId === 'garmin' ? 100 : providerId === 'suunto' ? 1000 : null,
      maxBatchSize: 30,
      requiredOptions:
        providerId === 'garmin'
          ? ['options.poolLength (required for SWIM)']
          : [],
      missingPermissions:
        exportState === 'MISSING_PERMISSION'
          ? ['planned_workout_export_permission']
          : exportState === 'AUTOMATIC_DISABLED'
            ? ['exportPlannedWorkouts']
            : [],
      settingsUrl: settingsIntegrationsUrl(),
    };
  }

  private async loadCompanionAndRollingStatus(userId: string) {
    if (!this.prisma) {
      return {
        garminAutoRollingSync: undefined,
        appleWatchCompanion: undefined,
      };
    }
    const [garminSyncState, watchDevices] = await Promise.all([
      this.prisma.externalPlanSyncState
        ?.findFirst({
          where: { userId, provider: 'garmin' },
          orderBy: { updatedAt: 'desc' },
          select: {
            lastSyncedAt: true,
            lastDailySyncedLocalDate: true,
            blockedReason: true,
          },
        })
        .catch(() => null),
      (
        this.prisma as unknown as {
          watchDevice?: {
            findMany: (args: {
              where: { userId: string; revokedAt: null };
              orderBy: { lastSeenAt: 'desc' };
              select: { lastSeenAt: true };
            }) => Promise<Array<{ lastSeenAt: Date | null }>>;
          };
        }
      ).watchDevice
        ?.findMany({
          where: { userId, revokedAt: null },
          orderBy: { lastSeenAt: 'desc' },
          select: { lastSeenAt: true },
        })
        .catch(() => null) ?? Promise.resolve(null),
    ]);

    return {
      garminAutoRollingSync: garminSyncState
        ? {
            enabled: !garminSyncState.blockedReason,
            windowDays: 7,
            lastSyncedAt: this.iso(garminSyncState.lastSyncedAt),
            lastDailySyncedLocalDate:
              garminSyncState.lastDailySyncedLocalDate ?? null,
            blockedReason: garminSyncState.blockedReason ?? null,
          }
        : undefined,
      appleWatchCompanion: Array.isArray(watchDevices)
        ? {
            paired: watchDevices.length > 0,
            deviceCount: watchDevices.length,
            lastSeenAt: this.iso(watchDevices[0]?.lastSeenAt ?? null),
          }
        : undefined,
    };
  }

  private iso(value: string | Date | null) {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
}

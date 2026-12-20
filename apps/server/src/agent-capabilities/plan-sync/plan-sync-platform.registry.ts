import { createHash } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { ExternalProviderConnectionService } from '@/integrations/external-provider/external-provider-connection.service';
import { PlanQueryService } from '@/api/plan/application/plan-query.service';
import type { PlanDeliverySnapshot } from '@/api/plan/application/plan-delivery-read.service';
import { UserService } from '@/api/user/user.service';
import { IntervalsIcuPlanSyncService } from '@/api/intervals-icu/intervals-icu-plan-sync.service';
import {
  PLAN_SYNC_PROVIDERS,
  type PlanSyncError,
  type PlanSyncItemResult,
  type PlanSyncPlatformCapabilities,
  type PlanSyncProviderId,
  type PlanSyncWarning,
  type PlanSyncWorkoutInput,
} from './plan-sync.contract';
import {
  buildUserActionRequiredError,
  mapProviderRuntimeError,
  providerDisplayName,
  settingsIntegrationsUrl,
} from './plan-sync-error.mapper';
import {
  PLAN_SYNC_EXTRA_ADAPTERS,
  type PlanSyncExtraAdaptersPort,
} from '../ports/agent-capabilities-extensions.port';

type Compatibility = PlanSyncItemResult['compatibility'];

export type PlanSyncValidationOutcome = {
  compatibility: Compatibility;
  warnings: PlanSyncWarning[];
  error: PlanSyncError | null;
};

export type PlanSyncExecutionOutcome = {
  status: 'synced' | 'queued';
  deliveryId: string | null;
  externalId: string | null;
  compatibility: Compatibility;
  warnings: PlanSyncWarning[];
};

export type PlanSyncWithdrawalOutcome = {
  status: 'deleted' | 'queued' | 'skipped';
  deliveryId: string | null;
};

export type PlanSyncReconcileOutcome = {
  outcome: 'accepted' | 'queued' | 'withdrawn' | 'failed' | 'unknown';
  externalId: string | null;
  providerDeliveryId: string | null;
  error: PlanSyncError | null;
};

/**
 * Derives a deterministic RFC 4122 UUID from an operation key so provider retries
 * reuse the exact same requestId and never create duplicate remote deliveries.
 */
export function deterministicRequestUuid(seed: string): string {
  const bytes = createHash('sha256').update(seed).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export type PlanSyncPlatformAdapter = {
  readonly provider: PlanSyncProviderId;
  describeCapabilities(userId: string): Promise<PlanSyncPlatformCapabilities>;
  checkConnectionReady(userId: string): Promise<PlanSyncError | null>;
  validateWorkout(args: {
    userId: string;
    workoutIndex: number;
    input: PlanSyncWorkoutInput;
    snapshot: PlanDeliverySnapshot;
  }): Promise<PlanSyncValidationOutcome>;
  syncWorkout(args: {
    userId: string;
    workoutId: string;
    workoutIndex: number;
    input: PlanSyncWorkoutInput;
    acceptDegraded: boolean;
    connectionId?: string;
    operationKey?: string;
  }): Promise<PlanSyncExecutionOutcome>;
  withdrawWorkout(args: {
    userId: string;
    workoutId: string;
    connectionId?: string;
    operationKey?: string;
  }): Promise<PlanSyncWithdrawalOutcome>;
  reconcileWorkout?(args: {
    userId: string;
    workoutId: string;
    action: 'SEND' | 'WITHDRAW';
    connectionId?: string;
    deliveryId?: string | null;
  }): Promise<PlanSyncReconcileOutcome>;
  getStatusByWorkout(args: {
    userId: string;
    workoutId: string;
  }): Promise<PlanSyncItemResult | null>;
  getStatusByDelivery?(args: {
    userId: string;
    deliveryId: string;
  }): Promise<PlanSyncItemResult | null>;
};

export function mappingSyncStateToResult(args: {
  provider: PlanSyncProviderId;
  workoutId: string;
  scheduledDate: string | null;
  mapping: {
    syncState: string;
    externalEventId?: string | null;
    lastError?: string | null;
    remoteDeletedAt?: Date | string | null;
  };
  extraErrorMapper?: PlanSyncExtraAdaptersPort['mapProviderError'];
}): PlanSyncItemResult {
  const { provider, workoutId, scheduledDate, mapping, extraErrorMapper } =
    args;
  const state = mapping.syncState.toUpperCase();
  if (state === 'SYNCED') {
    return {
      clientWorkoutKey: null,
      workoutId,
      provider,
      scheduledDate,
      status: 'synced',
      deliveryId: null,
      externalId: mapping.externalEventId ?? null,
      compatibility: 'unknown',
      warnings: [],
      error: null,
    };
  }
  if (
    state === 'LOCAL_DELETED' ||
    state === 'REMOTE_DELETED' ||
    Boolean(mapping.remoteDeletedAt)
  ) {
    return {
      clientWorkoutKey: null,
      workoutId,
      provider,
      scheduledDate,
      status: 'deleted',
      ...(state === 'REMOTE_DELETED' || Boolean(mapping.remoteDeletedAt)
        ? { alreadyAbsent: true }
        : {}),
      deliveryId: null,
      externalId: mapping.externalEventId ?? null,
      compatibility: 'unknown',
      warnings: [],
      error: null,
    };
  }
  if (state === 'FAILED') {
    return {
      clientWorkoutKey: null,
      workoutId,
      provider,
      scheduledDate,
      status: 'failed',
      deliveryId: null,
      externalId: mapping.externalEventId ?? null,
      compatibility: 'unknown',
      warnings: [],
      error: mapProviderRuntimeError(
        provider,
        new Error(mapping.lastError || `${provider.toUpperCase()}_${state}`),
        { workoutId, scheduledDate },
        extraErrorMapper,
      ),
    };
  }
  return {
    clientWorkoutKey: null,
    workoutId,
    provider,
    scheduledDate,
    status: 'queued',
    deliveryId: null,
    externalId: mapping.externalEventId ?? null,
    compatibility: 'unknown',
    warnings: [],
    error: null,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function createUnavailableAdapter(
  provider: PlanSyncProviderId,
): PlanSyncPlatformAdapter {
  const label = providerDisplayName(provider);
  const unavailableError = () =>
    buildUserActionRequiredError({
      code: 'PROVIDER_FEATURE_UNAVAILABLE',
      providerCode: `${provider.toUpperCase()}_UNAVAILABLE`,
      message: `${label} planned workout export is not available in this deployment.`,
      requiredUserSteps: [
        `Use Intervals.icu in local/self-hosted TrainingLoad.ai, or verify ${label} availability in integration settings.`,
      ],
    });
  return {
    provider,
    describeCapabilities: async () => ({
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
    }),
    checkConnectionReady: async () => unavailableError(),
    validateWorkout: async () => ({
      compatibility: 'unsupported',
      warnings: [],
      error: unavailableError(),
    }),
    syncWorkout: async () => {
      throw new Error(`${provider.toUpperCase()}_TRAINING_UNAVAILABLE`);
    },
    withdrawWorkout: async () => {
      throw new Error(`${provider.toUpperCase()}_TRAINING_UNAVAILABLE`);
    },
    getStatusByWorkout: async () => null,
  };
}

@Injectable()
export class PlanSyncPlatformRegistry {
  private readonly adapters = new Map<
    PlanSyncProviderId,
    PlanSyncPlatformAdapter
  >();

  constructor(
    private readonly connections: ExternalProviderConnectionService,
    private readonly planQuery: PlanQueryService,
    private readonly users: UserService,
    private readonly intervalsIcu: IntervalsIcuPlanSyncService,
    @Optional()
    @Inject(PLAN_SYNC_EXTRA_ADAPTERS)
    private readonly extraAdapters?: PlanSyncExtraAdaptersPort,
  ) {
    this.adapters.set('intervals_icu', this.createIntervalsIcuAdapter());
    for (const adapter of this.extraAdapters?.getAdapters() ?? []) {
      this.adapters.set(adapter.provider, adapter);
    }
    for (const provider of PLAN_SYNC_PROVIDERS) {
      if (!this.adapters.has(provider)) {
        this.adapters.set(provider, createUnavailableAdapter(provider));
      }
    }
  }

  get(provider: PlanSyncProviderId): PlanSyncPlatformAdapter {
    const adapter = this.adapters.get(provider);
    if (!adapter) {
      throw new Error(`Unsupported plan sync provider: ${provider}`);
    }
    return adapter;
  }

  providers(): readonly PlanSyncProviderId[] {
    return PLAN_SYNC_PROVIDERS;
  }

  all(): PlanSyncPlatformAdapter[] {
    return PLAN_SYNC_PROVIDERS.map((provider) => this.get(provider));
  }

  mapProviderError(
    provider: PlanSyncProviderId,
    error: unknown,
    context?: {
      workoutIndex?: number;
      workoutId?: string | null;
      scheduledDate?: string | null;
    },
  ): PlanSyncError {
    return mapProviderRuntimeError(
      provider,
      error,
      context,
      this.extraAdapters?.mapProviderError?.bind(this.extraAdapters),
    );
  }

  async describeAll(
    userId: string,
  ): Promise<Record<PlanSyncProviderId, PlanSyncPlatformCapabilities>> {
    const entries = await Promise.all(
      PLAN_SYNC_PROVIDERS.map(async (provider) => [
        provider,
        await this.get(provider).describeCapabilities(userId),
      ]),
    );
    return Object.fromEntries(entries) as Record<
      PlanSyncProviderId,
      PlanSyncPlatformCapabilities
    >;
  }

  async resolveEnabledProviders(
    userId: string,
  ): Promise<PlanSyncProviderId[]> {
    const capabilities = await this.describeAll(userId);
    return PLAN_SYNC_PROVIDERS.filter(
      (provider) =>
        capabilities[provider].supported && capabilities[provider].exportEnabled,
    );
  }

  private createIntervalsIcuAdapter(): PlanSyncPlatformAdapter {
    const isExportEnabled = (metadata: unknown) => {
      const planSync = asRecord(asRecord(metadata).planSync);
      return planSync.exportPlannedWorkouts === true;
    };

    const checkReady = async (
      userId: string,
    ): Promise<PlanSyncError | null> => {
      const connection = await this.connections.findActive(
        userId,
        'intervals_icu',
      );
      if (!connection) {
        return buildUserActionRequiredError({
          code: 'PROVIDER_NOT_CONNECTED',
          providerCode: 'INTERVALS_ICU_NOT_CONNECTED',
          message: 'Intervals.icu is not connected for this account.',
          requiredUserSteps: [
            'Connect Intervals.icu in Trainingload.ai integration settings and enable planned workout export.',
          ],
        });
      }
      if (!isExportEnabled(connection.metadata)) {
        return buildUserActionRequiredError({
          code: 'PROVIDER_EXPORT_PERMISSION_REQUIRED',
          providerCode: 'INTERVALS_ICU_EXPORT_DISABLED',
          message:
            'Intervals.icu planned workout export is turned off for this account.',
          requiredUserSteps: [
            'Open Intervals.icu settings in Trainingload.ai and enable planned workout export.',
          ],
        });
      }
      return null;
    };

    return {
      provider: 'intervals_icu',
      describeCapabilities: async (userId) => {
        const connection = await this.connections.findActive(
          userId,
          'intervals_icu',
        );
        const exportOn = Boolean(
          connection && isExportEnabled(connection.metadata),
        );
        return {
          supported: true,
          exportEnabled: exportOn,
          syncMode: 'sync',
          supportedSports: ['RUN', 'CYCLING', 'SWIM', 'STRENGTH'],
          supportedStructureKinds: ['ENDURANCE', 'STRENGTH', 'FREEFORM'],
          maxSteps: null,
          maxBatchSize: 30,
          requiredOptions: [],
          missingPermissions:
            connection && !exportOn ? ['exportPlannedWorkouts'] : [],
          settingsUrl: settingsIntegrationsUrl(),
        };
      },
      checkConnectionReady: checkReady,
      validateWorkout: async ({ userId }) => {
        const readinessError = await checkReady(userId);
        if (readinessError) {
          return {
            compatibility: 'unknown',
            warnings: [],
            error: readinessError,
          };
        }
        return { compatibility: 'lossless', warnings: [], error: null };
      },
      syncWorkout: async ({ userId, workoutId, input, connectionId }) => {
        const timezone =
          (await this.users.getPreferredTimezone(userId).catch(() => null)) ??
          'UTC';
        await this.intervalsIcu.syncSingleWorkout({
          userId,
          workoutId,
          connectionId,
          weekStart: input.scheduledDate,
          timezone,
        });
        const mapping = await this.planQuery.findMapping({
          where: {
            userId,
            provider: 'intervals_icu',
            planWorkoutId: workoutId,
          },
        });
        if (mapping?.syncState === 'FAILED') {
          throw new Error(mapping.lastError || 'INTERVALS_ICU_SYNC_FAILED');
        }
        return {
          status: 'synced',
          deliveryId: null,
          externalId: mapping?.externalEventId ?? null,
          compatibility: 'lossless',
          warnings: [],
        };
      },
      withdrawWorkout: async ({ userId, workoutId, connectionId }) => {
        const result = await this.intervalsIcu.withdrawSingleWorkout({
          userId,
          workoutId,
          connectionId,
        });
        return {
          status: result.deleted ? 'deleted' : 'skipped',
          deliveryId: null,
        };
      },
      reconcileWorkout: async ({
        userId,
        workoutId,
        action,
        connectionId,
      }) => {
        const probed = await this.intervalsIcu.reconcileSingleWorkoutStatus({
          userId,
          workoutId,
          connectionId,
        });
        if (probed.outcome === 'found') {
          return {
            outcome: action === 'SEND' ? 'accepted' : 'unknown',
            externalId: probed.externalEventId,
            providerDeliveryId: null,
            error: null,
          };
        }
        if (probed.outcome === 'absent') {
          return {
            outcome: action === 'WITHDRAW' ? 'withdrawn' : 'unknown',
            externalId: null,
            providerDeliveryId: null,
            error: null,
          };
        }
        return {
          outcome: 'unknown',
          externalId: probed.externalEventId,
          providerDeliveryId: null,
          error: null,
        };
      },
      getStatusByWorkout: async ({ userId, workoutId }) => {
        const mapping = await this.planQuery.findMapping({
          where: {
            userId,
            provider: 'intervals_icu',
            planWorkoutId: workoutId,
          },
        });
        if (!mapping) return null;
        return mappingSyncStateToResult({
          provider: 'intervals_icu',
          workoutId,
          scheduledDate: null,
          mapping,
          extraErrorMapper: this.extraAdapters?.mapProviderError?.bind(
            this.extraAdapters,
          ),
        });
      },
    };
  }
}

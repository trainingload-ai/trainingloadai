import { createHash } from 'node:crypto';
import { ThirdPartyProvider, type Prisma } from '@prisma/client';
import { externalProviderConnectionDelegate } from '@/integrations/external-provider/persistence/external-provider-connection.repository';
import { planWorkoutExternalMappingDelegate } from '@/api/plan/persistence/plan-db';
import { userSettingDelegate } from '@/api/user/persistence/user-identity.repository';
import type { ConfigService } from '@nestjs/config';
import { isDeliveryProviderPaused as defaultIsProviderPaused } from '../delivery/delivery-kill-switch';
import {
  PLAN_SYNC_PROVIDERS,
  type PlanSyncProviderId,
} from '../plan-sync/plan-sync.contract';
import type {
  DeliveryFactsConnectionRow,
  DeliveryFactsProviderContext,
  DeliveryKillSwitchPort,
  WorkoutConversionExtraCompilersPort,
} from '../ports/agent-capabilities-extensions.port';
import type { PreviewInput } from './contract';

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function defaultProviderContext(
  killSwitch?: DeliveryKillSwitchPort,
): DeliveryFactsProviderContext {
  const isPaused = (provider: string) =>
    typeof killSwitch?.isDeliveryProviderPaused === 'function'
      ? killSwitch.isDeliveryProviderPaused(provider)
      : defaultIsProviderPaused(provider);

  return {
    extraBindingParts: [null],
    resolveRegion: (_provider, connection) => connection.region,
    isAutomaticExportEnabled: (_provider, connection) =>
      asRecord(asRecord(connection.metadata).planSync).exportPlannedWorkouts ===
      true,
    resolveAuthEpoch: (_provider, connection) => {
      const epoch = asRecord(connection.metadata).authEpoch;
      return typeof epoch === 'string' && epoch.length > 0 ? epoch : null;
    },
    resolveBindingEpoch: () => undefined,
    isInFlight: () => false,
    isTrackedWorkout: () => false,
    assessUnavailable: ({
      provider,
      automatic,
      connection,
      blockedReason,
      includeIntervalsWeekWarning,
    }) => {
      const unavailable: string[] = [];
      if (isPaused(provider)) unavailable.push('PROVIDER_PAUSED');
      if (connection.status !== 'ACTIVE') unavailable.push('CONNECTION_INACTIVE');
      if (!connection.externalAthleteId) unavailable.push('ACCOUNT_UNVERIFIED');
      if (blockedReason) unavailable.push('SYNC_BLOCKED');
      if (provider !== 'intervals_icu') {
        unavailable.push('PROVIDER_DISABLED');
      } else {
        if (!automatic) unavailable.push('EXPORT_DISABLED');
        if (includeIntervalsWeekWarning) {
          unavailable.push('WEEK_REPLACEMENT_UNVERIFIED');
        }
      }
      return [...new Set(unavailable)];
    },
  };
}

const FEATURE_GATED_OPTIONAL_PROVIDERS = new Set<PlanSyncProviderId>([
  'hevy',
  'lyfta',
  'wger',
]);

// Only the owner can discover a connection. A provider name never resolves
// to a default account. Even an expired lease cannot prove a request stopped.
export async function deliveryFacts(
  tx: Prisma.TransactionClient,
  userId: string,
  workoutIds: string[],
  config: ConfigService,
  options?: {
    allowIntervalsSingleWorkout?: boolean;
    extraCompilers?: WorkoutConversionExtraCompilersPort;
    killSwitch?: DeliveryKillSwitchPort;
  },
) {
  const isPaused = (provider: string) =>
    typeof options?.killSwitch?.isDeliveryProviderPaused === 'function'
      ? options.killSwitch.isDeliveryProviderPaused(provider)
      : defaultIsProviderPaused(provider);

  const supportedDbProviders = PLAN_SYNC_PROVIDERS.filter(
    (provider): provider is PlanSyncProviderId & ThirdPartyProvider =>
      (Object.values(ThirdPartyProvider) as string[]).includes(provider),
  );

  const allConnections: DeliveryFactsConnectionRow[] =
    await externalProviderConnectionDelegate(tx).findMany({
      where: { userId, provider: { in: supportedDbProviders } },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        provider: true,
        status: true,
        region: true,
        externalAthleteId: true,
        metadata: true,
        updatedAt: true,
        planSyncState: {
          select: {
            userId: true,
            leaseToken: true,
            blockedReason: true,
            nextRetryAt: true,
          },
        },
      },
    });
  const [allMappings, units, providerCtx] = await Promise.all([
    planWorkoutExternalMappingDelegate(tx).findMany({
      where: {
        userId,
        planWorkoutId: { in: workoutIds },
        provider: { in: supportedDbProviders },
      },
      orderBy: { id: 'asc' },
      select: {
        provider: true,
        connectionId: true,
        planWorkoutId: true,
        externalAthleteId: true,
        syncState: true,
        origin: true,
        remoteDeletedAt: true,
        updatedAt: true,
        nextRetryAt: true,
      },
    }),
    userSettingDelegate(tx).findUnique({
      where: { userId_category: { userId, category: 'UNIT_SYSTEM' } },
      select: { value: true },
    }),
    options?.extraCompilers?.loadDeliveryFactsContext
      ? options.extraCompilers.loadDeliveryFactsContext(tx, userId, config)
      : Promise.resolve(defaultProviderContext(options?.killSwitch)),
  ]);

  const disabledOptionalConnectionIds = new Set<string>();
  const disabledOptionalProviders = new Set<PlanSyncProviderId>();
  const connections: DeliveryFactsConnectionRow[] = [];
  for (const row of allConnections) {
    const provider = row.provider as PlanSyncProviderId;
    if (FEATURE_GATED_OPTIONAL_PROVIDERS.has(provider)) {
      const region = providerCtx.resolveRegion(provider, row);
      const automatic = providerCtx.isAutomaticExportEnabled(provider, row);
      const state =
        row.planSyncState?.userId === userId ? row.planSyncState : null;
      const unavailable = providerCtx.assessUnavailable({
        provider,
        region,
        automatic,
        connection: row,
        blockedReason: state?.blockedReason,
        config,
        includeIntervalsWeekWarning: !options?.allowIntervalsSingleWorkout,
      });
      if (unavailable.includes('PROVIDER_DISABLED')) {
        disabledOptionalConnectionIds.add(row.id);
        disabledOptionalProviders.add(provider);
        continue;
      }
    }
    connections.push(row);
  }
  const mappings = allMappings.filter(
    (m) => !disabledOptionalProviders.has(m.provider as PlanSyncProviderId),
  );
  const unitSystem: 'IMPERIAL' | 'METRIC' =
    units?.value?.toUpperCase() === 'IMPERIAL' ? 'IMPERIAL' : 'METRIC';
  // Never expose account identifiers, captured provider text or lease keys.
  const binding = createHash('sha256')
    .update(
      JSON.stringify([
        connections.map((c) => {
          const provider = c.provider as PlanSyncProviderId;
          return [
            c.id,
            c.status,
            providerCtx.resolveRegion(provider, c),
            providerCtx.isAutomaticExportEnabled(provider, c),
            c.updatedAt,
            c.externalAthleteId,
            providerCtx.resolveBindingEpoch(provider, c),
            c.planSyncState?.blockedReason ?? null,
            isPaused(provider),
          ];
        }),
        ...providerCtx.extraBindingParts,
        mappings,
        unitSystem,
      ]),
    )
    .digest('hex');
  const targets = connections.map((c) => {
    const provider = c.provider as PlanSyncProviderId;
    const region = providerCtx.resolveRegion(provider, c);
    const automatic = providerCtx.isAutomaticExportEnabled(provider, c);
    const state = c.planSyncState?.userId === userId ? c.planSyncState : null;
    const inFlight =
      !!state?.leaseToken || providerCtx.isInFlight(provider, c);
    const unavailable = providerCtx.assessUnavailable({
      provider,
      region,
      automatic,
      connection: c,
      blockedReason: state?.blockedReason,
      config,
      includeIntervalsWeekWarning: !options?.allowIntervalsSingleWorkout,
    });
    return {
      provider,
      region,
      automatic,
      inFlight,
      unavailable,
      retry: !!state?.nextRetryAt,
      connection: c,
    };
  });
  return {
    binding,
    unitSystem,
    targetSnapshots: targets.map(({ provider, region, automatic, connection }) => ({
      connectionId: connection.id,
      provider,
      region,
      status: connection.status,
      automatic,
      externalAthleteId: connection.externalAthleteId ?? null,
      authEpoch: providerCtx.resolveAuthEpoch(provider, connection),
    })),
    forEdit(
      workoutId: string | undefined,
      delivery: PreviewInput['delivery'],
    ) {
      const requested =
        delivery?.mode === 'only' ? (delivery.targets ?? []) : [];
      const reasons = new Set<string>();
      const existing = mappings.filter(
        (m) =>
          m.planWorkoutId === workoutId &&
          !m.remoteDeletedAt &&
          m.syncState !== 'REMOTE_DELETED',
      );
      if (requested.some((id) => disabledOptionalConnectionIds.has(id))) {
        reasons.add('INTEGRATION_DISABLED');
      }
      if (
        requested.some(
          (id) =>
            !disabledOptionalConnectionIds.has(id) &&
            !targets.some((t) => t.connection.id === id),
        )
      ) {
        reasons.add('TARGET_NOT_FOUND');
      }
      if (new Set(requested).size !== requested.length) {
        reasons.add('AMBIGUOUS_TARGET');
      }
      const targetsResolved = reasons.size === 0;
      if (
        existing.some(
          (m) =>
            !targets.some(
              (t) => t.connection.id === m.connectionId && t.provider === m.provider,
            ),
        )
      ) {
        reasons.add('ORPHANED_MAPPING');
      }
      const platforms = targets.map(
        ({
          provider,
          connection: c,
          automatic,
          region,
          inFlight,
          retry,
          unavailable,
        }) => {
          const selected = targetsResolved && requested.includes(c.id);
          const mapping = existing.find(
            (m) => m.connectionId === c.id && m.provider === provider,
          );
          const tracked = providerCtx.isTrackedWorkout(provider, c, workoutId);
          const mapped = !!(mapping || tracked);
          const problems = selected ? [...unavailable] : [];
          if (
            mapping?.externalAthleteId &&
            mapping.externalAthleteId !== c.externalAthleteId
          ) {
            problems.push('ACCOUNT_CHANGED');
          }
          if ((mapping && !mapping.externalAthleteId) || (tracked && !mapping)) {
            problems.push('MAPPING_ACCOUNT_UNVERIFIED');
          }
          if (mapped && c.status !== 'ACTIVE') {
            problems.push('MAPPING_DISCONNECTED');
          }
          if (mapping?.origin === 'REMOTE') problems.push('REMOTE_OWNED');
          if (
            mapping &&
            ['CONFLICT', 'REMOTE_CHANGED', 'FAILED'].includes(mapping.syncState)
          ) {
            problems.push('REMOTE_CONFLICT');
          }
          if (inFlight) problems.push('AUTO_EXPORT_CONFLICT');
          if (mapping?.nextRetryAt || retry) problems.push('RETRY_PENDING');

          return {
            provider,
            targetId: c.id,
            region,
            selected,
            automatic,
            mapped,
            inFlight,
            status: c.status === 'ACTIVE' ? 'active' : 'inactive',
            impact: selected
              ? 'requested'
              : mapped
                ? 'must_preserve'
                : automatic
                  ? 'must_suppress'
                  : 'none',
            blockers: [...new Set(problems)],
          };
        },
      );
      return { reasons: [...reasons], platforms };
    },
  };
}

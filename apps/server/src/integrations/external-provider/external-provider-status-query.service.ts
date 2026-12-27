import { Inject, Injectable, Optional } from '@nestjs/common';
import { BodyMetricType, type ThirdPartyProvider } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import {
  type ThirdPartyCapabilities,
  type ThirdPartyCapabilityMode,
  type ThirdPartyConnectionState,
  type ThirdPartyProviderId,
  type ThirdPartySettings,
  type ThirdPartySyncState,
} from '@shared/third-party-integration';
import {
  THIRD_PARTY_CAPABILITIES,
  THIRD_PARTY_PROVIDER_IDS,
} from '@deployment/provider-catalog';
import {
  calendarDateInTimezone,
  normalizeIanaTimezone,
} from '@/timezone/athlete-timezone';
import { canonicalConnectionStatus } from './external-provider-contract';
import { ExternalProviderConnectionService } from './external-provider-connection.service';
import {
  EXTERNAL_PROVIDER_CAPABILITY_RESOLVER,
  type ExternalProviderCapabilityResolver,
} from './external-provider-capability-resolver.port';
import {
  EXTERNAL_PROVIDER_STATUS_EXTENSION,
  type ExternalProviderStatusExtension,
} from './external-provider-status-extension.port';

export const DEFAULT_PLAN_SYNC_ROLLING_WINDOW_DAYS = 7;
const SAFE_REASON_CODE_RE = /^[A-Z][A-Z0-9_]{1,63}$/;

export type ThirdPartyOperationState =
  | 'UNSUPPORTED'
  | 'INTEGRATION_DISABLED'
  | 'NOT_CONNECTED'
  | 'MISSING_PERMISSION'
  | 'MANUAL_AVAILABLE'
  | 'MANUAL_REQUIRES_CONNECTION'
  | 'AUTOMATIC_DISABLED'
  | 'AUTOMATIC_ENABLED';

export type ThirdPartyOperationAvailability = {
  productMode: ThirdPartyCapabilityMode;
  effectiveMode: ThirdPartyCapabilityMode;
  requiresConnection: boolean;
  state: ThirdPartyOperationState;
};

export type ExternalPlanSyncSummarySnapshot = {
  rollingWindowDays: number;
  windowStartDate: string;
  windowEndDate: string;
  syncedCount: number;
  losslessCount: number;
  degradedCount: number;
  degradedReasonCodes: string[];
  outOfWindowPlannedCount: number;
  nextOutOfWindowDate: string | null;
  skippedUnsupportedCount: number;
  failedCount: number;
  blockedReason: string | null;
  lastDailySyncedLocalDate: string | null;
  lastSyncedAt: string | null;
  lastErrorCode: string | null;
};

export type ExternalProviderStatusSnapshot = {
  provider: ThirdPartyProviderId;
  enabled: boolean;
  connected: boolean;
  connectionState: ThirdPartyConnectionState;
  productCapabilities: ThirdPartyCapabilities;
  effectiveCapabilities: ThirdPartyCapabilities;
  settings: ThirdPartySettings;
  operations: {
    completedActivities: {
      import: ThirdPartyOperationAvailability;
      export: ThirdPartyOperationAvailability;
    };
    plannedWorkouts: {
      import: ThirdPartyOperationAvailability;
      export: ThirdPartyOperationAvailability;
    };
    wellness: {
      import: ThirdPartyOperationAvailability;
      export: ThirdPartyOperationAvailability;
    };
    athleteProfile: {
      import: ThirdPartyOperationAvailability;
      export: ThirdPartyOperationAvailability;
    };
  };
  sync: ThirdPartySyncState;
  planSyncSummary?: ExternalPlanSyncSummarySnapshot;
};

function addCalendarDaysUtc(ymd: string, days: number): string {
  const date = new Date(`${ymd}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function resolveConnectionWindowDays(metadata: unknown): number {
  const planSync = asRecord(asRecord(metadata)?.planSync);
  const raw = planSync?.windowDays;
  if (
    typeof raw === 'number' &&
    Number.isInteger(raw) &&
    raw > 0 &&
    raw <= 90
  ) {
    return raw;
  }
  return DEFAULT_PLAN_SYNC_ROLLING_WINDOW_DAYS;
}

function isChinaRegionConnection(
  connection: { region?: string | null; metadata?: unknown } | null,
): boolean {
  if (!connection) return false;
  if (
    typeof connection.region === 'string' &&
    connection.region.trim().toLowerCase() === 'china'
  ) {
    return true;
  }
  const metaRegion = asRecord(connection.metadata)?.region;
  return (
    typeof metaRegion === 'string' &&
    metaRegion.trim().toLowerCase() === 'china'
  );
}

function sanitizeReasonCodes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const normalized = item.trim().toUpperCase();
    if (SAFE_REASON_CODE_RE.test(normalized)) {
      seen.add(normalized);
    }
  }
  return [...seen].sort();
}

function mergeResolvedProductCapabilities(
  product: ThirdPartyCapabilities,
  effective: ThirdPartyCapabilities,
): ThirdPartyCapabilities {
  const elevate = (
    productMode: ThirdPartyCapabilityMode,
    effectiveMode: ThirdPartyCapabilityMode,
  ): ThirdPartyCapabilityMode => {
    if (productMode === 'UNSUPPORTED' && effectiveMode !== 'UNSUPPORTED') {
      return effectiveMode;
    }
    if (productMode === 'MANUAL' && effectiveMode === 'AUTOMATIC') {
      return 'AUTOMATIC';
    }
    return productMode;
  };
  return {
    completedActivities: {
      import: elevate(
        product.completedActivities.import,
        effective.completedActivities.import,
      ),
      export: elevate(
        product.completedActivities.export,
        effective.completedActivities.export,
      ),
    },
    plannedWorkouts: {
      import: elevate(
        product.plannedWorkouts.import,
        effective.plannedWorkouts.import,
      ),
      export: elevate(
        product.plannedWorkouts.export,
        effective.plannedWorkouts.export,
      ),
    },
    wellness: {
      import: elevate(product.wellness.import, effective.wellness.import),
      export: elevate(product.wellness.export, effective.wellness.export),
    },
    athleteProfile: {
      import: elevate(
        product.athleteProfile.import,
        effective.athleteProfile.import,
      ),
      export: elevate(
        product.athleteProfile.export,
        effective.athleteProfile.export,
      ),
    },
  };
}

function operationAvailability(args: {
  productMode: ThirdPartyCapabilityMode;
  effectiveMode: ThirdPartyCapabilityMode;
  enabled: boolean;
  connected: boolean;
  automaticSetting: boolean;
  requiresConnection: boolean;
  regionUnsupported?: boolean;
}): ThirdPartyOperationAvailability {
  // Never let a static catalog `UNSUPPORTED` or `MANUAL` mask a capability that
  // the runtime capability resolver explicitly elevated (e.g. Garmin Connect
  // International enabling AUTOMATIC planned workout export or wellness import).
  const resolvedProductMode: ThirdPartyCapabilityMode =
    args.productMode === 'UNSUPPORTED' && args.effectiveMode !== 'UNSUPPORTED'
      ? args.effectiveMode
      : args.productMode === 'MANUAL' && args.effectiveMode === 'AUTOMATIC'
        ? 'AUTOMATIC'
        : args.productMode;
  const { effectiveMode } = args;
  let state: ThirdPartyOperationState;
  if (resolvedProductMode === 'UNSUPPORTED') state = 'UNSUPPORTED';
  else if (!args.enabled) state = 'INTEGRATION_DISABLED';
  else if (resolvedProductMode === 'MANUAL' && !args.requiresConnection)
    state = 'MANUAL_AVAILABLE';
  else if (resolvedProductMode === 'MANUAL' && !args.connected)
    state = 'MANUAL_REQUIRES_CONNECTION';
  else if (!args.connected) state = 'NOT_CONNECTED';
  else if (effectiveMode === 'UNSUPPORTED')
    state = args.regionUnsupported ? 'UNSUPPORTED' : 'MISSING_PERMISSION';
  else if (effectiveMode === 'MANUAL') state = 'MANUAL_AVAILABLE';
  else if (args.automaticSetting) state = 'AUTOMATIC_ENABLED';
  else state = 'AUTOMATIC_DISABLED';
  return {
    productMode: resolvedProductMode,
    effectiveMode,
    requiresConnection: args.requiresConnection,
    state,
  };
}

function operationRequiresConnection(
  provider: ThirdPartyProviderId,
  group: keyof ThirdPartyCapabilities,
  direction: 'import' | 'export',
  extension?: ExternalProviderStatusExtension,
) {
  return (
    extension?.operationRequiresConnection({ provider, group, direction }) ??
    true
  );
}

function operationsSnapshot(args: {
  provider: ThirdPartyProviderId;
  product: ThirdPartyCapabilities;
  effective: ThirdPartyCapabilities;
  enabled: boolean;
  connected: boolean;
  settings: ThirdPartySettings;
  extension?: ExternalProviderStatusExtension;
  plannedExportRegionUnsupported?: boolean;
}): ExternalProviderStatusSnapshot['operations'] {
  const operation = (
    group: keyof ThirdPartyCapabilities,
    direction: 'import' | 'export',
    automaticSetting: boolean,
    regionUnsupported = false,
  ) =>
    operationAvailability({
      productMode: args.product[group][direction],
      effectiveMode: args.effective[group][direction],
      enabled: args.enabled,
      connected: args.connected,
      automaticSetting,
      requiresConnection: operationRequiresConnection(
        args.provider,
        group,
        direction,
        args.extension,
      ),
      regionUnsupported,
    });

  return {
    completedActivities: {
      import: operation(
        'completedActivities',
        'import',
        args.settings.importActivitiesAutomatically,
      ),
      export: operation(
        'completedActivities',
        'export',
        args.settings.exportActivitiesAutomatically,
      ),
    },
    plannedWorkouts: {
      import: operation(
        'plannedWorkouts',
        'import',
        args.settings.importPlannedWorkouts,
      ),
      export: operation(
        'plannedWorkouts',
        'export',
        args.settings.exportPlannedWorkouts,
        args.plannedExportRegionUnsupported === true,
      ),
    },
    wellness: {
      import: operation('wellness', 'import', args.settings.importWellness),
      export: operation('wellness', 'export', args.settings.exportWellness),
    },
    athleteProfile: {
      import: operation(
        'athleteProfile',
        'import',
        args.settings.importAthleteProfile,
      ),
      export: operation(
        'athleteProfile',
        'export',
        args.settings.exportAthleteProfile,
      ),
    },
  };
}

@Injectable()
export class ExternalProviderStatusQueryService {
  constructor(
    private readonly connections: ExternalProviderConnectionService,
    @Optional()
    @Inject(EXTERNAL_PROVIDER_CAPABILITY_RESOLVER)
    private readonly capabilityResolver?: ExternalProviderCapabilityResolver,
    @Optional()
    @Inject(EXTERNAL_PROVIDER_STATUS_EXTENSION)
    private readonly statusExtension?: ExternalProviderStatusExtension,
    @Optional()
    private readonly prisma?: PrismaService,
  ) {}

  private pickPrimaryConnection<
    T extends {
      provider: ThirdPartyProvider;
      status?: string;
      region?: string;
    },
  >(rows: T[]) {
    const byProvider = new Map<ThirdPartyProvider, T>();
    const rank = (row: T) => {
      const statusScore =
        row.status === 'ACTIVE' ? 3 : row.status === 'INVALID' ? 2 : 1;
      const regionScore =
        row.region === 'international' || row.region === '' ? 2 : 1;
      return statusScore * 10 + regionScore;
    };
    for (const row of rows) {
      const current = byProvider.get(row.provider);
      if (!current || rank(row) > rank(current)) {
        byProvider.set(row.provider, row);
      }
    }
    return byProvider;
  }

  private async resolveAthleteLocalToday(
    userId: string,
    now: Date,
  ): Promise<string> {
    let timezone: string | null = null;
    if (typeof this.prisma?.userBodyMetric?.findFirst === 'function') {
      const row = await this.prisma.userBodyMetric
        .findFirst({
          where: { userId, type: BodyMetricType.TIMEZONE },
          orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
          select: { value: true },
        })
        .catch(() => null);
      timezone = normalizeIanaTimezone(row?.value);
    }
    return calendarDateInTimezone(now, timezone ?? 'UTC');
  }

  private async loadOutOfWindowPlannedStats(
    userId: string,
    windowEndExclusiveByDays: Map<number, string>,
  ): Promise<Map<number, { count: number; nextDate: string | null }>> {
    const result = new Map<
      number,
      { count: number; nextDate: string | null }
    >();
    if (!windowEndExclusiveByDays.size) return result;
    if (typeof this.prisma?.planWorkout?.findMany !== 'function') {
      return result;
    }

    const minWindowEnd = [...windowEndExclusiveByDays.values()].sort()[0]!;
    const rows = await this.prisma.planWorkout
      .findMany({
        where: {
          userId,
          status: 'PLANNED',
          scheduledDate: { gte: new Date(`${minWindowEnd}T00:00:00.000Z`) },
          OR: [{ planId: null }, { plan: { status: 'ACTIVE' } }],
        },
        select: { scheduledDate: true },
        orderBy: [{ scheduledDate: 'asc' }],
      })
      .catch(() => []);

    const ymds = rows
      .map((r) =>
        r.scheduledDate instanceof Date
          ? r.scheduledDate.toISOString().slice(0, 10)
          : null,
      )
      .filter((d): d is string => Boolean(d));

    for (const [windowDays, windowEndExclusive] of windowEndExclusiveByDays) {
      const afterWindow = ymds.filter((ymd) => ymd >= windowEndExclusive);
      result.set(windowDays, {
        count: afterWindow.length,
        nextDate: afterWindow[0] ?? null,
      });
    }
    return result;
  }

  private async loadPlanSyncSummaries(
    userId: string,
    connectionsById: Map<
      string,
      {
        id: string;
        provider: ThirdPartyProvider;
        region?: string;
        metadata?: unknown;
      }
    >,
    now: Date,
  ): Promise<Map<string, ExternalPlanSyncSummarySnapshot>> {
    const summaries = new Map<string, ExternalPlanSyncSummarySnapshot>();
    const connectionIds = [...connectionsById.keys()];
    if (!connectionIds.length || !this.prisma) return summaries;

    const localToday = await this.resolveAthleteLocalToday(userId, now);
    const windowDaysByConn = new Map<string, number>();
    const windowEndExclusiveByDays = new Map<number, string>();
    for (const [id, conn] of connectionsById) {
      const days = resolveConnectionWindowDays(conn.metadata);
      windowDaysByConn.set(id, days);
      if (!windowEndExclusiveByDays.has(days)) {
        windowEndExclusiveByDays.set(
          days,
          addCalendarDaysUtc(localToday, days),
        );
      }
    }

    const [states, mappingRows, outOfWindowByDays] = await Promise.all([
      typeof this.prisma.externalPlanSyncState?.findMany === 'function'
        ? this.prisma.externalPlanSyncState
            .findMany({
              where: { userId, connectionId: { in: connectionIds } },
            })
            .catch(() => [])
        : Promise.resolve([]),
      typeof this.prisma.$queryRawUnsafe === 'function'
        ? this.prisma
            .$queryRawUnsafe<
              Array<{
                connection_id: string;
                sync_state: string;
                delivery_quality: string | null;
                cnt: number | bigint;
                degraded_reason_codes?: string[] | null;
              }>
            >(
              `SELECT
                 m.connection_id,
                 m.sync_state::text AS sync_state,
                 m.delivery_quality,
                 COUNT(DISTINCT m.id)::int AS cnt,
                 COALESCE(
                   ARRAY_REMOVE(
                     ARRAY_AGG(DISTINCT NULLIF(TRIM(w->>'code'), ''))
                       FILTER (WHERE m.delivery_quality = 'DEGRADED'),
                     NULL
                   ),
                   ARRAY[]::text[]
                 ) AS degraded_reason_codes
               FROM t_plan_workout_external_mapping m
               LEFT JOIN LATERAL jsonb_array_elements(
                 CASE
                   WHEN jsonb_typeof(m.metadata->'warnings') = 'array'
                   THEN m.metadata->'warnings'
                   ELSE '[]'::jsonb
                 END
               ) AS w ON TRUE
               WHERE m.user_id = $1
                 AND m.connection_id = ANY($2::text[])
                 AND m.origin = 'LOCAL'::enum_plan_workout_external_origin
                 AND m.remote_deleted_at IS NULL
                 AND m.scheduled_date >= ($3::date - INTERVAL '1 day')
                 AND m.scheduled_date < ($3::date + INTERVAL '8 days')
               GROUP BY m.connection_id, m.sync_state, m.delivery_quality`,
              userId,
              connectionIds,
              localToday,
            )
            .catch(() => [])
        : Promise.resolve([]),
      this.loadOutOfWindowPlannedStats(userId, windowEndExclusiveByDays),
    ]);

    const countsByConn = new Map<
      string,
      {
        syncedCount: number;
        losslessCount: number;
        degradedCount: number;
        degradedReasonCodes: Set<string>;
        skippedUnsupportedCount: number;
        failedCount: number;
      }
    >();
    for (const row of mappingRows) {
      const entry = countsByConn.get(row.connection_id) ?? {
        syncedCount: 0,
        losslessCount: 0,
        degradedCount: 0,
        degradedReasonCodes: new Set<string>(),
        skippedUnsupportedCount: 0,
        failedCount: 0,
      };
      const count = Number(row.cnt) || 0;
      if (row.sync_state === 'SYNCED') {
        entry.syncedCount += count;
        if (row.delivery_quality === 'DEGRADED') {
          entry.degradedCount += count;
          for (const code of sanitizeReasonCodes(row.degraded_reason_codes)) {
            entry.degradedReasonCodes.add(code);
          }
        } else {
          entry.losslessCount += count;
        }
      } else if (row.sync_state === 'SKIPPED_UNSUPPORTED') {
        entry.skippedUnsupportedCount += count;
      } else if (row.sync_state === 'FAILED' || row.sync_state === 'CONFLICT') {
        entry.failedCount += count;
      }
      countsByConn.set(row.connection_id, entry);
    }

    const stateByConn = new Map(states.map((s) => [s.connectionId, s]));
    for (const connectionId of connectionIds) {
      const state = stateByConn.get(connectionId);
      const counts = countsByConn.get(connectionId);
      if (!state && !counts) continue;
      const rollingWindowDays =
        windowDaysByConn.get(connectionId) ??
        DEFAULT_PLAN_SYNC_ROLLING_WINDOW_DAYS;
      const windowEndDate = addCalendarDaysUtc(
        localToday,
        rollingWindowDays - 1,
      );
      const outOfWindow = outOfWindowByDays.get(rollingWindowDays) ?? {
        count: 0,
        nextDate: null,
      };
      summaries.set(connectionId, {
        rollingWindowDays,
        windowStartDate: localToday,
        windowEndDate,
        syncedCount: counts?.syncedCount ?? 0,
        losslessCount: counts?.losslessCount ?? 0,
        degradedCount: counts?.degradedCount ?? 0,
        degradedReasonCodes: counts
          ? [...counts.degradedReasonCodes].sort()
          : [],
        outOfWindowPlannedCount: outOfWindow.count,
        nextOutOfWindowDate: outOfWindow.nextDate,
        skippedUnsupportedCount: counts?.skippedUnsupportedCount ?? 0,
        failedCount: counts?.failedCount ?? 0,
        blockedReason: state?.blockedReason ?? null,
        lastDailySyncedLocalDate: state?.lastDailySyncedLocalDate ?? null,
        lastSyncedAt: state?.lastSyncedAt
          ? state.lastSyncedAt.toISOString()
          : null,
        lastErrorCode: state?.lastErrorCode ?? null,
      });
    }
    return summaries;
  }

  async listForUser(
    userId: string,
    provider?: ThirdPartyProviderId,
    now: Date = new Date(),
  ): Promise<ExternalProviderStatusSnapshot[]> {
    if (
      provider &&
      !(THIRD_PARTY_PROVIDER_IDS as readonly string[]).includes(provider)
    ) {
      return [];
    }
    const providers: ThirdPartyProvider[] = provider
      ? [provider as ThirdPartyProvider]
      : ([...THIRD_PARTY_PROVIDER_IDS] as ThirdPartyProvider[]);
    const [connectionRows, connectionOverrides] = await Promise.all([
      this.connections.model().findMany({
        where: { userId, provider: { in: providers } },
      }),
      this.statusExtension?.loadConnectionOverrides(userId, providers) ??
        Promise.resolve(new Map()),
    ]);

    const connectionByProvider = this.pickPrimaryConnection(connectionRows);
    const connectionsById = new Map<
      string,
      {
        id: string;
        provider: ThirdPartyProvider;
        region?: string;
        metadata?: unknown;
      }
    >();
    for (const row of connectionByProvider.values()) {
      if (typeof row.id === 'string' && row.id.length > 0) {
        connectionsById.set(row.id, row);
      }
    }
    const planSyncSummaries = await this.loadPlanSyncSummaries(
      userId,
      connectionsById,
      now,
    );
    return providers.map((providerId) => {
      const connection = connectionByProvider.get(providerId) ?? null;
      const connectionOverride = connectionOverrides.get(providerId);
      const staticProductCapabilities = THIRD_PARTY_CAPABILITIES[providerId];
      const deploymentProductCapabilities =
        this.capabilityResolver?.resolveProductCapabilities?.({
          provider: providerId,
          productCapabilities: staticProductCapabilities,
        }) ?? staticProductCapabilities;
      const effectiveCapabilities =
        this.capabilityResolver?.resolve({
          provider: providerId,
          connection,
          productCapabilities: deploymentProductCapabilities,
        }) ?? deploymentProductCapabilities;
      const productCapabilities = mergeResolvedProductCapabilities(
        deploymentProductCapabilities,
        effectiveCapabilities,
      );
      const enabled =
        this.statusExtension?.isProviderEnabled(providerId) ?? true;
      const canonical = canonicalConnectionStatus(providerId, connection, {
        enabled,
        ...(connectionOverride?.connected !== undefined
          ? { connected: connectionOverride.connected }
          : {}),
        externalAccountId:
          connection?.externalAthleteId ??
          connectionOverride?.externalAccountId ??
          null,
        capabilities: effectiveCapabilities,
      });
      const connected = canonical.connected && canonical.state === 'ACTIVE';
      const connectionState =
        connected || canonical.state !== 'ACTIVE'
          ? canonical.state
          : 'NOT_CONNECTED';
      const rawPlanSyncSummary = connection?.id
        ? planSyncSummaries.get(connection.id)
        : undefined;
      const plannedExportRegionUnsupported =
        providerId === 'garmin' &&
        (isChinaRegionConnection(connection) ||
          rawPlanSyncSummary?.blockedReason === 'REGION_UNSUPPORTED');
      const planSyncSummary =
        rawPlanSyncSummary &&
        plannedExportRegionUnsupported &&
        !rawPlanSyncSummary.blockedReason
          ? { ...rawPlanSyncSummary, blockedReason: 'REGION_UNSUPPORTED' }
          : rawPlanSyncSummary;

      return {
        provider: providerId,
        enabled,
        connected,
        connectionState,
        productCapabilities,
        effectiveCapabilities,
        settings: canonical.settings,
        operations: operationsSnapshot({
          provider: providerId,
          product: productCapabilities,
          effective: effectiveCapabilities,
          enabled,
          connected,
          settings: canonical.settings,
          extension: this.statusExtension,
          plannedExportRegionUnsupported,
        }),
        sync: canonical.sync,
        ...(planSyncSummary ? { planSyncSummary } : {}),
      };
    });
  }
}

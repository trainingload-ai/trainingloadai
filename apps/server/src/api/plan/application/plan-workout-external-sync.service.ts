import { effectiveTimezoneQuery } from '@/api/user/effective-timezone-query';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  type ExternalProviderConnection,
  type PlanWorkoutExternalMapping,
  type ThirdPartyProvider,
} from '@prisma/client';
import {
  THIRD_PARTY_CAPABILITIES,
  THIRD_PARTY_PROVIDER_IDS,
} from '@deployment/provider-catalog';
import type { ThirdPartyProviderId } from '@shared/third-party-integration';
import { PrismaService } from '@/prisma/prisma.service';
import { UserQueryService } from '@/api/user/user-query.service';
import { ExternalProviderConnectionService } from '@/integrations/external-provider/external-provider-connection.service';
import {
  EXTERNAL_PROVIDER_CAPABILITY_RESOLVER,
  type ExternalProviderCapabilityResolver,
} from '@/integrations/external-provider/external-provider-capability-resolver.port';
import {
  EXTERNAL_PROVIDER_STATUS_EXTENSION,
  type ExternalProviderStatusExtension,
} from '@/integrations/external-provider/external-provider-status-extension.port';
import {
  activityCalendarYmdInZone,
  normalizePlanLinkTimeZone,
} from '../plan-link-calendar.util';
import { PlanWorkoutRepository } from '../persistence/plan-workout.repository';
import { PlanActivityLinkRepository } from '../persistence/plan-activity-link.repository';
import {
  PLAN_WORKOUT_EXTERNAL_SYNC_PROVIDERS,
  PlanWorkoutExternalSyncDispatcher,
  isPlanWorkoutExternalSyncProvider,
  type PlanWorkoutExternalSyncDeliveryQuality,
  type PlanWorkoutExternalSyncItem,
  type PlanWorkoutExternalSyncProvider,
  type PlanWorkoutExternalSyncStatusResponse,
  type PlanWorkoutExternalSyncTriggerResponse,
  type PlanWorkoutExternalSyncWindowEligibility,
  type PlanWorkoutSyncTargetContext,
} from './plan-workout-external-sync-dispatcher.service';
import {
  WORKOUT_DELIVERY_POLICY,
  type WorkoutDeliveryPolicyPort,
} from './workout-delivery-policy.port';
import { workoutOriginCapabilities } from './plan-workout-mutability.policy';

export const EXTERNAL_SYNC_WINDOW_DAYS = 7;
const MAX_LINEAGE_HOPS = 16;

/**
 * Error codes representing permanent platform sport incompatibilities that cannot
 * be resolved by updating athlete settings (zones / pool length) or retrying.
 */
const HARD_UNSUPPORTED_ERROR_CODES = new Set([
  'WAHOO_UNSUPPORTED_SPORT',
  'STRENGTH_WORKOUT_UNSUPPORTED',
  'UNSUPPORTED_SPORT',
  'COROS_UNSUPPORTED_SPORT',
  'GARMIN_UNSUPPORTED_SPORT',
  'SPORT_UNSUPPORTED',
]);

function isHardUnsupportedErrorCode(code: string | null | undefined): boolean {
  if (!code) return false;
  return HARD_UNSUPPORTED_ERROR_CODES.has(code.trim().toUpperCase());
}

type WorkoutRow = {
  id: string;
  userId: string;
  origin?: string | null;
  revision?: number;
  status: string;
  sportType: string;
  sportDefinitionCode: string | null;
  scheduledDate: Date | null;
  movedFromWorkoutId: string | null;
  links?: Array<{ id: string }>;
};

type PlanSyncStateRow = {
  connectionId: string;
  blockedReason: string | null;
  lastErrorCode: string | null;
};

function addCalendarDaysUtc(ymd: string, deltaDays: number): string {
  const [year, month, day] = ymd
    .split('-')
    .map((part) => Number.parseInt(part, 10));
  const date = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return date.toISOString().slice(0, 10);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function formatScheduledDateYmd(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  const text = String(value).trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(text);
  return match ? match[1] : null;
}

function sanitizeErrorMessage(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/Basic\s+[A-Za-z0-9+/=]+/gi, 'Basic [REDACTED]')
    .replace(/(?:access_token|refresh_token|api_key|token|secret)=[^\s&]+/gi, '[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  return cleaned.length > 180 ? `${cleaned.slice(0, 179)}…` : cleaned;
}

function extractFirstWarning(
  metadata: unknown,
): { code: string | null; message: string | null } {
  const meta = asRecord(metadata);
  const warnings = Array.isArray(meta.warnings)
    ? meta.warnings
    : Array.isArray(meta.issues)
      ? meta.issues
      : [];
  for (const raw of warnings) {
    const entry = asRecord(raw);
    const code = typeof entry.code === 'string' && entry.code.trim() ? entry.code.trim() : null;
    const message = sanitizeErrorMessage(entry.message);
    if (code || message) {
      return { code, message };
    }
  }
  return { code: null, message: null };
}

function normalizeExternalAthleteId(
  provider: string,
  value: string | null | undefined,
): string | null {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed) return null;
  if (provider === 'intervals_icu') {
    if (trimmed === '0') return null;
    return trimmed.replace(/^i/, '');
  }
  return trimmed;
}

function extractAdapterFailure(
  result: unknown,
): { errorCode: string; errorMessage: string | null } | null {
  if (!result || typeof result !== 'object') return null;
  const rec = result as Record<string, unknown>;
  const exportRec =
    rec.export && typeof rec.export === 'object'
      ? (rec.export as Record<string, unknown>)
      : null;

  const outcome =
    typeof rec.outcome === 'string' ? rec.outcome.toUpperCase() : null;
  const topFailed = typeof rec.failed === 'number' ? rec.failed : 0;
  const exportFailed =
    exportRec && typeof exportRec.failed === 'number' ? exportRec.failed : 0;
  const failedCount = Math.max(topFailed, exportFailed);
  const okFalse = rec.ok === false;

  if (
    failedCount <= 0 &&
    outcome !== 'PARTIAL_FAILURE' &&
    outcome !== 'FAILED' &&
    !okFalse
  ) {
    return null;
  }

  const rawErrors = Array.isArray(exportRec?.errors)
    ? exportRec.errors
    : Array.isArray(rec.errors)
      ? rec.errors
      : [];
  const firstError =
    rawErrors.length > 0 && typeof rawErrors[0] === 'string'
      ? rawErrors[0]
      : typeof rec.errorMessage === 'string'
        ? rec.errorMessage
        : typeof rec.lastError === 'string'
          ? rec.lastError
          : null;

  const explicitCode =
    typeof rec.errorCode === 'string' && rec.errorCode.trim()
      ? rec.errorCode.trim()
      : null;
  const inferredCode =
    explicitCode ??
    (firstError && /ACCOUNT_MISMATCH/i.test(firstError)
      ? 'ACCOUNT_MISMATCH'
      : firstError && /PAYLOAD_REJECTED/i.test(firstError)
        ? 'PAYLOAD_REJECTED'
        : firstError && /HTTP_5\d\d|503|502|504/i.test(firstError)
          ? 'UPSTREAM_UNAVAILABLE'
          : 'SYNC_FAILED');

  return {
    errorCode: inferredCode,
    errorMessage: sanitizeErrorMessage(firstError),
  };
}

function isUnknownDeliveryMapping(mapping: PlanWorkoutExternalMapping): boolean {
  const meta = asRecord(mapping.metadata);
  const deliveryState = typeof meta.deliveryState === 'string' ? meta.deliveryState : null;
  const lastErrorCode = mapping.lastErrorCode ?? '';
  return (
    deliveryState === 'UNKNOWN' ||
    lastErrorCode === 'DELIVERY_RESULT_UNKNOWN' ||
    lastErrorCode.endsWith('_RESULT_UNKNOWN')
  );
}

function computeWindowEligibility(args: {
  status: string;
  scheduledDateYmd: string | null;
  hasActiveActivityLink: boolean;
  localToday: string;
  windowEndExclusive: string;
}): PlanWorkoutExternalSyncWindowEligibility {
  if (args.status !== 'PLANNED' || args.hasActiveActivityLink || !args.scheduledDateYmd) {
    return 'NOT_PLANNED';
  }
  if (args.scheduledDateYmd < args.localToday) {
    return 'PAST_DATE';
  }
  if (args.scheduledDateYmd >= args.windowEndExclusive) {
    return 'OUT_OF_WINDOW';
  }
  return 'ELIGIBLE';
}

@Injectable()
export class PlanWorkoutExternalSyncService {
  private readonly logger = new Logger(PlanWorkoutExternalSyncService.name);

  constructor(
    private readonly workouts: PlanWorkoutRepository,
    private readonly links: PlanActivityLinkRepository,
    private readonly connections: ExternalProviderConnectionService,
    private readonly dispatcher: PlanWorkoutExternalSyncDispatcher,
    @Optional() private readonly userQuery?: UserQueryService,
    @Optional() private readonly prisma?: PrismaService,
    @Optional()
    @Inject(EXTERNAL_PROVIDER_CAPABILITY_RESOLVER)
    private readonly capabilityResolver?: ExternalProviderCapabilityResolver,
    @Optional()
    @Inject(EXTERNAL_PROVIDER_STATUS_EXTENSION)
    private readonly statusExtension?: ExternalProviderStatusExtension,
    @Optional()
    @Inject(WORKOUT_DELIVERY_POLICY)
    private readonly deliveryPolicy?: WorkoutDeliveryPolicyPort,
  ) {}

  async getExternalSyncStatus(
    userId: string,
    workoutId: string,
    options?: { now?: Date },
  ): Promise<PlanWorkoutExternalSyncStatusResponse> {
    const workout = await this.loadOwnedWorkout(userId, workoutId);
    const timezone = await this.resolveUserTimezone(userId);
    const now = options?.now ?? new Date();
    const localToday =
      activityCalendarYmdInZone(now, timezone) ?? now.toISOString().slice(0, 10);
    const windowEndExclusive = addCalendarDaysUtc(
      localToday,
      EXTERNAL_SYNC_WINDOW_DAYS,
    );
    const scheduledDateYmd = formatScheduledDateYmd(workout.scheduledDate);
    const hasActiveActivityLink =
      Array.isArray(workout.links) && workout.links.length > 0;
    const windowEligibility = computeWindowEligibility({
      status: workout.status,
      scheduledDateYmd,
      hasActiveActivityLink,
      localToday,
      windowEndExclusive,
    });

    const eligibleConnections = await this.loadExportCapableConnections(userId);
    if (eligibleConnections.length === 0) {
      return {
        workoutId: workout.id,
        scheduledDate: scheduledDateYmd,
        timezone,
        localToday,
        windowEndExclusive,
        windowEligibility,
        providers: [],
      };
    }

    const lineageIds = await this.resolveLineageIds(userId, workout);
    const providerKeys = eligibleConnections.map((entry) => entry.provider);
    const connectionIds = eligibleConnections.map((entry) => entry.connection.id);

    const [mappings, syncStates] = await Promise.all([
      this.links.findMappings({
        where: {
          userId,
          provider: { in: providerKeys as ThirdPartyProvider[] },
          planWorkoutId: { in: lineageIds },
        },
        orderBy: [{ updatedAt: 'desc' }],
      }),
      this.loadPlanSyncStates(userId, connectionIds),
    ]);

    const mappingByProvider = this.pickMappingsByProvider(
      mappings,
      lineageIds,
      eligibleConnections,
    );
    const syncStateByConnId = new Map(
      syncStates.map((state) => [state.connectionId, state]),
    );

    const targetContext: PlanWorkoutSyncTargetContext = {
      id: workout.id,
      sportType: workout.sportType,
      sportDefinitionCode: workout.sportDefinitionCode ?? null,
      status: workout.status,
      scheduledDate: scheduledDateYmd,
    };

    const providers: PlanWorkoutExternalSyncItem[] = [];
    for (const { provider, connection } of eligibleConnections) {
      const mapping = mappingByProvider.get(provider) ?? null;
      const syncState = syncStateByConnId.get(connection.id) ?? null;
      const item = await this.buildProviderItem({
        userId,
        provider,
        connection,
        mapping,
        syncState,
        workout: targetContext,
        workoutOrigin: workout.origin ?? null,
        workoutRevision: workout.revision ?? null,
        lineageIds,
        windowEligibility,
      });
      providers.push(item);
    }

    return {
      workoutId: workout.id,
      scheduledDate: scheduledDateYmd,
      timezone,
      localToday,
      windowEndExclusive,
      windowEligibility,
      providers,
    };
  }

  async syncWorkoutToProvider(
    userId: string,
    workoutId: string,
    providerRaw: string,
    options?: { now?: Date },
  ): Promise<PlanWorkoutExternalSyncTriggerResponse> {
    const normalizedProvider = providerRaw.trim().toLowerCase();
    if (!isPlanWorkoutExternalSyncProvider(normalizedProvider)) {
      throw new BadRequestException({
        code: 'UNSUPPORTED_SYNC_PROVIDER',
        message: 'Unsupported external sync provider',
      });
    }

    const workout = await this.loadOwnedWorkout(userId, workoutId);
    if (!workoutOriginCapabilities(workout.origin, 'TRAININGLOADAI').canDeliver) {
      throw new BadRequestException({
        code: 'WORKOUT_READ_ONLY_ORIGIN',
        message:
          'WORKOUT_READ_ONLY_ORIGIN: External-origin workouts cannot be synced from Trainingload.ai; manage delivery from their source.',
      });
    }
    const hasActiveActivityLink =
      Array.isArray(workout.links) && workout.links.length > 0;
    if (workout.status !== 'PLANNED' || hasActiveActivityLink) {
      throw new BadRequestException({
        code: 'WORKOUT_NOT_PLANNED',
        message: 'Only planned workouts without a linked activity can be synced',
      });
    }

    const timezone = await this.resolveUserTimezone(userId);
    const now = options?.now ?? new Date();
    const localToday =
      activityCalendarYmdInZone(now, timezone) ?? now.toISOString().slice(0, 10);
    const windowEndExclusive = addCalendarDaysUtc(
      localToday,
      EXTERNAL_SYNC_WINDOW_DAYS,
    );
    const scheduledDateYmd = formatScheduledDateYmd(workout.scheduledDate);

    if (!scheduledDateYmd) {
      throw new BadRequestException({
        code: 'WORKOUT_OUTSIDE_SYNC_WINDOW',
        message: 'Workout has no scheduled date inside the 7-day sync window',
      });
    }
    if (scheduledDateYmd < localToday) {
      throw new BadRequestException({
        code: 'WORKOUT_IN_PAST',
        message: 'Past workouts cannot be synced to third-party platforms',
      });
    }
    if (scheduledDateYmd >= windowEndExclusive) {
      throw new BadRequestException({
        code: 'WORKOUT_OUTSIDE_SYNC_WINDOW',
        message: 'Only workouts within the next 7 days can be synced',
      });
    }

    const adapter = this.dispatcher.getAdapter(normalizedProvider);
    if (!adapter) {
      throw new BadRequestException({
        code: 'PROVIDER_SYNC_ADAPTER_UNAVAILABLE',
        message: `Single-workout sync is not enabled for ${normalizedProvider}`,
      });
    }

    const eligibleConnections = await this.loadExportCapableConnections(userId);
    const matched = eligibleConnections.find(
      (entry) => entry.provider === normalizedProvider,
    );
    if (!matched) {
      throw new BadRequestException({
        code: 'PROVIDER_NOT_CONNECTED',
        message: `Active export-capable connection not found for ${normalizedProvider}`,
      });
    }

    const syncStates = await this.loadPlanSyncStates(userId, [
      matched.connection.id,
    ]);
    const blockedReason = syncStates[0]?.blockedReason ?? null;
    if (matched.connection.status !== 'ACTIVE' || blockedReason) {
      throw new BadRequestException({
        code: blockedReason ?? 'CONNECTION_INVALID',
        message: 'Provider connection requires re-authorization before syncing',
      });
    }

    if (this.deliveryPolicy) {
      const lineageIds = await this.resolveLineageIds(userId, workout);
      const policyDecision = await this.deliveryPolicy.evaluate({
        userId,
        workoutId: workout.id,
        lineageWorkoutIds: lineageIds,
        workoutRevision: workout.revision ?? null,
        provider: normalizedProvider,
        connectionId: matched.connection.id,
        externalAthleteId: matched.connection.externalAthleteId ?? null,
        action: 'SEND',
        trigger: 'explicit',
      });
      if (policyDecision.decision !== 'ALLOW_SEND') {
        throw new BadRequestException({
          code: policyDecision.reasons[0] ?? 'DELIVERY_POLICY_BLOCKED',
          message:
            'Workout delivery policy prevents sending this workout to the requested provider',
        });
      }
    }

    const support = adapter.assessWorkoutSupport
      ? await adapter.assessWorkoutSupport({
          userId,
          workout: {
            id: workout.id,
            sportType: workout.sportType,
            sportDefinitionCode: workout.sportDefinitionCode ?? null,
            status: workout.status,
            scheduledDate: scheduledDateYmd,
          },
        })
      : { supported: true };
    if (!support.supported) {
      throw new BadRequestException({
        code: support.errorCode || 'WORKOUT_UNSUPPORTED',
        message:
          support.errorMessage ?? 'This workout type is not supported by the provider',
      });
    }

    let adapterFailure: { errorCode: string; errorMessage: string | null } | null =
      null;
    try {
      const adapterResult = await adapter.syncSingleWorkout({
        userId,
        workoutId: workout.id,
        timezone,
        localToday,
      });
      adapterFailure = extractAdapterFailure(adapterResult);
    } catch (error) {
      // Allow status reload so newly persisted FAILED/CONFLICT mapping is returned,
      // unless the provider threw an explicit HTTP exception (e.g. 400/401/409).
      this.logger.warn(
        `Single-workout sync failed for user=${userId} workout=${workout.id} provider=${normalizedProvider}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      const refreshedAfterError = await this.getExternalSyncStatus(
        userId,
        workout.id,
        { now },
      );
      const itemAfterError =
        refreshedAfterError.providers.find(
          (entry) => entry.provider === normalizedProvider,
        ) ?? null;
      if (
        itemAfterError &&
        (itemAfterError.status === 'FAILED' ||
          itemAfterError.status === 'CONFLICT' ||
          itemAfterError.status === 'UNSUPPORTED')
      ) {
        return {
          ...refreshedAfterError,
          provider: normalizedProvider,
          item: itemAfterError,
        };
      }
      throw error;
    }

    const refreshed = await this.getExternalSyncStatus(userId, workout.id, {
      now,
    });
    let item =
      refreshed.providers.find(
        (entry) => entry.provider === normalizedProvider,
      ) ?? null;

    if (
      adapterFailure &&
      (!item ||
        (item.status !== 'FAILED' &&
          item.status !== 'CONFLICT' &&
          item.status !== 'UNSUPPORTED'))
    ) {
      const failedItem: PlanWorkoutExternalSyncItem = {
        provider: normalizedProvider,
        status: 'FAILED',
        canSync: refreshed.windowEligibility === 'ELIGIBLE',
        deliveryQuality: null,
        lastSyncedAt: item?.lastSyncedAt ?? null,
        errorCode: adapterFailure.errorCode,
        errorMessage: adapterFailure.errorMessage,
      };
      item = failedItem;
      refreshed.providers = refreshed.providers.map((entry) =>
        entry.provider === normalizedProvider ? failedItem : entry,
      );
    }

    return {
      ...refreshed,
      provider: normalizedProvider,
      item,
    };
  }

  private async loadOwnedWorkout(
    userId: string,
    workoutId: string,
  ): Promise<WorkoutRow> {
    const workout = (await this.workouts.findFirst({
      where: { id: workoutId, userId },
      select: {
        id: true,
        userId: true,
        origin: true,
        revision: true,
        status: true,
        sportType: true,
        sportDefinitionCode: true,
        scheduledDate: true,
        movedFromWorkoutId: true,
        links: {
          where: { unlinkedAt: null },
          select: { id: true },
          take: 1,
        },
      },
    })) as unknown as WorkoutRow | null;
    if (!workout) {
      throw new NotFoundException('PLAN_WORKOUT_NOT_FOUND');
    }
    return workout;
  }

  private async resolveUserTimezone(userId: string): Promise<string> {
    if (!this.userQuery) return 'UTC';
    const row = await this.userQuery
      .bodyMetrics()
      .findFirst(effectiveTimezoneQuery(userId))
      .catch(() => null);
    return normalizePlanLinkTimeZone(row?.value);
  }

  private async resolveLineageIds(
    userId: string,
    workout: WorkoutRow,
  ): Promise<string[]> {
    const ids: string[] = [workout.id];
    const visited = new Set<string>([workout.id]);
    let cursor = workout.movedFromWorkoutId ?? null;
    let hops = 0;
    while (cursor && !visited.has(cursor) && hops < MAX_LINEAGE_HOPS) {
      visited.add(cursor);
      ids.push(cursor);
      hops += 1;
      const ancestor = await this.workouts.findFirst({
        where: { id: cursor, userId },
        select: { movedFromWorkoutId: true },
      });
      cursor = ancestor?.movedFromWorkoutId ?? null;
    }
    return ids;
  }

  private async loadExportCapableConnections(userId: string): Promise<
    Array<{
      provider: PlanWorkoutExternalSyncProvider;
      connection: ExternalProviderConnection;
    }>
  > {
    // Only query providers that exist in the active deployment's Prisma enum
    // AND are part of our supported outbound sync provider list.
    const catalogProviderSet = new Set<string>(THIRD_PARTY_PROVIDER_IDS);
    const queryProviders = PLAN_WORKOUT_EXTERNAL_SYNC_PROVIDERS.filter(
      (provider) => catalogProviderSet.has(provider),
    );
    if (queryProviders.length === 0) return [];

    const rows = await this.connections.model().findMany({
      where: {
        userId,
        provider: { in: queryProviders as ThirdPartyProvider[] },
        status: { in: ['ACTIVE', 'INVALID'] },
      },
    });

    const selected = new Map<
      PlanWorkoutExternalSyncProvider,
      ExternalProviderConnection
    >();
    const rankConnection = (row: ExternalProviderConnection): number => {
      const statusScore = row.status === 'ACTIVE' ? 20 : 10;
      const regionScore =
        row.region === 'international' || row.region === '' ? 2 : 1;
      return statusScore + regionScore;
    };

    for (const row of rows) {
      const providerRaw = String(row.provider);
      if (!isPlanWorkoutExternalSyncProvider(providerRaw)) continue;
      if (!this.dispatcher.hasAdapter(providerRaw)) continue;

      const enabled =
        this.statusExtension?.isProviderEnabled(
          providerRaw as ThirdPartyProviderId,
        ) ?? true;
      if (!enabled) continue;

      const productCapabilities = THIRD_PARTY_CAPABILITIES[providerRaw];
      if (!productCapabilities) continue;

      const effectiveCapabilities =
        this.capabilityResolver?.resolve({
          provider: providerRaw as ThirdPartyProviderId,
          connection: row,
          productCapabilities,
        }) ?? productCapabilities;

      if (effectiveCapabilities.plannedWorkouts.export === 'UNSUPPORTED') {
        continue;
      }

      const existing = selected.get(providerRaw);
      if (!existing || rankConnection(row) > rankConnection(existing)) {
        selected.set(providerRaw, row);
      }
    }

    const ordered: Array<{
      provider: PlanWorkoutExternalSyncProvider;
      connection: ExternalProviderConnection;
    }> = [];
    for (const provider of PLAN_WORKOUT_EXTERNAL_SYNC_PROVIDERS) {
      const connection = selected.get(provider);
      if (connection) ordered.push({ provider, connection });
    }
    return ordered;
  }

  private async loadPlanSyncStates(
    userId: string,
    connectionIds: string[],
  ): Promise<PlanSyncStateRow[]> {
    if (
      connectionIds.length === 0 ||
      !this.prisma ||
      typeof this.prisma.externalPlanSyncState?.findMany !== 'function'
    ) {
      return [];
    }
    return this.prisma.externalPlanSyncState
      .findMany({
        where: { userId, connectionId: { in: connectionIds } },
        select: {
          connectionId: true,
          blockedReason: true,
          lastErrorCode: true,
        },
      })
      .catch(() => []);
  }

  private pickMappingsByProvider(
    mappings: PlanWorkoutExternalMapping[],
    lineageIds: string[],
    eligibleConnections: Array<{
      provider: PlanWorkoutExternalSyncProvider;
      connection: ExternalProviderConnection;
    }>,
  ): Map<PlanWorkoutExternalSyncProvider, PlanWorkoutExternalMapping> {
    const lineageOrder = new Map(lineageIds.map((id, idx) => [id, idx]));
    const connByProvider = new Map(
      eligibleConnections.map((entry) => [entry.provider, entry.connection]),
    );
    const result = new Map<
      PlanWorkoutExternalSyncProvider,
      PlanWorkoutExternalMapping
    >();

    for (const mapping of mappings) {
      const provider = String(mapping.provider);
      if (!isPlanWorkoutExternalSyncProvider(provider)) continue;
      const expectedConn = connByProvider.get(provider);
      if (expectedConn) {
        if (mapping.connectionId && mapping.connectionId !== expectedConn.id) {
          continue;
        }
        const expectedAthlete = normalizeExternalAthleteId(
          provider,
          expectedConn.externalAthleteId,
        );
        const mappingAthlete = normalizeExternalAthleteId(
          provider,
          mapping.externalAthleteId,
        );
        if (
          expectedAthlete &&
          mappingAthlete &&
          expectedAthlete !== mappingAthlete
        ) {
          continue;
        }
      }
      const existing = result.get(provider);
      if (!existing) {
        result.set(provider, mapping);
        continue;
      }
      const currentRank =
        lineageOrder.get(mapping.planWorkoutId ?? '') ?? Number.MAX_SAFE_INTEGER;
      const existingRank =
        lineageOrder.get(existing.planWorkoutId ?? '') ?? Number.MAX_SAFE_INTEGER;
      if (currentRank < existingRank) {
        result.set(provider, mapping);
      } else if (
        currentRank === existingRank &&
        !mapping.remoteDeletedAt &&
        existing.remoteDeletedAt
      ) {
        result.set(provider, mapping);
      }
    }
    return result;
  }

  private async buildProviderItem(args: {
    userId: string;
    provider: PlanWorkoutExternalSyncProvider;
    connection: ExternalProviderConnection;
    mapping: PlanWorkoutExternalMapping | null;
    syncState: PlanSyncStateRow | null;
    workout: PlanWorkoutSyncTargetContext;
    workoutOrigin?: string | null;
    workoutRevision?: number | null;
    lineageIds?: string[];
    windowEligibility: PlanWorkoutExternalSyncWindowEligibility;
  }): Promise<PlanWorkoutExternalSyncItem> {
    const {
      userId,
      provider,
      connection,
      mapping,
      syncState,
      workout,
      workoutOrigin,
      workoutRevision,
      lineageIds,
      windowEligibility,
    } = args;
    const isEligible = windowEligibility === 'ELIGIBLE';
    const lastSyncedAt = mapping?.lastPushedAt
      ? mapping.lastPushedAt.toISOString()
      : null;

    // 1. Connection-level invalid / blocked state prevents sync until re-authorized.
    if (connection.status !== 'ACTIVE' || syncState?.blockedReason) {
      return {
        provider,
        status: 'FAILED',
        canSync: false,
        deliveryQuality: null,
        lastSyncedAt,
        errorCode:
          syncState?.blockedReason ??
          syncState?.lastErrorCode ??
          'CONNECTION_INVALID',
        errorMessage: sanitizeErrorMessage(connection.lastError),
      };
    }

    // 1a. External-origin workouts are read-only for in-app manual push.
    if (!workoutOriginCapabilities(workoutOrigin, 'TRAININGLOADAI').canDeliver) {
      const hasSyncedMapping = Boolean(
        mapping && !mapping.remoteDeletedAt && mapping.syncState === 'SYNCED',
      );
      return {
        provider,
        status: hasSyncedMapping ? 'SYNCED' : 'NOT_SYNCED',
        canSync: false,
        deliveryQuality: null,
        lastSyncedAt,
        errorCode: 'WORKOUT_READ_ONLY_ORIGIN',
        errorMessage: null,
      };
    }

    // 1b. Per-workout delivery policy gate (e.g., LOCAL or ONLY excluding this connection).
    if (this.deliveryPolicy) {
      const decision = await this.deliveryPolicy.evaluate({
        userId,
        workoutId: workout.id,
        lineageWorkoutIds: lineageIds,
        workoutRevision: workoutRevision ?? null,
        provider,
        connectionId: connection.id,
        externalAthleteId: connection.externalAthleteId ?? null,
        action: 'SEND',
        trigger: 'explicit',
        mappingOrigin: mapping?.origin ?? null,
      });
      if (decision.decision !== 'ALLOW_SEND') {
        const hasSyncedMapping = Boolean(
          mapping && !mapping.remoteDeletedAt && mapping.syncState === 'SYNCED',
        );
        return {
          provider,
          status: hasSyncedMapping ? 'SYNCED' : 'NOT_SYNCED',
          canSync: false,
          deliveryQuality: null,
          lastSyncedAt,
          errorCode: decision.reasons[0] ?? 'DELIVERY_POLICY_BLOCKED',
          errorMessage: null,
        };
      }
    }

    // 2. Recorded UNSUPPORTED mapping.
    // Hard sport incompatibilities remain locked (canSync: false), whereas
    // configuration-fixable issues (e.g. TARGET_RANGE_INVALID, SWIM_POOL_REQUIRED)
    // remain retryable inside the 7-day window after the user updates settings.
    if (
      mapping &&
      !mapping.remoteDeletedAt &&
      mapping.syncState === 'SKIPPED_UNSUPPORTED'
    ) {
      const errorCode = mapping.lastErrorCode ?? 'WORKOUT_UNSUPPORTED';
      const hardUnsupported = isHardUnsupportedErrorCode(errorCode);
      return {
        provider,
        status: 'UNSUPPORTED',
        canSync: !hardUnsupported && isEligible,
        deliveryQuality: null,
        lastSyncedAt,
        errorCode,
        errorMessage: sanitizeErrorMessage(mapping.lastError),
      };
    }

    const adapter = this.dispatcher.getAdapter(provider);

    // 3. Pre-flight unsupported assessment (e.g., Wahoo SWIM/STRENGTH, Suunto STRENGTH).
    if (adapter?.assessWorkoutSupport) {
      const support = await adapter.assessWorkoutSupport({ userId, workout });
      if (!support.supported) {
        return {
          provider,
          status: 'UNSUPPORTED',
          canSync: false,
          deliveryQuality: null,
          lastSyncedAt,
          errorCode: support.errorCode || 'WORKOUT_UNSUPPORTED',
          errorMessage: sanitizeErrorMessage(support.errorMessage),
        };
      }
    }

    // 4. Optional live delivery overlay (e.g., Garmin queued / failed async inbox task).
    if (adapter?.inspectPendingOrFailure) {
      const overlay = await adapter.inspectPendingOrFailure({
        userId,
        connectionId: connection.id,
        workoutId: workout.id,
        lastSyncedAt: mapping?.lastPushedAt ?? null,
      });
      if (overlay) {
        return {
          provider,
          status: overlay.status,
          canSync: overlay.status === 'PENDING' ? false : isEligible,
          deliveryQuality: null,
          lastSyncedAt,
          errorCode: overlay.errorCode ?? null,
          errorMessage: sanitizeErrorMessage(overlay.errorMessage),
        };
      }
    }

    // 5. Active mapping state.
    if (mapping && !mapping.remoteDeletedAt) {
      if (isUnknownDeliveryMapping(mapping)) {
        return {
          provider,
          status: 'FAILED',
          canSync: isEligible,
          deliveryQuality: null,
          lastSyncedAt,
          errorCode: mapping.lastErrorCode ?? 'DELIVERY_RESULT_UNKNOWN',
          errorMessage: sanitizeErrorMessage(mapping.lastError),
        };
      }

      if (mapping.syncState === 'FAILED') {
        return {
          provider,
          status: 'FAILED',
          canSync: isEligible,
          deliveryQuality: null,
          lastSyncedAt,
          errorCode: mapping.lastErrorCode ?? 'SYNC_FAILED',
          errorMessage: sanitizeErrorMessage(mapping.lastError),
        };
      }

      if (mapping.syncState === 'CONFLICT') {
        return {
          provider,
          status: 'CONFLICT',
          canSync: isEligible,
          deliveryQuality: null,
          lastSyncedAt,
          errorCode: mapping.lastErrorCode ?? 'SYNC_CONFLICT',
          errorMessage: sanitizeErrorMessage(mapping.lastError),
        };
      }

      if (mapping.syncState === 'SYNCED') {
        const metaQuality = asRecord(mapping.metadata).deliveryQuality;
        const quality: PlanWorkoutExternalSyncDeliveryQuality =
          mapping.deliveryQuality === 'DEGRADED' || metaQuality === 'DEGRADED'
            ? 'DEGRADED'
            : 'LOSSLESS';
        if (quality === 'DEGRADED') {
          const warning = extractFirstWarning(mapping.metadata);
          return {
            provider,
            status: 'DEGRADED',
            canSync: isEligible,
            deliveryQuality: 'DEGRADED',
            lastSyncedAt,
            errorCode: warning.code ?? mapping.lastErrorCode ?? null,
            errorMessage: warning.message ?? sanitizeErrorMessage(mapping.lastError),
          };
        }
        return {
          provider,
          status: 'SYNCED',
          canSync: isEligible,
          deliveryQuality: 'LOSSLESS',
          lastSyncedAt,
          errorCode: null,
          errorMessage: null,
        };
      }
    }

    // 6. Unsynced (or LOCAL_CHANGED / REMOTE_DELETED) fallback based on 7-day window.
    if (windowEligibility === 'OUT_OF_WINDOW') {
      return {
        provider,
        status: 'OUT_OF_WINDOW',
        canSync: false,
        deliveryQuality: null,
        lastSyncedAt,
        errorCode: null,
        errorMessage: null,
      };
    }
    if (windowEligibility === 'PAST_DATE') {
      return {
        provider,
        status: 'PAST_DATE',
        canSync: false,
        deliveryQuality: null,
        lastSyncedAt,
        errorCode: null,
        errorMessage: null,
      };
    }

    return {
      provider,
      status: 'NOT_SYNCED',
      canSync: isEligible,
      deliveryQuality: null,
      lastSyncedAt,
      errorCode: null,
      errorMessage: null,
    };
  }
}

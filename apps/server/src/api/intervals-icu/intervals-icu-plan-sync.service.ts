import { effectiveTimezoneQuery } from '@/api/user/effective-timezone-query';
import {
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ExternalProviderConnectionService } from '@/integrations/external-provider/external-provider-connection.service';
import { SportCatalogService } from '@/sports/sport-catalog.service';
import {
  ThirdPartyProvider,
  type ExternalProviderConnection,
  type Prisma,
  type SportType,
} from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import { CompetitionEventService } from '@/api/competition/competition-event.service';
import {
  IntervalsIcuApiError,
  IntervalsIcuClient,
  type IntervalsIcuEvent,
  type IntervalsIcuEventPayload,
} from '@/integrations/intervals-icu/intervals-icu.client';
import {
  IntervalsIcuCredentialService,
  type IntervalsIcuApiCredential,
} from '@/integrations/intervals-icu/intervals-icu-credential.service';
import {
  intervalsIcuMetadataJson,
  intervalsIcuMetadataOf,
  intervalsIcuPlanSyncOf,
  type IntervalsIcuPlanSyncMetadata,
} from '@/integrations/intervals-icu/intervals-icu-metadata';
import { WorkoutService } from '@/api/workout/workout.service';
import {
  PlanExternalSyncService,
  PlanWorkoutExternalSyncDispatcher,
} from '@/api/plan/application/plan-external-sync.service';
import {
  WORKOUT_DELIVERY_POLICY,
  type WorkoutDeliveryPolicyPort,
  type WorkoutDeliveryTrigger,
} from '@/api/plan/application/workout-delivery-policy.port';
import {
  PlanDeliveryReadService,
  type PlanDeliverySnapshot,
} from '@/api/plan/application/plan-delivery-read.service';
import { UserQueryService } from '@/api/user/user-query.service';
import {
  THIRD_PARTY_ERRORS,
  thirdPartyError,
} from '@/integrations/external-provider/external-provider-errors';
import { jsonSafe, syncChecksum } from './intervals-icu-workout-checksum.util';
import { IntervalsIcuPlanSyncLock } from './intervals-icu-plan-sync-lock.service';
import { planSyncMetadata } from './intervals-icu-plan-sync-state';
import {
  INTERVALS_WORKOUT_ADAPTER_VERSION,
  externalIdForIntervalsWorkout,
  isIntervalsManagedExternalId,
  legacyExternalIdForIntervalsWorkout,
  mapIntervalsWorkout,
  type IntervalsUnitSystem,
  type IntervalsWorkoutMapperOptions,
} from './intervals-icu-workout-builder.mapper';
import { parseIntervalsIcuCalendarEvent } from './intervals-icu-workout-doc.mapper';
import {
  INTERVALS_ICU_CALENDAR_AUX_CATEGORIES,
  classifyIntervalsCalendarCategory,
  parseIntervalsDayMarkerEvent,
  parseIntervalsRaceEvent,
  type ParsedIntervalsDayMarkerEvent,
} from './intervals-icu-calendar-event.mapper';
import type { WorkoutStructure } from '@shared/workout-structure';
import type {
  StrengthExerciseIrV1,
  StrengthLoadUnit,
  StrengthLoadV1,
  StrengthSetGroupIrV1,
  StrengthSetType,
} from '@shared/strength-workout-ir';

const PROVIDER = 'intervals_icu';
const DEFAULT_WINDOW_DAYS = 7;
const INBOUND_PAST_DAYS = 7;
const INBOUND_FUTURE_DAYS = 7;
const CALENDAR_AUX_PAST_DAYS = 30;
const CALENDAR_AUX_FUTURE_DAYS = 730;
const REMOTE_SOURCE_KEY_PREFIX = 'intervals-event:';

/** Minimal connection shape required for Intervals.icu planned workout sync. */
export type IntervalsIcuPlanConnection = Pick<
  ExternalProviderConnection,
  'id'
> &
  Partial<
    Pick<
      ExternalProviderConnection,
      | 'userId'
      | 'status'
      | 'credentialCiphertext'
      | 'externalAthleteId'
    >
  > & {
    metadata?: unknown;
  };

export type IntervalsPlanSyncTrigger =
  | 'initial'
  | 'manual'
  | 'scheduled'
  | 'near_term'
  | 'webhook';

/** Independent inbound (read-only) and outbound planned workout sync flags. */
export type PlanSyncFlags = {
  syncPlannedWorkouts: boolean;
  exportPlannedWorkouts: boolean;
};

export type ImportCounters = {
  discovered: number;
  created: number;
  updated: number;
  unchanged: number;
  deleted: number;
  skippedOwned: number;
  skippedDeleted: number;
  protected: number;
  failed: number;
  permissionMissing?: boolean;
  errors: string[];
};

export type WeekWindow = {
  oldest: string;
  newest: string;
};

export type ExportCounters = {
  discovered: number;
  created: number;
  updated: number;
  unchanged: number;
  reconciled: number;
  degraded: number;
  unsupported: number;
  conflicted: number;
  skipped: number;
  failed: number;
  deleted: number;
};

type SyncWorkout = {
  id: string;
  createdAt?: Date;
  updatedAt?: Date;
  revision?: number;
  name?: string | null;
  text?: string | null;
  notes?: string | null;
  sportType: SportType;
  sportDefinitionCode?: string | null;
  subSportType?: string | null;
  scheduledDate?: Date | null;
  sessionIndex?: number | null;
  origin?: string | null;
  status?: string | null;
  movedFromWorkoutId?: string | null;
  poolLength?: number | null;
  poolLengthUnit?: string | null;
  steps?: unknown;
  strengthExercises?: unknown;
  structureKind?: string;
  plannedDurationSeconds?: number | null;
  plannedSessionRpe?: number | null;
  planId?: string | null;
  plan?: {
    id?: string;
    status?: string | null;
    startDate?: Date | null;
    goal?: unknown;
    title?: string | null;
  } | null;
  links?: unknown[];
};

type SyncMapping = {
  id: string;
  origin?: string | null;
  externalEventId?: string | null;
  externalSourceKey?: string | null;
  externalUid?: string | null;
  metadata?: unknown;
  connectionId?: string | null;
  externalAthleteId?: string | null;
  planWorkoutId?: string | null;
  syncState?: string;
  scheduledDate?: Date | string | null;
  lastLocalChecksum?: string | null;
  lastRemoteChecksum?: string | null;
  lastSyncedChecksum?: string | null;
  lastErrorCode?: string | null;
  deliveryQuality?: string | null;
  nextRetryAt?: Date | null;
  retryCount?: number | null;
  remoteDeletedAt?: Date | null;
  localDeletedAt?: Date | null;
  rawRemote?: unknown;
};

export type SyncWeekRequest = {
  userId: string;
  connection?: IntervalsIcuPlanConnection | null;
  apiKey?: string;
  credential?: IntervalsIcuApiCredential;
  weekStart?: string | null;
  windowDays?: number;
  timezone?: string | null;
  trigger: IntervalsPlanSyncTrigger;
  onlyWorkoutId?: string;
  force?: boolean;
};

type CalendarWebhookRequest = {
  userId: string;
  connection: IntervalsIcuPlanConnection;
  calendarEvents: Array<Record<string, unknown>>;
  deletedEvents: Array<Record<string, unknown> | string | number>;
};

function pad2(value: number) {
  return String(value).padStart(2, '0');
}

function ymd(date: Date) {
  return [
    date.getUTCFullYear(),
    pad2(date.getUTCMonth() + 1),
    pad2(date.getUTCDate()),
  ].join('-');
}

function parseYmd(value: string) {
  const normalized = String(value ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    throw thirdPartyError(
      THIRD_PARTY_ERRORS.INTERVALS_ICU.INVALID_PLANNED_WORKOUT_SYNC_DATE,
    );
  }
  const date = new Date(`${normalized}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) {
    throw thirdPartyError(
      THIRD_PARTY_ERRORS.INTERVALS_ICU.INVALID_PLANNED_WORKOUT_SYNC_DATE,
    );
  }
  return date;
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function currentUtcDay(now = new Date()) {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

function currentDayForTimezone(timezone?: string | null, now = new Date()) {
  const timeZone =
    typeof timezone === 'string' && timezone.trim() ? timezone.trim() : 'UTC';
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const values = Object.fromEntries(
      parts
        .filter((part) => part.type !== 'literal')
        .map((part) => [part.type, part.value]),
    );
    return parseYmd(`${values.year}-${values.month}-${values.day}`);
  } catch {
    return currentUtcDay(now);
  }
}

function resolveSyncWindow(
  oldest?: string | null,
  timezone?: string | null,
  windowDays = DEFAULT_WINDOW_DAYS,
): WeekWindow {
  const days = Math.max(1, Math.min(14, Math.round(windowDays)));
  const start = oldest?.trim()
    ? parseYmd(oldest)
    : currentDayForTimezone(timezone);
  return {
    oldest: ymd(start),
    newest: ymd(addDays(start, days - 1)),
  };
}

/** Strict [-7 days, +7 days] inbound calendar window around athlete local today. */
export function resolveInboundSyncWindow(
  timezone?: string | null,
  anchorDate?: string | null,
): WeekWindow {
  const anchor = anchorDate?.trim()
    ? parseYmd(anchorDate)
    : currentDayForTimezone(timezone);
  return {
    oldest: ymd(addDays(anchor, -INBOUND_PAST_DAYS)),
    newest: ymd(addDays(anchor, INBOUND_FUTURE_DAYS)),
  };
}

function remoteSourceKeyForIntervalsEvent(eventIdStr: string): string {
  return `${REMOTE_SOURCE_KEY_PREFIX}${eventIdStr}`;
}

function extractDeletedEventId(
  item: Record<string, unknown> | string | number,
): string | null {
  if (typeof item === 'number' && Number.isFinite(item)) {
    return String(item);
  }
  if (typeof item === 'string') {
    return cleanString(item);
  }
  if (item && typeof item === 'object') {
    const id = item.id ?? item.event_id ?? item.eventId;
    if (id != null && String(id).trim()) return String(id).trim();
  }
  return null;
}

function cleanString(value: unknown) {
  const text = typeof value === 'string' ? value.trim() : '';
  return text.length ? text : null;
}

function eventId(event: IntervalsIcuEvent) {
  return event.id == null ? null : String(event.id);
}

function eventDateYmd(event: IntervalsIcuEvent) {
  const value =
    cleanString(event.start_date_local) ?? cleanString(event.end_date_local);
  return value ? value.slice(0, 10) : null;
}

function mappingScheduledDateYmd(mapping: SyncMapping | null | undefined): string | null {
  if (!mapping) return null;
  if (mapping.scheduledDate instanceof Date) {
    return ymd(mapping.scheduledDate);
  }
  if (typeof mapping.scheduledDate === 'string' && mapping.scheduledDate.trim()) {
    return mapping.scheduledDate.slice(0, 10);
  }
  const metaDate = planSyncMetadata(mapping.metadata).scheduledDate;
  return typeof metaDate === 'string' && metaDate.trim()
    ? metaDate.slice(0, 10)
    : null;
}

function isUnknownDelivery(mapping: SyncMapping | null | undefined): boolean {
  if (!mapping) return false;
  const meta = planSyncMetadata(mapping.metadata);
  return (
    mapping.syncState === 'UNKNOWN' ||
    mapping.lastErrorCode === 'INTERVALS_RESULT_UNKNOWN' ||
    meta.deliveryState === 'UNKNOWN'
  );
}

function isClosedMapping(mapping: SyncMapping): boolean {
  const meta = planSyncMetadata(mapping.metadata);
  return Boolean(meta.relationClosedAt || meta.detachedAt);
}

function redactErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? 'UNKNOWN_ERROR');
  return raw
    .replace(/Basic\s+[A-Za-z0-9+/=_-]+/gi, 'Basic [REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/API_KEY:[^\s"']+/gi, 'API_KEY:[REDACTED]')
    .slice(0, 500);
}

function remoteMatchesPayload(
  remote: IntervalsIcuEvent,
  payload: IntervalsIcuEventPayload,
): boolean {
  const remoteDate = eventDateYmd(remote);
  const expectedDate = cleanString(payload.start_date_local)?.slice(0, 10) ?? null;
  const remoteName = cleanString(remote.name) ?? '';
  const expectedName = cleanString(payload.name) ?? '';
  const remoteType = cleanString(remote.type) ?? '';
  const expectedType = cleanString(payload.type) ?? '';
  const remoteDesc = String(remote.description ?? '').trim();
  const expectedDesc = String(payload.description ?? '').trim();
  const expectedMovingTime =
    typeof payload.moving_time === 'number' && Number.isFinite(payload.moving_time)
      ? Math.round(payload.moving_time)
      : null;
  const remoteMovingTime =
    typeof remote.moving_time === 'number' && Number.isFinite(remote.moving_time)
      ? Math.round(remote.moving_time)
      : null;
  if (expectedMovingTime !== null && remoteMovingTime !== expectedMovingTime) {
    return false;
  }
  return (
    remoteDate === expectedDate &&
    remoteName === expectedName &&
    remoteType === expectedType &&
    remoteDesc === expectedDesc
  );
}

function fallbackStrengthStructure(workout: SyncWorkout): WorkoutStructure {
  const rawExercises = Array.isArray(workout.strengthExercises)
    ? (workout.strengthExercises as Array<Record<string, unknown>>)
    : [];
  const exercises: StrengthExerciseIrV1[] = rawExercises.map((ex) => {
    const rawGroups = Array.isArray(ex.setGroups)
      ? (ex.setGroups as Array<Record<string, unknown>>)
      : [];
    const setGroups: StrengthSetGroupIrV1[] = rawGroups.map((g) => {
      const loadUnit: StrengthLoadUnit =
        String(g.loadUnit ?? '').toUpperCase() === 'LB' ? 'LB' : 'KG';
      const loadKind = String(g.loadKind ?? 'OPEN').toUpperCase();
      let load: StrengthLoadV1 = { kind: 'OPEN' };
      if (loadKind === 'ABSOLUTE' && typeof g.loadValue === 'number') {
        load = { kind: 'ABSOLUTE', value: g.loadValue, unit: loadUnit };
      } else if (loadKind === 'BODYWEIGHT') {
        load = { kind: 'BODYWEIGHT' };
      } else if (
        loadKind === 'BODYWEIGHT_OFFSET' &&
        typeof g.loadValue === 'number'
      ) {
        load = {
          kind: 'BODYWEIGHT_OFFSET',
          value: g.loadValue,
          direction:
            String(g.loadDirection ?? '').toUpperCase() === 'ASSISTED'
              ? 'ASSISTED'
              : 'ADDED',
          unit: loadUnit,
        };
      } else if (loadKind === 'PERCENT_1RM' && typeof g.loadValue === 'number') {
        load = { kind: 'PERCENT_1RM', value: g.loadValue };
      }
      const prescriptionKind = String(g.prescriptionKind ?? 'REPS').toUpperCase();
      return {
        id: typeof g.id === 'string' ? g.id : undefined,
        setType: (String(g.setType ?? 'WORK').toUpperCase() as StrengthSetType) || 'WORK',
        setCount: typeof g.setCount === 'number' ? g.setCount : 1,
        prescription:
          prescriptionKind === 'TIME'
            ? {
                kind: 'TIME',
                durationSeconds:
                  typeof g.durationSeconds === 'number' ? g.durationSeconds : 30,
              }
            : {
                kind: 'REPS',
                repsMin: typeof g.repsMin === 'number' ? g.repsMin : 8,
                repsMax:
                  typeof g.repsMax === 'number'
                    ? g.repsMax
                    : typeof g.repsMin === 'number'
                      ? g.repsMin
                      : 8,
                amrap: Boolean(g.amrap),
              },
        load,
        ...(g.effortKind && typeof g.effortValue === 'number'
          ? {
              effort: {
                kind:
                  String(g.effortKind).toUpperCase() === 'RIR' ? 'RIR' : 'RPE',
                value: g.effortValue,
              },
            }
          : {}),
        ...(typeof g.restSeconds === 'number'
          ? { restSeconds: g.restSeconds }
          : {}),
      };
    });
    return {
      id: typeof ex.id === 'string' ? ex.id : undefined,
      exerciseCode:
        typeof ex.exerciseCode === 'string' ? ex.exerciseCode : undefined,
      name: typeof ex.name === 'string' ? ex.name : 'Exercise',
      equipmentCode:
        typeof ex.equipmentCode === 'string' ? ex.equipmentCode : undefined,
      notes: typeof ex.notes === 'string' ? ex.notes : undefined,
      setGroups,
    };
  });
  return {
    kind: 'STRENGTH',
    version: 1,
    ...(typeof workout.plannedDurationSeconds === 'number'
      ? { durationSeconds: workout.plannedDurationSeconds }
      : {}),
    ...(typeof workout.plannedSessionRpe === 'number'
      ? { plannedSessionRpe: workout.plannedSessionRpe }
      : {}),
    exercises,
  };
}

/**
 * Upload-only Intervals.icu planned workout synchronization service.
 * Aligns with Garmin dual-track architecture:
 * - Strict upload-only (never imports remote calendar workouts into the single primary plan)
 * - Unified 7-day rolling & near-term outbound window
 * - Same-day multi-workout isolation via stable unique external_id
 * - Pre-write payloadHash NO-OP short-circuit
 * - Automatic UNKNOWN delivery self-healing via external_id lookup
 * - Terminal/deleted/MOVED/out-of-window withdrawal with strict history protection
 */
@Injectable()
export class IntervalsIcuPlanSyncService implements OnModuleInit {
  private readonly logger = new Logger(IntervalsIcuPlanSyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly intervalsIcuClient: IntervalsIcuClient,
    private readonly intervalsIcuCredentials: IntervalsIcuCredentialService,
    private readonly workoutService: WorkoutService,
    private readonly sportCatalog: SportCatalogService,
    private readonly planSync: PlanExternalSyncService,
    private readonly providerConnections: ExternalProviderConnectionService,
    private readonly syncLock: IntervalsIcuPlanSyncLock,
    @Optional() private readonly deliveryRead?: PlanDeliveryReadService,
    @Optional() private readonly userQuery?: UserQueryService,
    @Optional()
    private readonly externalSyncDispatcher?: PlanWorkoutExternalSyncDispatcher,
    @Optional()
    @Inject(WORKOUT_DELIVERY_POLICY)
    private readonly deliveryPolicy?: WorkoutDeliveryPolicyPort,
    @Optional() private readonly configService?: ConfigService,
    @Optional() private readonly competitionEvents?: CompetitionEventService,
  ) {
    this.registerExternalSyncAdapter();
  }

  onModuleInit() {
    this.registerExternalSyncAdapter();
  }

  private registerExternalSyncAdapter() {
    this.externalSyncDispatcher?.registerAdapter({
      provider: PROVIDER,
      syncSingleWorkout: ({ userId, workoutId, timezone, localToday }) =>
        this.syncSingleWorkout({
          userId,
          workoutId,
          timezone,
          weekStart: localToday,
        }),
    });
  }

  /** Forces an immediate single-workout sync inside the 7-day window even when auto-sync is off. */
  async syncSingleWorkout(args: {
    userId: string;
    workoutId: string;
    connectionId?: string;
    timezone?: string | null;
    weekStart?: string | null;
  }) {
    const connection = args.connectionId
      ? await this.providerConnections.model().findFirst({
          where: {
            id: args.connectionId,
            userId: args.userId,
            provider: PROVIDER,
            status: 'ACTIVE',
          },
        })
      : undefined;
    if (args.connectionId && !connection) {
      throw thirdPartyError(THIRD_PARTY_ERRORS.INTERVALS_ICU.NOT_CONNECTED);
    }
    return this.syncUploadWindow({
      userId: args.userId,
      connection: connection ?? undefined,
      timezone: args.timezone,
      weekStart: args.weekStart,
      windowDays: DEFAULT_WINDOW_DAYS,
      trigger: 'manual',
      onlyWorkoutId: args.workoutId,
      force: true,
    });
  }

  /**
   * Withdraws a single synced workout from Intervals.icu without running a whole-week sync
   * and without modifying or deleting the local planned workout.
   */
  async withdrawSingleWorkout(args: {
    userId: string;
    workoutId: string;
    connectionId?: string;
  }): Promise<{
    deleted: boolean;
    alreadyAbsent: boolean;
    remoteMissing: boolean;
    externalEventId: string | null;
  }> {
    const connection = await this.providerConnections.model().findFirst({
      where: {
        ...(args.connectionId ? { id: args.connectionId } : {}),
        userId: args.userId,
        provider: PROVIDER,
        status: 'ACTIVE',
      },
    });
    if (!connection || connection.status !== 'ACTIVE') {
      throw thirdPartyError(THIRD_PARTY_ERRORS.INTERVALS_ICU.NOT_CONNECTED);
    }

    const mapping = (await this.planSync.findMapping({
      where: {
        userId: args.userId,
        provider: PROVIDER,
        planWorkoutId: args.workoutId,
      },
    })) as SyncMapping | null;

    if (
      !mapping ||
      !this.mappingMatchesConnection(mapping, connection) ||
      mapping.remoteDeletedAt ||
      mapping.syncState === 'REMOTE_DELETED'
    ) {
      return {
        deleted: false,
        alreadyAbsent: true,
        remoteMissing: true,
        externalEventId: mapping?.externalEventId ?? null,
      };
    }

    if (mapping.origin === 'REMOTE') {
      throw new ForbiddenException('DELIVERY_POLICY_BLOCKED:REMOTE_OWNED');
    }

    if (this.deliveryPolicy) {
      const policyDecision = await this.deliveryPolicy.evaluate({
        userId: args.userId,
        workoutId: args.workoutId,
        provider: PROVIDER,
        connectionId: connection.id,
        externalAthleteId: connection.externalAthleteId ?? null,
        action: 'WITHDRAW',
        trigger: 'explicit',
        mappingOrigin: mapping.origin ?? null,
      });
      if (policyDecision.decision !== 'ALLOW_WITHDRAW') {
        const primary = policyDecision.reasons[0] ?? 'WITHDRAW_NOT_AUTHORIZED';
        throw new ForbiddenException(`DELIVERY_POLICY_BLOCKED:${primary}`);
      }
    }

    if (!connection.credentialCiphertext) {
      throw thirdPartyError(
        THIRD_PARTY_ERRORS.INTERVALS_ICU.CREDENTIAL_MISSING,
      );
    }

    const credential = this.intervalsIcuCredentials.resolveConnectionCredential({
      credentialCiphertext: connection.credentialCiphertext,
      metadata: connection.metadata,
    });

    return this.syncLock.run(connection.id, async () => {
      let remoteMissing = false;
      if (mapping.externalEventId) {
        try {
          await this.intervalsIcuClient.deleteEvent(
            credential,
            mapping.externalEventId,
          );
        } catch (error) {
          if (error instanceof IntervalsIcuApiError && error.status === 404) {
            remoteMissing = true;
          } else {
            throw error;
          }
        }
      } else {
        remoteMissing = true;
      }

      await this.updateMapping(mapping.id, {
        syncState: 'REMOTE_DELETED',
        remoteDeletedAt: new Date(),
        lastError: null,
        lastErrorCode: null,
        nextRetryAt: null,
      });

      return {
        deleted: true,
        alreadyAbsent: false,
        remoteMissing,
        externalEventId: mapping.externalEventId ?? null,
      };
    });
  }

  /**
   * Read-only remote status probe for a single workout on Intervals.icu after a timeout
   * or uncertain transport error. Never mutates the local workout.
   */
  async reconcileSingleWorkoutStatus(args: {
    userId: string;
    workoutId: string;
    connectionId?: string;
  }): Promise<{
    outcome: 'found' | 'absent' | 'unknown';
    externalEventId: string | null;
  }> {
    const connection = await this.providerConnections.model().findFirst({
      where: {
        ...(args.connectionId ? { id: args.connectionId } : {}),
        userId: args.userId,
        provider: PROVIDER,
        status: 'ACTIVE',
      },
    });
    if (!connection || !connection.credentialCiphertext) {
      return { outcome: 'unknown', externalEventId: null };
    }

    const [mapping, workout] = await Promise.all([
      this.planSync.findMapping({
        where: {
          userId: args.userId,
          provider: PROVIDER,
          planWorkoutId: args.workoutId,
        },
      }) as Promise<SyncMapping | null>,
      this.planSync.findLocalWorkout(args.userId, args.workoutId) as Promise<
        { id: string; scheduledDate?: Date | null } | null
      >,
    ]);

    const credential = this.intervalsIcuCredentials.resolveConnectionCredential({
      credentialCiphertext: connection.credentialCiphertext,
      metadata: connection.metadata,
    });

    try {
      return await this.syncLock.run(connection.id, async () => {
        if (
          mapping?.externalEventId &&
          this.mappingMatchesConnection(mapping, connection)
        ) {
          const remote = await this.readRemoteEvent(
            credential,
            mapping.externalEventId,
          );
          if (remote) {
            return {
              outcome: 'found' as const,
              externalEventId: String(remote.id ?? mapping.externalEventId),
            };
          }
        }

        const scheduledYmd = workout?.scheduledDate
          ? workout.scheduledDate.toISOString().slice(0, 10)
          : null;
        if (!scheduledYmd) {
          return {
            outcome: mapping?.externalEventId ? ('absent' as const) : ('unknown' as const),
            externalEventId: mapping?.externalEventId ?? null,
          };
        }

        const events = await this.intervalsIcuClient.listEvents(credential, {
          oldest: scheduledYmd,
          newest: scheduledYmd,
        });
        const expectedExtId = externalIdForIntervalsWorkout(args.workoutId);
        const legacyExtId = legacyExternalIdForIntervalsWorkout(args.workoutId);
        const matched = events.find(
          (ev) =>
            ev.external_id === expectedExtId ||
            ev.external_id === legacyExtId ||
            (mapping?.externalEventId &&
              String(ev.id ?? '') === mapping.externalEventId),
        );
        if (matched) {
          return {
            outcome: 'found' as const,
            externalEventId:
              matched.id != null
                ? String(matched.id)
                : mapping?.externalEventId ?? null,
          };
        }
        return { outcome: 'absent' as const, externalEventId: null };
      });
    } catch {
      return {
        outcome: 'unknown',
        externalEventId: mapping?.externalEventId ?? null,
      };
    }
  }

  /** Independent inbound (read-only) and outbound planned workout sync flags. */
  getPlanSyncFlags(connection: { metadata?: unknown } | null): PlanSyncFlags {
    const metadata = intervalsIcuMetadataOf(connection);
    const planSync = intervalsIcuPlanSyncOf(metadata);
    const integrationSettings = (
      metadata as { integration?: { settings?: Record<string, unknown> } }
    )?.integration?.settings;
    const syncPlannedWorkouts =
      typeof planSync.syncPlannedWorkouts === 'boolean'
        ? planSync.syncPlannedWorkouts
        : integrationSettings?.importPlannedWorkouts === true;
    const exportPlannedWorkouts =
      typeof planSync.exportPlannedWorkouts === 'boolean'
        ? planSync.exportPlannedWorkouts
        : integrationSettings?.exportPlannedWorkouts === true;
    return {
      syncPlannedWorkouts,
      exportPlannedWorkouts,
    };
  }

  /** Inbound-only [-7d, +7d] planned workout sync entry point (initial toggle, manual, scheduled). */
  async syncInboundWindow(args: {
    userId: string;
    connection?: IntervalsIcuPlanConnection | null;
    apiKey?: string;
    credential?: IntervalsIcuApiCredential;
    timezone?: string | null;
    anchorDate?: string | null;
    trigger: IntervalsPlanSyncTrigger;
    force?: boolean;
  }) {
    const connection =
      args.connection ??
      (await this.providerConnections.model().findFirst({
        where: {
          userId: args.userId,
          provider: PROVIDER,
          status: 'ACTIVE',
        },
      }));
    if (!connection || connection.status !== 'ACTIVE') {
      throw thirdPartyError(THIRD_PARTY_ERRORS.INTERVALS_ICU.NOT_CONNECTED);
    }
    const timezone =
      args.timezone ??
      (await this.resolveUserTimezone(args.userId, connection));
    const window = resolveInboundSyncWindow(timezone, args.anchorDate);
    const flags = this.getPlanSyncFlags(connection);
    if (!args.force && !flags.syncPlannedWorkouts) {
      return {
        enabled: false,
        window,
        import: null,
      };
    }
    if (!args.apiKey && !args.credential && !connection.credentialCiphertext) {
      throw thirdPartyError(
        THIRD_PARTY_ERRORS.INTERVALS_ICU.CREDENTIAL_MISSING,
      );
    }
    return this.syncLock.run(connection.id, async () => {
      const startedAt = new Date();
      await this.updateConnectionPlanSyncMetadata(connection.id, {
        lastInboundStartedAt: startedAt.toISOString(),
        lastInboundWindow: window,
        lastInboundError: null,
      });
      const credential =
        args.credential ??
        args.apiKey ??
        this.intervalsIcuCredentials.resolveConnectionCredential({
          credentialCiphertext: connection.credentialCiphertext,
          metadata: connection.metadata,
        });
      try {
        const importResult = await this.importWindow({
          userId: args.userId,
          connection,
          credential,
          window,
          timezone,
          trigger: args.trigger,
          reconcileMissingInWindow: true,
        });
        await this.updateConnectionPlanSyncMetadata(connection.id, {
          lastInboundCompletedAt: new Date().toISOString(),
          lastInboundWindow: window,
          lastInboundResult: importResult,
          lastInboundError: importResult.permissionMissing
            ? 'CALENDAR_READ_REQUIRED'
            : importResult.failed > 0
              ? 'INTERVALS_PLAN_INBOUND_PARTIAL_FAILURE'
              : null,
          inboundPermissionError: importResult.permissionMissing
            ? 'CALENDAR_READ_REQUIRED'
            : null,
        });
        return {
          enabled: true,
          window,
          import: importResult,
        };
      } catch (error) {
        const redactedMessage = redactErrorMessage(error);
        await this.updateConnectionPlanSyncMetadata(connection.id, {
          lastInboundError: redactedMessage,
          lastInboundWindow: window,
        });
        if (error instanceof IntervalsIcuApiError && error.status === 401) {
          await this.markTerminalConnectionBlocked(
            connection.id,
            args.userId,
            'AUTH_REVOKED',
            'HTTP_401',
            redactedMessage,
          );
        }
        throw error;
      }
    });
  }

  /**
   * Near-term / rolling 7-day upload-only sync entry point (shared by Track 1 & single-workout sync).
   * Strictly outbound-only: never invokes inbound `importWindow`.
   */
  async syncUploadWindow(args: SyncWeekRequest) {
    const connection =
      args.connection ??
      (await this.providerConnections.model().findFirst({
        where: {
          userId: args.userId,
          provider: PROVIDER,
          status: 'ACTIVE',
        },
      }));
    if (!connection || connection.status !== 'ACTIVE') {
      throw thirdPartyError(THIRD_PARTY_ERRORS.INTERVALS_ICU.NOT_CONNECTED);
    }
    const timezone =
      args.timezone ??
      (await this.resolveUserTimezone(args.userId, connection));
    return this.syncLock.run(connection.id, () =>
      this.syncConnectionWeekUnlocked({
        ...args,
        connection,
        timezone,
        uploadOnly: true,
      }),
    );
  }

  /**
   * Synchronizes planned workouts for one Intervals.icu connection.
   * - `near_term` and `scheduled` triggers are strictly outbound-only (daily inbound pull runs via `syncInboundWindow`).
   * - `manual` and `initial` triggers run enabled inbound and/or outbound directions with non-401 fault isolation.
   */
  async syncConnectionWeek(args: SyncWeekRequest) {
    const connection = args.connection;
    if (!connection) {
      throw thirdPartyError(THIRD_PARTY_ERRORS.INTERVALS_ICU.NOT_CONNECTED);
    }
    return this.syncLock.run(connection.id, () =>
      this.syncConnectionWeekUnlocked({ ...args, connection }),
    );
  }

  /**
   * Calendar webhook handler (CALENDAR_UPDATED):
   * - Respects independent inbound toggle `syncPlannedWorkouts`.
   * - Processes `deleted_events` safely (protecting DONE/SKIPPED/activity-linked history).
   * - Filters out our own outbound echoes and pulls full `workout_doc` within the [-7d, +7d] window.
   */
  async handleCalendarWebhookEvent(args: CalendarWebhookRequest) {
    const connection = args.connection;
    if (!connection || connection.status !== 'ACTIVE') {
      return {
        skipped: true,
        imported: 0,
        deleted: 0,
        failed: 0,
        workoutDocPending: 0,
      };
    }
    const flags = this.getPlanSyncFlags(connection);
    if (!flags.syncPlannedWorkouts) {
      return {
        skipped: true,
        imported: 0,
        deleted: 0,
        failed: 0,
        workoutDocPending: 0,
      };
    }
    if (!connection.credentialCiphertext) {
      return {
        skipped: true,
        imported: 0,
        deleted: 0,
        failed: 0,
        workoutDocPending: 0,
      };
    }

    const timezone = await this.resolveUserTimezone(args.userId, connection);
    const inboundBounds = resolveInboundSyncWindow(timezone);
    const appClientId = this.configuredOAuthClientId();

    return this.syncLock.run(connection.id, async () => {
      let imported = 0;
      let deleted = 0;
      let failed = 0;
      const touchedWorkoutIds: string[] = [];

      // 1. Handle remote deletions first (workouts, competitions, and day markers).
      const deletedIds = new Set<string>();
      for (const rawDeleted of args.deletedEvents ?? []) {
        const id = extractDeletedEventId(rawDeleted);
        if (id) deletedIds.add(id);
      }
      if (deletedIds.size > 0) {
        const deletedIdList = [...deletedIds];
        const remoteMappings = (await this.planSync.findMappings({
          where: {
            userId: args.userId,
            provider: PROVIDER,
            origin: 'REMOTE',
            externalEventId: { in: deletedIdList },
          },
        })) as SyncMapping[];
        for (const mapping of remoteMappings) {
          if (!this.mappingMatchesConnection(mapping, connection)) continue;
          if (mapping.syncState === 'REMOTE_DELETED') continue;
          const delRes = await this.handleRemoteDeletionForMapping(
            args.userId,
            mapping,
          );
          if (delRes.deletedWorkoutId) {
            deleted += 1;
            touchedWorkoutIds.push(delRes.deletedWorkoutId);
          } else if (delRes.failed) {
            failed += 1;
          }
        }
        const auxDel = await this.deleteExternalCalendarAuxEvents(
          args.userId,
          deletedIdList,
        );
        deleted += auxDel.deleted;
        failed += auxDel.failed;
      }

      // 2. Sync RACE_A/B/C and SICK/INJURED/HOLIDAY without [-7d, +7d] truncation,
      // clean up stale records on category changes, and collect WORKOUT dates in [-7d, +7d].
      const affectedDates: string[] = [];
      for (const raw of args.calendarEvents ?? []) {
        const ev = raw as unknown as IntervalsIcuEvent;
        const kind = classifyIntervalsCalendarCategory(ev.category);
        const remoteId = eventId(ev);

        if (kind === 'RACE') {
          const parsedRace = parseIntervalsRaceEvent(ev, timezone);
          if (parsedRace) {
            const raceRes = await this.upsertExternalRaceEvent(
              args.userId,
              parsedRace,
            );
            imported += raceRes.imported;
            failed += raceRes.failed;
            const staleMarkerDel = await this.deleteExternalDayMarkers(
              args.userId,
              [parsedRace.externalEventId],
            );
            deleted += staleMarkerDel.deleted;
            failed += staleMarkerDel.failed;
          }
          continue;
        }

        if (kind === 'DAY_MARKER') {
          const parsedMarker = parseIntervalsDayMarkerEvent(ev);
          if (parsedMarker) {
            const markerRes = await this.syncExternalDayMarkerEvent(
              args.userId,
              parsedMarker,
            );
            imported += markerRes.imported;
            deleted += markerRes.deleted;
            failed += markerRes.failed;
            const staleRaceDel = await this.deleteExternalRaceEvents(
              args.userId,
              [parsedMarker.externalEventId],
            );
            deleted += staleRaceDel.deleted;
            failed += staleRaceDel.failed;
          }
          continue;
        }

        // Event is WORKOUT or IGNORE (e.g. TARGET / NOTE): remove any stale imported
        // competition or day marker if this remote event was recategorized.
        if (remoteId) {
          const staleDel = await this.deleteExternalCalendarAuxEvents(
            args.userId,
            [remoteId],
          );
          deleted += staleDel.deleted;
          failed += staleDel.failed;
        }

        if (kind !== 'WORKOUT') continue;
        if (isIntervalsManagedExternalId(cleanString(ev.external_id))) continue;
        if (
          appClientId &&
          ev.oauth_client_id != null &&
          String(ev.oauth_client_id).trim() === appClientId
        ) {
          continue;
        }
        const dateStr = eventDateYmd(ev);
        if (!dateStr) continue;
        if (dateStr < inboundBounds.oldest || dateStr > inboundBounds.newest) {
          continue;
        }
        affectedDates.push(dateStr);
      }

      if (affectedDates.length > 0) {
        affectedDates.sort();
        const clampedWindow: WeekWindow = {
          oldest: affectedDates[0],
          newest: affectedDates[affectedDates.length - 1],
        };
        const credential =
          this.intervalsIcuCredentials.resolveConnectionCredential({
            credentialCiphertext: connection.credentialCiphertext,
            metadata: connection.metadata,
          });
        const importResult = await this.importWindow({
          userId: args.userId,
          connection,
          credential,
          window: clampedWindow,
          trigger: 'webhook',
          reconcileMissingInWindow: false,
        });
        imported += importResult.created + importResult.updated;
        deleted += importResult.deleted;
        failed += importResult.failed;
        await this.updateConnectionPlanSyncMetadata(connection.id, {
          lastInboundCompletedAt: new Date().toISOString(),
          lastInboundWindow: clampedWindow,
          lastInboundResult: importResult,
          lastInboundError: importResult.permissionMissing
            ? 'CALENDAR_READ_REQUIRED'
            : importResult.failed > 0
              ? 'INTERVALS_PLAN_INBOUND_PARTIAL_FAILURE'
              : null,
          inboundPermissionError: importResult.permissionMissing
            ? 'CALENDAR_READ_REQUIRED'
            : null,
        });
      }

      if (touchedWorkoutIds.length > 0) {
        await this.planSync.notifyWorkoutsCommitted(
          args.userId,
          touchedWorkoutIds,
          'third_party_plan_import',
        );
      }

      return {
        skipped: false,
        imported,
        deleted,
        failed,
        workoutDocPending: 0,
      };
    });
  }

  private async syncConnectionWeekUnlocked(
    args: SyncWeekRequest & {
      connection: IntervalsIcuPlanConnection;
      uploadOnly?: boolean;
    },
  ) {
    const connection = args.connection;
    if (!connection || connection.status !== 'ACTIVE') {
      throw thirdPartyError(THIRD_PARTY_ERRORS.INTERVALS_ICU.NOT_CONNECTED);
    }

    const flags = this.getPlanSyncFlags(connection);
    const window = resolveSyncWindow(
      args.weekStart,
      args.timezone,
      args.windowDays ?? DEFAULT_WINDOW_DAYS,
    );
    const shouldRunImport =
      !args.uploadOnly &&
      !args.onlyWorkoutId &&
      (args.trigger === 'manual' || args.trigger === 'initial') &&
      flags.syncPlannedWorkouts === true;
    const shouldRunExport =
      Boolean(args.force) || flags.exportPlannedWorkouts === true;

    if (!shouldRunImport && !shouldRunExport) {
      return {
        enabled: false,
        window,
        import: null,
        export: null,
      };
    }

    if (!args.apiKey && !args.credential && !connection.credentialCiphertext) {
      throw thirdPartyError(
        THIRD_PARTY_ERRORS.INTERVALS_ICU.CREDENTIAL_MISSING,
      );
    }

    const startedAt = new Date();
    const inboundWindow = shouldRunImport
      ? resolveInboundSyncWindow(args.timezone)
      : null;
    await this.updateConnectionPlanSyncMetadata(connection.id, {
      ...(shouldRunExport
        ? {
            lastStartedAt: startedAt.toISOString(),
            lastWindow: window,
            lastError: null,
          }
        : {}),
      ...(shouldRunImport && inboundWindow
        ? {
            lastInboundStartedAt: startedAt.toISOString(),
            lastInboundWindow: inboundWindow,
            lastInboundError: null,
          }
        : {}),
    });

    try {
      const credential =
        args.credential ??
        args.apiKey ??
        this.intervalsIcuCredentials.resolveConnectionCredential({
          credentialCiphertext: connection.credentialCiphertext,
          metadata: connection.metadata,
        });

      const isolateBidirectional = shouldRunImport && shouldRunExport;
      let importResult: ImportCounters | null = null;
      let importErrorMessage: string | null = null;
      if (shouldRunImport && inboundWindow) {
        try {
          importResult = await this.importWindow({
            userId: args.userId,
            connection,
            credential,
            window: inboundWindow,
            timezone: args.timezone,
            trigger: args.trigger,
            reconcileMissingInWindow: true,
          });
        } catch (error) {
          if (
            !isolateBidirectional ||
            (error instanceof IntervalsIcuApiError && error.status === 401)
          ) {
            throw error;
          }
          importErrorMessage = redactErrorMessage(error);
          this.logger.warn(
            `[Intervals.icu][plan-inbound] isolated inbound failure during ${args.trigger} sync connectionId=${connection.id}: ${importErrorMessage}`,
          );
          importResult = {
            discovered: 0,
            created: 0,
            updated: 0,
            unchanged: 0,
            deleted: 0,
            skippedOwned: 0,
            skippedDeleted: 0,
            protected: 0,
            failed: 1,
            errors: [importErrorMessage],
          };
        }
      }

      let exportResult: (ExportCounters & { errors: string[] }) | null = null;
      let exportErrorMessage: string | null = null;
      if (shouldRunExport) {
        try {
          exportResult = await this.exportWindow({
            userId: args.userId,
            connection,
            credential,
            window,
            trigger: args.trigger,
            onlyWorkoutId: args.onlyWorkoutId,
            force: args.force,
          });
        } catch (error) {
          if (
            !isolateBidirectional ||
            (error instanceof IntervalsIcuApiError && error.status === 401)
          ) {
            throw error;
          }
          exportErrorMessage = redactErrorMessage(error);
          if (error instanceof IntervalsIcuApiError && error.status === 403) {
            await this.markTerminalConnectionBlocked(
              connection.id,
              args.userId,
              'MISSING_PERMISSION',
              'HTTP_403',
              exportErrorMessage,
            );
            this.logger.warn(
              JSON.stringify({
                event: 'intervals_plan_sync_terminal_auth_error',
                connectionId: connection.id,
                status: 403,
                blockedReason: 'MISSING_PERMISSION',
              }),
            );
          } else {
            this.logger.warn(
              `[Intervals.icu][plan-sync] isolated outbound failure during ${args.trigger} sync connectionId=${connection.id}: ${exportErrorMessage}`,
            );
          }
          exportResult = {
            discovered: 0,
            created: 0,
            updated: 0,
            unchanged: 0,
            reconciled: 0,
            degraded: 0,
            unsupported: 0,
            conflicted: 0,
            skipped: 0,
            failed: 1,
            deleted: 0,
            errors: [exportErrorMessage],
          };
        }
      }

      const completedAt = new Date();
      const hasFailure =
        Number(exportResult?.failed ?? 0) > 0 ||
        Number(importResult?.failed ?? 0) > 0;
      const result = {
        enabled: true,
        window,
        ...(inboundWindow ? { inboundWindow } : {}),
        import: importResult,
        export: exportResult,
        outcome: hasFailure ? 'PARTIAL_FAILURE' : 'SUCCESS',
      };
      await this.updateConnectionPlanSyncMetadata(connection.id, {
        ...(shouldRunExport
          ? {
              lastCompletedAt: completedAt.toISOString(),
              lastWindow: window,
              lastResult: result,
              lastError:
                exportErrorMessage ??
                (Number(exportResult?.failed ?? 0) > 0
                  ? 'INTERVALS_PLAN_SYNC_PARTIAL_FAILURE'
                  : null),
            }
          : {}),
        ...(shouldRunImport && inboundWindow && importResult
          ? {
              lastInboundCompletedAt: completedAt.toISOString(),
              lastInboundWindow: inboundWindow,
              lastInboundResult: importResult,
              lastInboundError:
                importErrorMessage ??
                (importResult.permissionMissing
                  ? 'CALENDAR_READ_REQUIRED'
                  : importResult.failed > 0
                    ? 'INTERVALS_PLAN_INBOUND_PARTIAL_FAILURE'
                    : null),
              ...(importErrorMessage
                ? {}
                : {
                    inboundPermissionError: importResult.permissionMissing
                      ? 'CALENDAR_READ_REQUIRED'
                      : null,
                  }),
            }
          : {}),
      });
      return result;
    } catch (error) {
      const redactedMessage = redactErrorMessage(error);
      await this.updateConnectionPlanSyncMetadata(connection.id, {
        ...(shouldRunExport
          ? { lastError: redactedMessage, lastWindow: window }
          : {}),
        ...(shouldRunImport && inboundWindow
          ? { lastInboundError: redactedMessage, lastInboundWindow: inboundWindow }
          : {}),
      });
      if (
        error instanceof IntervalsIcuApiError &&
        (error.status === 401 || (error.status === 403 && shouldRunExport))
      ) {
        const blockedReason =
          error.status === 401 ? 'AUTH_REVOKED' : 'MISSING_PERMISSION';
        await this.markTerminalConnectionBlocked(
          connection.id,
          args.userId,
          blockedReason,
          `HTTP_${error.status}`,
          redactedMessage,
        );
        this.logger.warn(
          JSON.stringify({
            event: 'intervals_plan_sync_terminal_auth_error',
            connectionId: connection.id,
            status: error.status,
            blockedReason,
          }),
        );
      }
      throw error;
    }
  }

  private configuredOAuthClientId(): string | null {
    return cleanString(
      this.configService?.get<string>('intervalsIcu.oauth.clientID') ??
        this.configService?.get<string>('INTERVALS_ICU_OAUTH_CLIENT_ID') ??
        process.env.INTERVALS_ICU_OAUTH_CLIENT_ID,
    );
  }

  /**
   * Read-only inbound calendar sync for Intervals.icu within [-7d, +7d].
   * Enforces four-layer anti-loop filtering, A1 local-delete tombstones,
   * DONE/SKIPPED/activity-linked history protection, and graceful 403 degradation.
   */
  private async importWindow(args: {
    userId: string;
    connection: IntervalsIcuPlanConnection;
    credential: IntervalsIcuApiCredential;
    window: WeekWindow;
    timezone?: string | null;
    trigger: IntervalsPlanSyncTrigger;
    reconcileMissingInWindow: boolean;
  }): Promise<ImportCounters> {
    const counters: ImportCounters = {
      discovered: 0,
      created: 0,
      updated: 0,
      unchanged: 0,
      deleted: 0,
      skippedOwned: 0,
      skippedDeleted: 0,
      protected: 0,
      failed: 0,
      errors: [],
    };

    let events: IntervalsIcuEvent[];
    try {
      this.syncLock.assertHeld();
      events = await this.intervalsIcuClient.listEvents(args.credential, {
        oldest: args.window.oldest,
        newest: args.window.newest,
        category: 'WORKOUT',
        resolve: false,
      });
    } catch (error) {
      if (error instanceof IntervalsIcuApiError && error.status === 403) {
        this.logger.warn(
          `[Intervals.icu][plan-inbound] missing CALENDAR:READ permission connectionId=${args.connection.id} userId=${args.userId}`,
        );
        return {
          ...counters,
          permissionMissing: true,
          errors: ['CALENDAR_READ_REQUIRED'],
        };
      }
      throw error;
    }

    const appClientId = this.configuredOAuthClientId();
    const existingMappings = (await this.planSync.findMappings({
      where: {
        userId: args.userId,
        provider: PROVIDER,
      },
    })) as SyncMapping[];

    // Layer 3 anti-loop index: all LOCAL (outbound) mappings belong to TrainingLoad.ai.
    const localEventIds = new Set<string>();
    const localUids = new Set<string>();
    const remoteBySourceKey = new Map<string, SyncMapping>();
    const remoteByEventId = new Map<string, SyncMapping>();
    const remoteByUid = new Map<string, SyncMapping>();
    const remoteMappingsForConnection: SyncMapping[] = [];
    const allRemoteMappings: SyncMapping[] = [];

    for (const mapping of existingMappings) {
      if (mapping.origin === 'LOCAL') {
        if (mapping.externalEventId) localEventIds.add(mapping.externalEventId);
        if (mapping.externalUid) localUids.add(mapping.externalUid);
        continue;
      }
      if (mapping.origin === 'REMOTE') {
        allRemoteMappings.push(mapping);
        if (this.mappingMatchesConnection(mapping, args.connection)) {
          remoteMappingsForConnection.push(mapping);
          if (mapping.externalSourceKey) {
            remoteBySourceKey.set(mapping.externalSourceKey, mapping);
          }
          if (mapping.externalEventId) {
            remoteByEventId.set(mapping.externalEventId, mapping);
          }
          if (mapping.externalUid) {
            remoteByUid.set(mapping.externalUid, mapping);
          }
        }
      }
    }

    const seenRemoteIds = new Set<string>();
    const touchedWorkoutIds: string[] = [];

    for (const event of events) {
      const category = cleanString(event.category);
      if (category && category.toUpperCase() !== 'WORKOUT') {
        continue;
      }
      const remoteId = eventId(event);
      if (!remoteId) continue;

      // Layer 1 anti-loop: our managed external_id prefix.
      if (isIntervalsManagedExternalId(cleanString(event.external_id))) {
        counters.skippedOwned += 1;
        continue;
      }
      // Layer 2 anti-loop: our OAuth client ID.
      if (
        appClientId &&
        event.oauth_client_id != null &&
        String(event.oauth_client_id).trim() === appClientId
      ) {
        counters.skippedOwned += 1;
        continue;
      }
      // Layer 3 anti-loop: existing LOCAL outbound mapping in DB.
      const remoteUid = cleanString(event.uid);
      if (
        localEventIds.has(remoteId) ||
        (remoteUid && localUids.has(remoteUid))
      ) {
        counters.skippedOwned += 1;
        continue;
      }

      const parsed = parseIntervalsIcuCalendarEvent(event);
      if (!parsed) continue;
      if (
        parsed.scheduledDate < args.window.oldest ||
        parsed.scheduledDate > args.window.newest
      ) {
        continue;
      }

      counters.discovered += 1;
      seenRemoteIds.add(remoteId);

      const sourceKey = remoteSourceKeyForIntervalsEvent(remoteId);
      const existing =
        remoteBySourceKey.get(sourceKey) ??
        remoteByEventId.get(remoteId) ??
        (remoteUid ? remoteByUid.get(remoteUid) : undefined) ??
        null;
      const remoteChecksum = syncChecksum({
        scheduledDate: parsed.scheduledDate,
        sportType: parsed.sportType,
        subSportType: parsed.sportDefinitionCode,
        name: parsed.name,
        notes: parsed.notes,
        blocks: parsed.blocks,
        structureKind: parsed.structureKind,
        plannedDurationSeconds: parsed.plannedDurationSeconds,
        text: parsed.text,
      });
      const scheduledDate = parseYmd(parsed.scheduledDate);
      const now = new Date();
      const releaseConflictingRemoteMappings = async (excludeId?: string) => {
        const detachedAt = now.toISOString();
        for (const candidate of allRemoteMappings) {
          if (excludeId && candidate.id === excludeId) continue;
          const clashesSourceKey =
            candidate.externalSourceKey != null &&
            candidate.externalSourceKey === sourceKey;
          const clashesEventId =
            candidate.externalEventId != null &&
            candidate.externalEventId === remoteId;
          const clashesUid =
            remoteUid != null &&
            candidate.externalUid != null &&
            candidate.externalUid === remoteUid;
          if (!clashesSourceKey && !clashesEventId && !clashesUid) continue;
          await this.updateMapping(candidate.id, {
            externalSourceKey: null,
            externalEventId: null,
            externalUid: null,
            metadata: {
              ...planSyncMetadata(candidate.metadata),
              detachedAt,
              relationClosedAt: detachedAt,
              detachedReason: 'CONNECTION_REBOUND',
            },
          });
          if (candidate.externalSourceKey) {
            remoteBySourceKey.delete(candidate.externalSourceKey);
          }
          if (candidate.externalEventId) {
            remoteByEventId.delete(candidate.externalEventId);
          }
          if (candidate.externalUid) {
            remoteByUid.delete(candidate.externalUid);
          }
          candidate.externalSourceKey = null;
          candidate.externalEventId = null;
          candidate.externalUid = null;
        }
      };
      const buildMappingPayload = (
        workoutId: string,
        mappingId?: string,
      ): Prisma.PlanWorkoutExternalMappingUncheckedCreateInput => ({
        ...(mappingId ? { id: mappingId } : {}),
        userId: args.userId,
        provider: PROVIDER,
        connectionId: args.connection.id,
        planWorkoutId: workoutId,
        externalEventId: remoteId,
        externalUid: remoteUid,
        externalSourceKey: sourceKey,
        externalAthleteId:
          cleanString(event.athlete_id) ??
          cleanString(args.connection.externalAthleteId) ??
          null,
        origin: 'REMOTE',
        syncState: 'SYNCED',
        scheduledDate,
        lastLocalChecksum: remoteChecksum,
        lastRemoteChecksum: remoteChecksum,
        lastSyncedChecksum: remoteChecksum,
        lastSeenAt: now,
        lastPulledAt: now,
        localDeletedAt: null,
        remoteDeletedAt: null,
        lastError: null,
        lastErrorCode: null,
        rawRemote: jsonSafe(event) as Prisma.InputJsonValue,
        metadata: jsonSafe({
          ...planSyncMetadata(existing?.metadata),
          scheduledDate: parsed.scheduledDate,
          remoteName: parsed.name,
          remoteUpdatedAt: event.updated ?? null,
          icuTrainingLoad: parsed.icuTrainingLoad,
          pairedActivityId:
            event.paired_activity_id != null
              ? String(event.paired_activity_id)
              : null,
          trigger: args.trigger,
        }) as Prisma.InputJsonValue,
      });

      try {
        // A1 tombstone check: deleted locally -> skip unless remote content actually changed.
        if (
          existing &&
          (existing.syncState === 'LOCAL_DELETED' || existing.localDeletedAt)
        ) {
          if (existing.lastRemoteChecksum === remoteChecksum) {
            counters.skippedDeleted += 1;
            continue;
          }
          // Remote workout was modified after local delete -> resurrect cleanly.
          await releaseConflictingRemoteMappings(existing.id);
          if (existing.planWorkoutId) {
            await this.updateMapping(existing.id, { planWorkoutId: null });
          }
          const created = await this.planSync.createIndependentWorkout(
            {
              userId: args.userId,
              scheduledDate,
              sportType: parsed.sportType,
              sportDefinitionCode: parsed.sportDefinitionCode,
              name: parsed.name,
              text: parsed.text ?? '',
              notes: parsed.notes,
              blocks: parsed.blocks,
              structureKind: parsed.structureKind,
              plannedDurationSeconds: parsed.plannedDurationSeconds,
              origin: 'THIRD_PARTY',
              sourceProvider: PROVIDER,
              reviveMapping: true,
              changeSource: 'third_party_plan_import',
            },
            (stored) => buildMappingPayload(stored.id, existing.id),
          );
          touchedWorkoutIds.push(created.id);
          counters.created += 1;
          continue;
        }

        // Existing active REMOTE mapping -> skip if unchanged, else update (with history protection).
        if (existing?.planWorkoutId) {
          if (
            existing.syncState === 'SYNCED' &&
            existing.lastRemoteChecksum === remoteChecksum
          ) {
            if (existing.externalSourceKey !== sourceKey) {
              await releaseConflictingRemoteMappings(existing.id);
              await this.updateMapping(existing.id, {
                externalSourceKey: sourceKey,
                externalEventId: remoteId,
                externalUid: remoteUid,
              });
              existing.externalSourceKey = sourceKey;
              remoteBySourceKey.set(sourceKey, existing);
            }
            counters.unchanged += 1;
            continue;
          }
          const local = (await this.planSync.findLocalWorkout(
            args.userId,
            existing.planWorkoutId,
          )) as (SyncWorkout & { origin?: string | null }) | null;

          if (!local) {
            await releaseConflictingRemoteMappings(existing.id);
            await this.updateMapping(existing.id, { planWorkoutId: null });
            const created = await this.planSync.createIndependentWorkout(
              {
                userId: args.userId,
                scheduledDate,
                sportType: parsed.sportType,
                sportDefinitionCode: parsed.sportDefinitionCode,
                name: parsed.name,
                text: parsed.text ?? '',
                notes: parsed.notes,
                blocks: parsed.blocks,
                structureKind: parsed.structureKind,
                plannedDurationSeconds: parsed.plannedDurationSeconds,
                origin: 'THIRD_PARTY',
                sourceProvider: PROVIDER,
                reviveMapping: true,
                changeSource: 'third_party_plan_import',
              },
              (stored) => buildMappingPayload(stored.id, existing.id),
            );
            touchedWorkoutIds.push(created.id);
            counters.created += 1;
            continue;
          }

          if (local.origin && local.origin !== 'THIRD_PARTY') {
            counters.protected += 1;
            continue;
          }
          if (
            local.status === 'DONE' ||
            local.status === 'SKIPPED' ||
            (Array.isArray(local.links) && local.links.length > 0)
          ) {
            counters.protected += 1;
            continue;
          }

          await releaseConflictingRemoteMappings(existing.id);
          const updated = await this.planSync.updateImportedWorkout(
            {
              userId: args.userId,
              workoutId: local.id,
              preferredSessionIndex: local.sessionIndex ?? 1,
              scheduledDate,
              targetPlanId: local.planId ?? null,
              targetPlanStartDate: local.plan?.startDate ?? null,
              sportType: parsed.sportType,
              sportDefinitionCode: parsed.sportDefinitionCode,
              name: parsed.name,
              text: parsed.text ?? '',
              notes: parsed.notes,
              status: 'PLANNED',
              blocks: parsed.blocks,
              structureKind: parsed.structureKind,
              plannedDurationSeconds: parsed.plannedDurationSeconds,
              sourceProvider: PROVIDER,
              dayOffset: 0,
              expectedUpdatedAt: local.updatedAt,
              changeSource: 'third_party_plan_import',
            },
            (stored) => buildMappingPayload(stored.id, existing.id),
          );
          touchedWorkoutIds.push(updated.id);
          counters.updated += 1;
          continue;
        }

        // Brand new remote event or reviving a REMOTE_DELETED / FAILED detached mapping.
        await releaseConflictingRemoteMappings(existing?.id);
        const created = await this.planSync.createIndependentWorkout(
          {
            userId: args.userId,
            scheduledDate,
            sportType: parsed.sportType,
            sportDefinitionCode: parsed.sportDefinitionCode,
            name: parsed.name,
            text: parsed.text ?? '',
            notes: parsed.notes,
            blocks: parsed.blocks,
            structureKind: parsed.structureKind,
            plannedDurationSeconds: parsed.plannedDurationSeconds,
            origin: 'THIRD_PARTY',
            sourceProvider: PROVIDER,
            reviveMapping: Boolean(existing),
            changeSource: 'third_party_plan_import',
          },
          (stored) => buildMappingPayload(stored.id, existing?.id),
        );
        touchedWorkoutIds.push(created.id);
        counters.created += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (
          message === 'PLAN_IMPORT_HISTORY_PROTECTED' ||
          message === 'PLAN_IMPORT_ORIGIN_MISMATCH'
        ) {
          counters.protected += 1;
          continue;
        }
        const redacted = redactErrorMessage(error);
        counters.failed += 1;
        counters.errors.push(`import:${remoteId}: ${redacted}`);
        this.logger.warn(
          `[Intervals.icu][plan-inbound] import failed remoteId=${remoteId}: ${redacted}`,
        );
      }
    }

    // Reconcile remote deletions for events that disappeared inside the full inbound window.
    if (args.reconcileMissingInWindow) {
      for (const mapping of remoteMappingsForConnection) {
        if (!mapping.planWorkoutId) continue;
        if (
          mapping.syncState === 'REMOTE_DELETED' ||
          mapping.syncState === 'LOCAL_DELETED'
        ) {
          continue;
        }
        const mappedDate = mappingScheduledDateYmd(mapping);
        if (
          !mappedDate ||
          mappedDate < args.window.oldest ||
          mappedDate > args.window.newest
        ) {
          continue;
        }
        if (mapping.externalEventId && seenRemoteIds.has(mapping.externalEventId)) {
          continue;
        }
        const delRes = await this.handleRemoteDeletionForMapping(
          args.userId,
          mapping,
        );
        if (delRes.deletedWorkoutId) {
          counters.deleted += 1;
          touchedWorkoutIds.push(delRes.deletedWorkoutId);
        } else if (delRes.protected) {
          counters.protected += 1;
        } else if (delRes.failed) {
          counters.failed += 1;
          counters.errors.push(`remote-delete:${mapping.id}: ${delRes.error}`);
        }
      }
    }

    if (touchedWorkoutIds.length > 0) {
      await this.planSync.notifyWorkoutsCommitted(
        args.userId,
        touchedWorkoutIds,
        'third_party_plan_import',
      );
    }

    // Pull races (RACE_A/B/C) and day markers (SICK/INJURED/HOLIDAY) on non-webhook full pulls
    // across a wide future window so upcoming competitions are not truncated to [-7d, +7d].
    if (args.trigger !== 'webhook' && this.canSyncExternalCalendarAux()) {
      await this.importAuxiliaryCalendarEvents({
        userId: args.userId,
        credential: args.credential,
        workoutWindow: args.window,
        timezone: args.timezone,
        reconcileMissingInWindow: args.reconcileMissingInWindow,
        counters,
      });
    }

    return counters;
  }

  private canSyncExternalCalendarAux(): boolean {
    return (
      Boolean(this.competitionEvents) ||
      typeof this.prisma?.calendarDayMarker?.findMany === 'function'
    );
  }

  private resolveAuxiliaryCalendarWindow(workoutWindow: WeekWindow): WeekWindow {
    // workoutWindow is [anchor - 7d, anchor + 7d]; derive anchor as oldest + 7d.
    const anchor = addDays(parseYmd(workoutWindow.oldest), INBOUND_PAST_DAYS);
    return {
      oldest: ymd(addDays(anchor, -CALENDAR_AUX_PAST_DAYS)),
      newest: ymd(addDays(anchor, CALENDAR_AUX_FUTURE_DAYS)),
    };
  }

  private async importAuxiliaryCalendarEvents(args: {
    userId: string;
    credential: IntervalsIcuApiCredential;
    workoutWindow: WeekWindow;
    timezone?: string | null;
    reconcileMissingInWindow: boolean;
    counters: ImportCounters;
  }): Promise<void> {
    const auxWindow = this.resolveAuxiliaryCalendarWindow(args.workoutWindow);
    let auxEvents: IntervalsIcuEvent[];
    try {
      this.syncLock.assertHeld();
      auxEvents = await this.intervalsIcuClient.listEvents(args.credential, {
        oldest: auxWindow.oldest,
        newest: auxWindow.newest,
        category: [...INTERVALS_ICU_CALENDAR_AUX_CATEGORIES],
        resolve: false,
      });
    } catch (error) {
      if (error instanceof IntervalsIcuApiError && error.status === 401) {
        throw error;
      }
      const redacted = redactErrorMessage(error);
      args.counters.failed += 1;
      args.counters.errors.push(`aux-calendar-fetch: ${redacted}`);
      this.logger.warn(
        `[Intervals.icu][calendar-aux] failed to fetch races/day-markers userId=${args.userId}: ${redacted}`,
      );
      return;
    }

    const seenRaceIds = new Set<string>();
    const seenMarkerIds = new Set<string>();

    for (const ev of auxEvents) {
      const kind = classifyIntervalsCalendarCategory(ev.category);
      if (kind === 'RACE') {
        const parsedRace = parseIntervalsRaceEvent(ev, args.timezone);
        if (!parsedRace) continue;
        seenRaceIds.add(parsedRace.externalEventId);
        const res = await this.upsertExternalRaceEvent(args.userId, parsedRace);
        args.counters.discovered += 1;
        if (res.action === 'created') args.counters.created += 1;
        else if (res.action === 'updated' || res.action === 'restored') {
          args.counters.updated += 1;
        } else if (res.action === 'unchanged') {
          args.counters.unchanged += 1;
        }
        args.counters.failed += res.failed;
        continue;
      }

      if (kind === 'DAY_MARKER') {
        const parsedMarker = parseIntervalsDayMarkerEvent(ev);
        if (!parsedMarker) continue;
        seenMarkerIds.add(parsedMarker.externalEventId);
        const res = await this.syncExternalDayMarkerEvent(
          args.userId,
          parsedMarker,
        );
        args.counters.discovered += 1;
        if (res.created > 0) args.counters.created += 1;
        else if (res.updated > 0 || res.deleted > 0) args.counters.updated += 1;
        else if (res.failed === 0) args.counters.unchanged += 1;
        args.counters.failed += res.failed;
      }
    }

    if (args.reconcileMissingInWindow) {
      if (this.competitionEvents) {
        try {
          const reconciled =
            await this.competitionEvents.reconcileExternalEventsInRange({
              userId: args.userId,
              externalProvider: ThirdPartyProvider.intervals_icu,
              oldest: auxWindow.oldest,
              newest: auxWindow.newest,
              seenExternalEventIds: seenRaceIds,
              actorType: 'IMPORT',
            });
          args.counters.deleted += reconciled.deletedCount;
        } catch (error) {
          const redacted = redactErrorMessage(error);
          args.counters.failed += 1;
          args.counters.errors.push(`aux-race-reconcile: ${redacted}`);
          this.logger.warn(
            `[Intervals.icu][calendar-aux] race reconcile failed userId=${args.userId}: ${redacted}`,
          );
        }
      }

      const markerReconcile = await this.reconcileExternalDayMarkersInRange(
        args.userId,
        auxWindow.oldest,
        auxWindow.newest,
        seenMarkerIds,
      );
      args.counters.deleted += markerReconcile.deleted;
      args.counters.failed += markerReconcile.failed;
    }
  }

  private async upsertExternalRaceEvent(
    userId: string,
    parsed: {
      externalEventId: string;
      input: Parameters<CompetitionEventService['upsertExternalEvent']>[0]['input'];
    },
  ): Promise<{
    action?: 'created' | 'updated' | 'restored' | 'unchanged' | 'skipped';
    imported: number;
    failed: number;
  }> {
    if (!this.competitionEvents) return { imported: 0, failed: 0 };
    try {
      const result = await this.competitionEvents.upsertExternalEvent({
        userId,
        externalProvider: ThirdPartyProvider.intervals_icu,
        externalEventId: parsed.externalEventId,
        input: parsed.input,
        actorType: 'IMPORT',
      });
      const imported =
        result.action === 'created' ||
        result.action === 'updated' ||
        result.action === 'restored'
          ? 1
          : 0;
      return { action: result.action, imported, failed: 0 };
    } catch (error) {
      this.logger.warn(
        `[Intervals.icu][calendar-aux] race upsert failed userId=${userId} externalEventId=${parsed.externalEventId}: ${redactErrorMessage(error)}`,
      );
      return { imported: 0, failed: 1 };
    }
  }

  private async deleteExternalRaceEvents(
    userId: string,
    externalEventIds: string[],
  ): Promise<{ deleted: number; failed: number }> {
    if (!this.competitionEvents || externalEventIds.length === 0) {
      return { deleted: 0, failed: 0 };
    }
    try {
      const res = await this.competitionEvents.softDeleteExternalEvents({
        userId,
        externalProvider: ThirdPartyProvider.intervals_icu,
        externalEventIds,
        actorType: 'IMPORT',
      });
      return { deleted: res.deletedCount, failed: 0 };
    } catch (error) {
      this.logger.warn(
        `[Intervals.icu][calendar-aux] race delete failed userId=${userId}: ${redactErrorMessage(error)}`,
      );
      return { deleted: 0, failed: 1 };
    }
  }

  private async syncExternalDayMarkerEvent(
    userId: string,
    parsed: ParsedIntervalsDayMarkerEvent,
  ): Promise<{
    created: number;
    updated: number;
    imported: number;
    deleted: number;
    failed: number;
  }> {
    if (typeof this.prisma?.calendarDayMarker?.findMany !== 'function') {
      return { created: 0, updated: 0, imported: 0, deleted: 0, failed: 0 };
    }
    const parsedDates = parsed.dates.map((d) => parseYmd(d));
    const targetTimes = new Set(parsedDates.map((d) => d.getTime()));

    try {
      const run = async (tx: Prisma.TransactionClient) => {
        await acquireHashtextAdvisoryXactLock(tx, userId);

        const existingForEvent = await tx.calendarDayMarker.findMany({
          where: {
            userId,
            externalProvider: ThirdPartyProvider.intervals_icu,
            externalEventId: parsed.externalEventId,
          },
        });
        const staleDates = existingForEvent
          .filter((row) => !targetTimes.has(row.date.getTime()))
          .map((row) => row.date);
        const removed =
          staleDates.length > 0
            ? await tx.calendarDayMarker.deleteMany({
                where: {
                  userId,
                  externalProvider: ThirdPartyProvider.intervals_icu,
                  externalEventId: parsed.externalEventId,
                  date: { in: staleDates },
                },
              })
            : { count: 0 };

        const existingOnDates = await tx.calendarDayMarker.findMany({
          where: {
            userId,
            date: { in: parsedDates },
          },
        });
        const byTime = new Map(
          existingOnDates.map((row) => [row.date.getTime(), row]),
        );

        let created = 0;
        let updated = 0;
        for (const date of parsedDates) {
          const existing = byTime.get(date.getTime());
          if (!existing) {
            await tx.calendarDayMarker.create({
              data: {
                userId,
                date,
                type: parsed.type,
                note: parsed.note,
                source: 'INTERVALS_ICU',
                externalProvider: ThirdPartyProvider.intervals_icu,
                externalEventId: parsed.externalEventId,
              },
            });
            created += 1;
            continue;
          }
          // Protect local MANUAL / AI_COACH markers and markers owned by other external events.
          if (
            existing.externalProvider !== ThirdPartyProvider.intervals_icu ||
            existing.externalEventId !== parsed.externalEventId
          ) {
            continue;
          }
          if (
            existing.type !== parsed.type ||
            (existing.note ?? null) !== (parsed.note ?? null)
          ) {
            await tx.calendarDayMarker.update({
              where: { id: existing.id },
              data: {
                type: parsed.type,
                note: parsed.note,
                source: 'INTERVALS_ICU',
              },
            });
            updated += 1;
          }
        }

        return {
          created,
          updated,
          imported: created + updated,
          deleted: removed.count,
          failed: 0,
        };
      };

      if (typeof this.prisma.$transaction === 'function') {
        return await this.prisma.$transaction((tx) => run(tx));
      }
      return await run(this.prisma as unknown as Prisma.TransactionClient);
    } catch (error) {
      this.logger.warn(
        `[Intervals.icu][calendar-aux] day marker sync failed userId=${userId} externalEventId=${parsed.externalEventId}: ${redactErrorMessage(error)}`,
      );
      return { created: 0, updated: 0, imported: 0, deleted: 0, failed: 1 };
    }
  }

  private async deleteExternalDayMarkers(
    userId: string,
    externalEventIds: string[],
  ): Promise<{ deleted: number; failed: number }> {
    if (
      externalEventIds.length === 0 ||
      typeof this.prisma?.calendarDayMarker?.deleteMany !== 'function'
    ) {
      return { deleted: 0, failed: 0 };
    }
    try {
      const run = async (tx: Prisma.TransactionClient) => {
        await acquireHashtextAdvisoryXactLock(tx, userId);
        const result = await tx.calendarDayMarker.deleteMany({
          where: {
            userId,
            externalProvider: ThirdPartyProvider.intervals_icu,
            externalEventId: { in: externalEventIds },
          },
        });
        return { deleted: result.count, failed: 0 };
      };
      if (typeof this.prisma.$transaction === 'function') {
        return await this.prisma.$transaction((tx) => run(tx));
      }
      return await run(this.prisma as unknown as Prisma.TransactionClient);
    } catch (error) {
      this.logger.warn(
        `[Intervals.icu][calendar-aux] day marker delete failed userId=${userId}: ${redactErrorMessage(error)}`,
      );
      return { deleted: 0, failed: 1 };
    }
  }

  private async reconcileExternalDayMarkersInRange(
    userId: string,
    oldest: string,
    newest: string,
    seenExternalEventIds: Set<string>,
  ): Promise<{ deleted: number; failed: number }> {
    if (typeof this.prisma?.calendarDayMarker?.findMany !== 'function') {
      return { deleted: 0, failed: 0 };
    }
    try {
      const run = async (tx: Prisma.TransactionClient) => {
        await acquireHashtextAdvisoryXactLock(tx, userId);
        const rows = await tx.calendarDayMarker.findMany({
          where: {
            userId,
            externalProvider: ThirdPartyProvider.intervals_icu,
            externalEventId: { not: null },
            date: {
              gte: parseYmd(oldest),
              lte: parseYmd(newest),
            },
          },
        });
        const missingIds = Array.from(
          new Set(
            rows
              .map((row) => row.externalEventId)
              .filter(
                (id): id is string =>
                  Boolean(id) && !seenExternalEventIds.has(id!),
              ),
          ),
        );
        if (missingIds.length === 0) return { deleted: 0, failed: 0 };
        const result = await tx.calendarDayMarker.deleteMany({
          where: {
            userId,
            externalProvider: ThirdPartyProvider.intervals_icu,
            externalEventId: { in: missingIds },
          },
        });
        return { deleted: result.count, failed: 0 };
      };
      if (typeof this.prisma.$transaction === 'function') {
        return await this.prisma.$transaction((tx) => run(tx));
      }
      return await run(this.prisma as unknown as Prisma.TransactionClient);
    } catch (error) {
      this.logger.warn(
        `[Intervals.icu][calendar-aux] day marker reconcile failed userId=${userId}: ${redactErrorMessage(error)}`,
      );
      return { deleted: 0, failed: 1 };
    }
  }

  private async deleteExternalCalendarAuxEvents(
    userId: string,
    externalEventIds: string[],
  ): Promise<{ deleted: number; failed: number }> {
    const [raceDel, markerDel] = await Promise.all([
      this.deleteExternalRaceEvents(userId, externalEventIds),
      this.deleteExternalDayMarkers(userId, externalEventIds),
    ]);
    return {
      deleted: raceDel.deleted + markerDel.deleted,
      failed: raceDel.failed + markerDel.failed,
    };
  }

  private async handleRemoteDeletionForMapping(
    userId: string,
    mapping: SyncMapping,
  ): Promise<{
    deletedWorkoutId?: string;
    protected?: boolean;
    failed?: boolean;
    error?: string;
  }> {
    const now = new Date();
    const workoutId = mapping.planWorkoutId;
    try {
      if (!workoutId) {
        await this.updateMapping(mapping.id, {
          syncState: 'REMOTE_DELETED',
          remoteDeletedAt: now,
          lastSeenAt: now,
        });
        return {};
      }
      const outcome = await this.planSync.deleteSyncedWorkout({
        userId,
        workoutId,
        expectedOrigin: 'THIRD_PARTY',
        changeSource: 'third_party_plan_import',
      });
      if (outcome === 'protected') {
        await this.updateMapping(mapping.id, {
          syncState: 'REMOTE_DELETED',
          remoteDeletedAt: now,
          lastSeenAt: now,
        });
        return { protected: true };
      }
      await this.updateMapping(mapping.id, {
        planWorkoutId: null,
        syncState: 'REMOTE_DELETED',
        remoteDeletedAt: now,
        lastSeenAt: now,
      });
      return outcome === 'deleted' ? { deletedWorkoutId: workoutId } : {};
    } catch (error) {
      return { failed: true, error: redactErrorMessage(error) };
    }
  }

  private async exportWindow(args: {
    userId: string;
    connection: IntervalsIcuPlanConnection;
    credential: IntervalsIcuApiCredential;
    window: WeekWindow;
    trigger: IntervalsPlanSyncTrigger;
    onlyWorkoutId?: string;
    force?: boolean;
  }) {
    const counters: ExportCounters = {
      discovered: 0,
      created: 0,
      updated: 0,
      unchanged: 0,
      reconciled: 0,
      degraded: 0,
      unsupported: 0,
      conflicted: 0,
      skipped: 0,
      failed: 0,
      deleted: 0,
    };
    const errors: string[] = [];

    const startDate = parseYmd(args.window.oldest);
    const endDate = parseYmd(args.window.newest);
    const workouts = (await this.planSync.findExportWindowWorkouts({
      userId: args.userId,
      start: startDate,
      end: endDate,
    })) as SyncWorkout[];

    // Strictly enforce single-primary-plan upload eligibility even if mocked repositories omit filters.
    const activeWorkouts = workouts.filter((workout) => {
      if (workout.origin === 'THIRD_PARTY') return false;
      if (args.onlyWorkoutId && workout.id !== args.onlyWorkoutId) return false;
      if (workout.status && workout.status !== 'PLANNED') return false;
      if (Array.isArray(workout.links) && workout.links.length > 0) return false;
      const dateStr = workout.scheduledDate ? ymd(workout.scheduledDate) : null;
      if (!dateStr) return false;
      return dateStr >= args.window.oldest && dateStr <= args.window.newest;
    });

    counters.discovered = activeWorkouts.length;

    const mapperOptions = await this.resolveMapperOptions(args.userId);
    const claimedMappingIds = new Set<string>();
    const activeWorkoutIds = new Set<string>();

    // Lazy-loaded remote event index: only queried if we actually have a create, UNKNOWN self-heal, or pending-create withdrawal.
    let remoteIndex: Map<string, IntervalsIcuEvent> | null = null;
    let remoteIndexBounds: { oldest: string; newest: string } | null = null;
    const ensureRemoteIndex = async (extraDates: string[] = []) => {
      const allDates = [args.window.oldest, args.window.newest, ...extraDates]
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .sort();
      const lookupOldest = allDates[0] ?? args.window.oldest;
      const lookupNewest = allDates[allDates.length - 1] ?? args.window.newest;
      if (
        remoteIndex &&
        remoteIndexBounds &&
        lookupOldest >= remoteIndexBounds.oldest &&
        lookupNewest <= remoteIndexBounds.newest
      ) {
        return remoteIndex;
      }
      const events = await this.intervalsIcuClient.listEvents(args.credential, {
        oldest: lookupOldest,
        newest: lookupNewest,
        category: 'WORKOUT',
        resolve: false,
      });
      const index = new Map<string, IntervalsIcuEvent>();
      for (const event of events) {
        const ext = cleanString(event.external_id);
        if (ext) index.set(ext, event);
      }
      remoteIndex = index;
      remoteIndexBounds = { oldest: lookupOldest, newest: lookupNewest };
      return remoteIndex;
    };

    for (const workout of activeWorkouts) {
      activeWorkoutIds.add(workout.id);
      try {
        const lineageIds = await this.resolveLineageIds(args.userId, workout);
        let mapping = await this.findActiveMappingByLineage(
          args.userId,
          lineageIds,
        );
        if (mapping) {
          if (!this.mappingMatchesConnection(mapping, args.connection)) {
            // Account rebind isolation (XS11): detach stale mapping belonging to another external
            // athlete without touching the old account's remote event, then deliver fresh to the new account.
            const detachedAt = new Date().toISOString();
            await this.updateMapping(mapping.id, {
              planWorkoutId: null,
              externalSourceKey: null,
              metadata: {
                ...planSyncMetadata(mapping.metadata),
                detachedAt,
                relationClosedAt: detachedAt,
                detachedReason: 'ACCOUNT_REBOUND',
              },
            });
            mapping = null;
          } else {
            claimedMappingIds.add(mapping.id);
          }
        }

        if (this.deliveryPolicy) {
          const policyTrigger: WorkoutDeliveryTrigger =
            args.trigger === 'manual'
              ? 'explicit'
              : args.trigger === 'near_term'
                ? 'near_term'
                : args.trigger === 'scheduled'
                  ? 'scheduled'
                  : args.trigger === 'initial'
                    ? 'reconnect'
                    : 'retry';
          const policyDecision = await this.deliveryPolicy.evaluate({
            userId: args.userId,
            workoutId: workout.id,
            lineageWorkoutIds: lineageIds,
            workoutRevision: workout.revision ?? null,
            provider: PROVIDER,
            connectionId: args.connection.id,
            externalAthleteId: args.connection.externalAthleteId ?? null,
            action: 'SEND',
            trigger: policyTrigger,
            mappingOrigin: mapping?.origin ?? null,
          });
          if (policyDecision.decision !== 'ALLOW_SEND') {
            counters.skipped += 1;
            continue;
          }
        }

        const snapshot = await this.buildDeliverySnapshot(args.userId, workout);
        if (!snapshot || !snapshot.scheduledDate) {
          counters.skipped += 1;
          continue;
        }

        const compiled = mapIntervalsWorkout(snapshot, {
          ...mapperOptions,
          planTitle: workout.plan?.title ?? null,
        });

        if (compiled.status === 'UNSUPPORTED' || !compiled.payload) {
          counters.unsupported += 1;
          const alreadyRecorded =
            mapping &&
            mapping.syncState === 'SKIPPED_UNSUPPORTED' &&
            mapping.lastLocalChecksum === compiled.payloadHash;
          if (!alreadyRecorded) {
            await this.upsertMapping({
              id: mapping?.id,
              userId: args.userId,
              connectionId: args.connection.id,
              planWorkoutId: workout.id,
              origin: 'LOCAL',
              syncState: 'SKIPPED_UNSUPPORTED',
              scheduledDate: parseYmd(snapshot.scheduledDate),
              lastLocalChecksum: compiled.payloadHash,
              deliveryQuality: 'UNSUPPORTED',
              lastErrorCode: compiled.issues[0]?.code ?? 'UNSUPPORTED_WORKOUT',
              lastError: compiled.issues.map((i) => i.code).join(', '),
              lastSeenAt: new Date(),
              metadata: {
                ...planSyncMetadata(mapping?.metadata),
                adapterVersion: INTERVALS_WORKOUT_ADAPTER_VERSION,
                scheduledDate: snapshot.scheduledDate,
                warnings: compiled.issues,
                trigger: args.trigger,
              },
            });
          }
          continue;
        }

        const unknownState = isUnknownDelivery(mapping);

        // Pre-write strict NO-OP short-circuit: 0 external HTTP calls when unchanged & SYNCED.
        if (
          !args.force &&
          mapping &&
          !unknownState &&
          mapping.syncState === 'SYNCED' &&
          !mapping.remoteDeletedAt &&
          mapping.lastSyncedChecksum === compiled.payloadHash &&
          mappingScheduledDateYmd(mapping) === snapshot.scheduledDate
        ) {
          counters.unchanged += 1;
          continue;
        }

        // D6 = A: do not auto-resurrect a remotely deleted workout until local content changes.
        if (
          !args.force &&
          mapping &&
          !unknownState &&
          mapping.syncState === 'REMOTE_DELETED' &&
          mapping.lastLocalChecksum === compiled.payloadHash
        ) {
          counters.skipped += 1;
          continue;
        }

        // Single-workout payload rejection: do not infinitely retry until local content changes.
        if (
          !args.force &&
          mapping &&
          !unknownState &&
          mapping.syncState === 'FAILED' &&
          mapping.lastErrorCode === 'PAYLOAD_REJECTED' &&
          mapping.lastLocalChecksum === compiled.payloadHash
        ) {
          counters.skipped += 1;
          continue;
        }

        // Step A: Reconcile UNKNOWN delivery or discover existing remote event via external_id.
        let targetRemoteId = mapping?.externalEventId ?? null;
        let discoveredRemote: IntervalsIcuEvent | null = null;
        if (unknownState || !targetRemoteId) {
          const extraDates = [
            mappingScheduledDateYmd(mapping),
            snapshot.scheduledDate,
          ].filter((d): d is string => Boolean(d));
          const index = await ensureRemoteIndex(extraDates);
          for (const candidateWorkoutId of lineageIds) {
            discoveredRemote =
              index.get(externalIdForIntervalsWorkout(candidateWorkoutId)) ??
              index.get(
                legacyExternalIdForIntervalsWorkout(candidateWorkoutId),
              ) ??
              null;
            if (discoveredRemote) break;
          }
          if (!discoveredRemote && targetRemoteId && unknownState) {
            discoveredRemote = await this.readRemoteEvent(
              args.credential,
              targetRemoteId,
            );
          }
          if (discoveredRemote) {
            targetRemoteId = eventId(discoveredRemote) ?? targetRemoteId;
          }
        }

        // If UNKNOWN self-healing found an already-matching remote event, heal directly with 0 writes!
        if (
          unknownState &&
          discoveredRemote &&
          targetRemoteId &&
          remoteMatchesPayload(discoveredRemote, compiled.payload)
        ) {
          await this.recordSyncedMapping({
            userId: args.userId,
            connection: args.connection,
            workout,
            snapshot,
            mapping,
            remoteEventId: targetRemoteId,
            remote: discoveredRemote,
            compiledStatus: compiled.status,
            payloadHash: compiled.payloadHash,
            issues: compiled.issues,
            trigger: args.trigger,
            window: args.window,
          });
          counters.reconciled += 1;
          if (compiled.status === 'DEGRADED') counters.degraded += 1;
          continue;
        }

        // Step B: Upsert on Intervals.icu (update existing event in place, or bulk upsert by external_id).
        // XS08: persist a durable pending mapping with externalSourceKey, athlete ID, and scheduledDate
        // BEFORE sending the initial create so that a lost receipt + local delete can still reconcile remotely.
        if (!targetRemoteId) {
          const pendingMapping = (await this.upsertMapping({
            id: mapping?.id,
            userId: args.userId,
            connectionId: args.connection.id,
            planWorkoutId: workout.id,
            externalEventId: null,
            externalSourceKey: externalIdForIntervalsWorkout(workout.id),
            externalAthleteId:
              cleanString(args.connection.externalAthleteId) ??
              cleanString(mapping?.externalAthleteId) ??
              null,
            origin: 'LOCAL',
            syncState: 'FAILED',
            scheduledDate: parseYmd(snapshot.scheduledDate),
            lastLocalChecksum: compiled.payloadHash,
            deliveryQuality: compiled.status,
            lastErrorCode: 'INTERVALS_RESULT_UNKNOWN',
            lastError: 'PENDING_CREATE_RECEIPT',
            lastSeenAt: new Date(),
            metadata: {
              ...planSyncMetadata(mapping?.metadata),
              adapterVersion: INTERVALS_WORKOUT_ADAPTER_VERSION,
              scheduledDate: snapshot.scheduledDate,
              deliveryState: 'UNKNOWN',
              pendingCreate: true,
              trigger: args.trigger,
            },
          })) as SyncMapping | null;
          if (pendingMapping) {
            mapping = pendingMapping;
            claimedMappingIds.add(pendingMapping.id);
          }
        }

        let saved: IntervalsIcuEvent | undefined;
        let wasUpdate = Boolean(targetRemoteId);
        try {
          this.syncLock.assertHeld();
          if (targetRemoteId) {
            try {
              saved = await this.intervalsIcuClient.updateEvent(
                args.credential,
                targetRemoteId,
                compiled.payload,
              );
            } catch (updateErr) {
              if (
                updateErr instanceof IntervalsIcuApiError &&
                updateErr.status === 404
              ) {
                // Remote event vanished while local changed -> recreate cleanly via idempotent upsert.
                wasUpdate = false;
                const createdList =
                  await this.intervalsIcuClient.createEventsBulk(
                    args.credential,
                    [compiled.payload],
                    {
                      upsert: true,
                      upsertOnUid: false,
                      updatePlanApplied: false,
                    },
                  );
                saved = createdList[0];
              } else {
                throw updateErr;
              }
            }
          } else {
            const createdList = await this.intervalsIcuClient.createEventsBulk(
              args.credential,
              [compiled.payload],
              {
                upsert: true,
                upsertOnUid: false,
                updatePlanApplied: false,
              },
            );
            saved = createdList[0];
          }
        } catch (writeError) {
          if (
            writeError instanceof IntervalsIcuApiError &&
            (writeError.status === 401 || writeError.status === 403)
          ) {
            throw writeError;
          }
          const isPayloadRejected =
            writeError instanceof IntervalsIcuApiError &&
            (writeError.status === 400 || writeError.status === 422);
          const errorCode = isPayloadRejected
            ? 'PAYLOAD_REJECTED'
            : 'INTERVALS_RESULT_UNKNOWN';
          const redacted = redactErrorMessage(writeError);
          await this.upsertMapping({
            id: mapping?.id,
            userId: args.userId,
            connectionId: args.connection.id,
            planWorkoutId: workout.id,
            externalEventId: targetRemoteId,
            externalSourceKey: externalIdForIntervalsWorkout(workout.id),
            externalAthleteId:
              cleanString(args.connection.externalAthleteId) ??
              cleanString(mapping?.externalAthleteId) ??
              null,
            origin: 'LOCAL',
            syncState: 'FAILED',
            scheduledDate: parseYmd(snapshot.scheduledDate),
            lastLocalChecksum: compiled.payloadHash,
            deliveryQuality: compiled.status,
            lastErrorCode: errorCode,
            lastError: redacted,
            retryCount: Number(mapping?.retryCount ?? 0) + 1,
            lastSeenAt: new Date(),
            metadata: {
              ...planSyncMetadata(mapping?.metadata),
              adapterVersion: INTERVALS_WORKOUT_ADAPTER_VERSION,
              scheduledDate: snapshot.scheduledDate,
              deliveryState: isPayloadRejected ? 'FAILED' : 'UNKNOWN',
              trigger: args.trigger,
            },
          });
          errors.push(`${workout.id}: ${errorCode}`);
          counters.failed += 1;
          this.logger.warn(
            `[Intervals.icu][plan-sync] outbound write failed workout=${workout.id} code=${errorCode}: ${redacted}`,
          );
          continue;
        }

        const savedId = (saved ? eventId(saved) : null) ?? targetRemoteId;
        if (!savedId) {
          throw new Error('INTERVALS_PLAN_REMOTE_ID_MISSING');
        }

        try {
          await this.recordSyncedMapping({
            userId: args.userId,
            connection: args.connection,
            workout,
            snapshot,
            mapping,
            remoteEventId: savedId,
            remote: saved ?? null,
            compiledStatus: compiled.status,
            payloadHash: compiled.payloadHash,
            issues: compiled.issues,
            trigger: args.trigger,
            window: args.window,
          });
        } catch (persistError) {
          // XS08: if the local workout was deleted while the create/update was in flight (FK error),
          // immediately withdraw the newly created remote event so no remote orphan remains.
          const isFkError =
            (persistError as { code?: string })?.code === 'P2003' ||
            /foreign key|23503/i.test(
              persistError instanceof Error ? persistError.message : String(persistError ?? ''),
            );
          const stillExists = await this.planSync
            .findLocalWorkout(args.userId, workout.id)
            .catch(() => null);
          if (isFkError || !stillExists) {
            const now = new Date();
            try {
              await this.intervalsIcuClient.deleteEvent(args.credential, savedId);
              if (mapping?.id) {
                await this.updateMapping(mapping.id, {
                  planWorkoutId: null,
                  externalEventId: savedId,
                  syncState: 'LOCAL_DELETED',
                  localDeletedAt: now,
                  remoteDeletedAt: now,
                  lastError: null,
                  lastErrorCode: null,
                  metadata: {
                    ...planSyncMetadata(mapping.metadata),
                    deliveryState: 'DELETED',
                    relationClosedAt: now.toISOString(),
                  },
                });
              }
              counters.deleted += 1;
              continue;
            } catch (cleanupErr) {
              if (mapping?.id) {
                await this.updateMapping(mapping.id, {
                  planWorkoutId: null,
                  externalEventId: savedId,
                  syncState: 'LOCAL_DELETED',
                  localDeletedAt: now,
                  lastErrorCode: 'INTERVALS_WITHDRAW_FAILED',
                  lastError: redactErrorMessage(cleanupErr),
                }).catch(() => undefined);
              }
              throw cleanupErr;
            }
          }
          throw persistError;
        }

        if (unknownState) {
          counters.reconciled += 1;
        } else if (wasUpdate) {
          counters.updated += 1;
        } else {
          counters.created += 1;
        }
        if (compiled.status === 'DEGRADED') {
          counters.degraded += 1;
        }
      } catch (error) {
        if (
          error instanceof IntervalsIcuApiError &&
          (error.status === 401 || error.status === 403)
        ) {
          throw error;
        }
        const redacted = redactErrorMessage(error);
        errors.push(`${workout.id}: ${redacted}`);
        counters.failed += 1;
        this.logger.warn(
          `[Intervals.icu][plan-sync] export failed workout=${workout.id}: ${redacted}`,
        );
      }
    }

    // Step C: Withdraw stale/deleted/MOVED/CANCELLED/SKIPPED/out-of-window events (history-safe).
    if (!args.onlyWorkoutId) {
      const withdrawSummary = await this.withdrawStaleWindowMappings({
        userId: args.userId,
        connection: args.connection,
        credential: args.credential,
        window: args.window,
        claimedMappingIds,
        activeWorkoutIds,
        errors,
        ensureRemoteIndex,
      });
      counters.deleted += withdrawSummary.deleted;
      counters.failed += withdrawSummary.failed;
    }

    return {
      ...counters,
      errors,
    };
  }

  private async withdrawStaleWindowMappings(args: {
    userId: string;
    connection: IntervalsIcuPlanConnection;
    credential: IntervalsIcuApiCredential;
    window: WeekWindow;
    claimedMappingIds: Set<string>;
    activeWorkoutIds: Set<string>;
    errors: string[];
    ensureRemoteIndex?: (
      extraDates?: string[],
    ) => Promise<Map<string, IntervalsIcuEvent>>;
  }): Promise<{ deleted: number; failed: number }> {
    const startDate = parseYmd(args.window.oldest);
    const endDate = parseYmd(args.window.newest);
    const candidates = (await this.planSync.findMappings({
      where: {
        userId: args.userId,
        provider: PROVIDER,
        origin: 'LOCAL',
        remoteDeletedAt: null,
        syncState: { not: 'SKIPPED_UNSUPPORTED' },
        AND: [
          {
            OR: [
              { externalEventId: { not: null } },
              { externalSourceKey: { not: null } },
            ],
          },
          {
            OR: [
              { scheduledDate: { gte: startDate, lte: endDate } },
              { scheduledDate: null },
              { planWorkoutId: null },
              { localDeletedAt: { not: null } },
            ],
          },
        ],
      },
      include: {
        planWorkout: {
          include: {
            plan: { select: { status: true } },
            links: {
              where: { unlinkedAt: null },
              select: { id: true },
            },
          },
        },
      },
    })) as Array<
      SyncMapping & {
        planWorkout?: (SyncWorkout & {
          plan?: { status?: string | null } | null;
          links?: unknown[];
        }) | null;
      }
    >;

    let deleted = 0;
    let failed = 0;
    for (const mapping of candidates) {
      const hasExternalId = Boolean(mapping.externalEventId);
      const isPendingCreateUnknown =
        !hasExternalId &&
        Boolean(mapping.externalSourceKey) &&
        isUnknownDelivery(mapping);
      if (!hasExternalId && !isPendingCreateUnknown) continue;
      if (isClosedMapping(mapping)) continue;
      if (!this.mappingMatchesConnection(mapping, args.connection)) continue;
      if (args.claimedMappingIds.has(mapping.id)) continue;
      if (
        mapping.planWorkoutId &&
        args.activeWorkoutIds.has(mapping.planWorkoutId)
      ) {
        continue;
      }

      const mappedDate = mappingScheduledDateYmd(mapping);
      const hasExplicitLocalDelete =
        Boolean(mapping.localDeletedAt) ||
        mapping.syncState === 'LOCAL_DELETED';

      // XS01 hard iron law #1: NEVER delete past dates or unknown-date mappings remotely,
      // regardless of whether planWorkoutId is null or localDeletedAt is set.
      if (!mappedDate || mappedDate < args.window.oldest) {
        if (!mapping.planWorkoutId && !hasExplicitLocalDelete) {
          await this.quarantineOrphanedMapping(mapping);
        }
        continue;
      }
      // Only withdraw mappings scheduled inside the writable 7-day window.
      if (mappedDate > args.window.newest) {
        if (!mapping.planWorkoutId && !hasExplicitLocalDelete) {
          await this.quarantineOrphanedMapping(mapping);
        }
        continue;
      }

      // XS01 hard iron law #2: a dangling mapping (planWorkoutId === null) without explicit
      // local deletion intent (localDeletedAt == null) must NEVER trigger remote DELETE.
      if (!mapping.planWorkoutId && !hasExplicitLocalDelete) {
        await this.quarantineOrphanedMapping(mapping);
        continue;
      }

      const local =
        mapping.planWorkout !== undefined
          ? mapping.planWorkout
          : mapping.planWorkoutId
            ? ((await this.planSync.findLocalWorkout(
                args.userId,
                mapping.planWorkoutId,
              )) as SyncWorkout | null)
            : null;

      if (!local && !hasExplicitLocalDelete) {
        await this.quarantineOrphanedMapping(mapping);
        continue;
      }

      // History protection iron law: NEVER withdraw DONE, activity-linked, or past workouts.
      if (local) {
        const localDate = local.scheduledDate ? ymd(local.scheduledDate) : null;
        const hasActiveLink =
          Array.isArray(local.links) && local.links.length > 0;
        if (
          local.status === 'DONE' ||
          hasActiveLink ||
          (localDate != null && localDate < args.window.oldest)
        ) {
          continue;
        }
        // Still PLANNED inside the active 7-day window -> do not withdraw.
        const planInactive =
          local.plan?.status === 'COMPLETED' ||
          local.plan?.status === 'CANCELLED';
        if (
          !planInactive &&
          !hasExplicitLocalDelete &&
          local.status === 'PLANNED' &&
          localDate != null &&
          localDate >= args.window.oldest &&
          localDate <= args.window.newest
        ) {
          continue;
        }
      }

      if (this.deliveryPolicy) {
        const policyDecision = await this.deliveryPolicy.evaluate({
          userId: args.userId,
          workoutId: mapping.planWorkoutId ?? null,
          workoutRevision: local?.revision ?? null,
          provider: PROVIDER,
          connectionId: args.connection.id,
          externalAthleteId: args.connection.externalAthleteId ?? null,
          action: 'WITHDRAW',
          trigger: 'cleanup',
          mappingOrigin: mapping.origin ?? null,
        });
        if (policyDecision.decision !== 'ALLOW_WITHDRAW') {
          continue;
        }
      }

      try {
        this.syncLock.assertHeld();
        let targetRemoteId = mapping.externalEventId ?? null;
        if (!targetRemoteId && isPendingCreateUnknown && mapping.externalSourceKey) {
          // XS08: reconcile pending initial create against remote list by external_id before closing.
          const remoteIdx = args.ensureRemoteIndex
            ? await args.ensureRemoteIndex([mappedDate])
            : new Map<string, IntervalsIcuEvent>();
          const found = remoteIdx.get(mapping.externalSourceKey) ?? null;
          targetRemoteId = found ? eventId(found) : null;
        }

        if (targetRemoteId) {
          try {
            await this.intervalsIcuClient.deleteEvent(
              args.credential,
              targetRemoteId,
            );
          } catch (error) {
            if (
              error instanceof IntervalsIcuApiError &&
              error.status === 404
            ) {
              // Already removed on Intervals.icu -> close mapping cleanly.
            } else {
              throw error;
            }
          }
        }
        const now = new Date();
        await this.updateMapping(mapping.id, {
          ...(targetRemoteId ? { externalEventId: targetRemoteId } : {}),
          syncState: 'LOCAL_DELETED',
          localDeletedAt: mapping.localDeletedAt ?? now,
          remoteDeletedAt: now,
          lastPushedAt: now,
          lastError: null,
          lastErrorCode: null,
          metadata: {
            ...planSyncMetadata(mapping.metadata),
            deliveryState: 'DELETED',
            relationClosedAt: now.toISOString(),
          },
        });
        deleted += 1;
      } catch (error) {
        if (
          error instanceof IntervalsIcuApiError &&
          (error.status === 401 || error.status === 403)
        ) {
          throw error;
        }
        const redacted = redactErrorMessage(error);
        args.errors.push(`withdraw:${mapping.id}: ${redacted}`);
        failed += 1;
        this.logger.warn(
          `[Intervals.icu][plan-sync] withdraw failed mapping=${mapping.id}: ${redacted}`,
        );
      }
    }

    return { deleted, failed };
  }

  private async quarantineOrphanedMapping(mapping: SyncMapping) {
    const meta = planSyncMetadata(mapping.metadata) as Record<string, unknown>;
    if (
      meta.orphanedReconcilePendingAt &&
      mapping.lastErrorCode === 'ORPHANED_MAPPING_RECONCILE_REQUIRED'
    ) {
      return;
    }
    const nowIso = new Date().toISOString();
    await this.updateMapping(mapping.id, {
      lastErrorCode: 'ORPHANED_MAPPING_RECONCILE_REQUIRED',
      lastError: 'Dangling mapping without local delete intent; quarantined without remote deletion',
      metadata: {
        ...meta,
        orphanedReconcilePendingAt: meta.orphanedReconcilePendingAt ?? nowIso,
      },
    }).catch(() => undefined);
  }

  private async resolveLineageIds(
    userId: string,
    workout: SyncWorkout,
  ): Promise<string[]> {
    const ids: string[] = [workout.id];
    const seen = new Set<string>(ids);
    let cursor = workout.movedFromWorkoutId ?? null;
    let hops = 0;
    while (cursor && !seen.has(cursor) && hops < 10) {
      seen.add(cursor);
      ids.push(cursor);
      hops += 1;
      const prev = await this.planSync.findLocalWorkout(userId, cursor);
      cursor =
        (prev as { movedFromWorkoutId?: string | null } | null)
          ?.movedFromWorkoutId ?? null;
    }
    return ids;
  }

  private async findActiveMappingByLineage(
    userId: string,
    lineageIds: string[],
  ): Promise<SyncMapping | null> {
    for (const workoutId of lineageIds) {
      const mapping = (await this.planSync.findMapping({
        where: {
          userId,
          provider: PROVIDER,
          planWorkoutId: workoutId,
        },
      })) as SyncMapping | null;
      if (mapping && !isClosedMapping(mapping)) {
        return mapping;
      }
    }
    return null;
  }

  private async buildDeliverySnapshot(
    userId: string,
    workout: SyncWorkout,
  ): Promise<PlanDeliverySnapshot | null> {
    if (this.deliveryRead) {
      const snap = await this.deliveryRead.snapshot(userId, workout.id);
      if (snap) return snap;
    }
    const scheduledDate = workout.scheduledDate ? ymd(workout.scheduledDate) : null;
    let structure: WorkoutStructure;
    if (workout.structureKind === 'STRENGTH') {
      structure = fallbackStrengthStructure(workout);
    } else if (workout.structureKind === 'FREEFORM') {
      structure = {
        kind: 'FREEFORM',
        version: 1,
        text: workout.text ?? workout.notes ?? '',
        durationSeconds: workout.plannedDurationSeconds ?? null,
      };
    } else {
      const blocks = this.workoutService.buildPlanBlocksFromWorkoutSteps(
        Array.isArray(workout.steps) ? workout.steps : [],
        workout.sportType,
      );
      structure = {
        kind: 'ENDURANCE',
        version: 1,
        blocks,
      };
    }

    let poolLength =
      typeof workout.poolLength === 'number' && workout.poolLength > 0
        ? workout.poolLength
        : undefined;
    let poolLengthUnit: 'METER' | 'YARD' | undefined =
      workout.poolLengthUnit === 'YARD' || workout.poolLengthUnit === 'METER'
        ? workout.poolLengthUnit
        : undefined;
    if (workout.sportType === 'SWIM' && (!poolLength || !poolLengthUnit) && this.userQuery) {
      const defaultPool = await this.userQuery
        .getDefaultSwimPool(userId)
        .catch(() => null);
      if (defaultPool) {
        poolLength ??= defaultPool.poolLength;
        poolLengthUnit ??= defaultPool.poolLengthUnit;
      }
    }

    return {
      id: workout.id,
      revision: workout.revision ?? 1,
      status: workout.status ?? 'PLANNED',
      name: workout.name ?? '',
      description: workout.notes ?? '',
      sportType: workout.sportType,
      sportDefinitionCode: workout.sportDefinitionCode ?? null,
      scheduledDate,
      ...(poolLength !== undefined ? { poolLength } : {}),
      ...(poolLengthUnit !== undefined ? { poolLengthUnit } : {}),
      structure,
      text: workout.text ?? undefined,
      checksum: `${workout.id}:${workout.revision ?? 1}`,
    };
  }

  private async resolveMapperOptions(
    userId: string,
  ): Promise<IntervalsWorkoutMapperOptions> {
    let unitSystem: IntervalsUnitSystem = 'METRIC';
    let lthr: number | null = null;
    let maxHr: number | null = null;

    if (this.userQuery && typeof this.userQuery.settings === 'function') {
      try {
        const unitRow = await this.userQuery.settings().findUnique({
          where: { userId_category: { userId, category: 'UNIT_SYSTEM' } },
          select: { value: true },
        });
        if (
          typeof unitRow?.value === 'string' &&
          unitRow.value.toUpperCase() === 'IMPERIAL'
        ) {
          unitSystem = 'IMPERIAL';
        }
      } catch {
        // Fallback to metric defaults when settings lookup is unavailable.
      }
    }

    if (this.userQuery && typeof this.userQuery.fitnessMetrics === 'function') {
      try {
        const metrics = await this.userQuery.fitnessMetrics().findMany({
          where: {
            userId,
            type: { in: ['LTHR', 'MAX_HR'] },
          },
          orderBy: [{ createdAt: 'desc' }],
          select: { type: true, value: true },
          take: 10,
        });
        for (const m of metrics) {
          if (
            m.type === 'LTHR' &&
            lthr == null &&
            typeof m.value === 'number' &&
            m.value > 0
          ) {
            lthr = m.value;
          }
          if (
            m.type === 'MAX_HR' &&
            maxHr == null &&
            typeof m.value === 'number' &&
            m.value > 0
          ) {
            maxHr = m.value;
          }
        }
      } catch {
        // Fallback when fitness metrics lookup is unavailable.
      }
    }

    return { unitSystem, lthr, maxHr };
  }

  private async resolveUserTimezone(
    userId: string,
    connection: IntervalsIcuPlanConnection,
  ): Promise<string> {
    const profileTz =
      intervalsIcuMetadataOf(connection).profile?.athlete?.timezone;
    if (typeof profileTz === 'string' && profileTz.trim()) {
      return profileTz.trim();
    }
    if (this.userQuery && typeof this.userQuery.bodyMetrics === 'function') {
      try {
        const row = await this.userQuery
          .bodyMetrics()
          .findFirst(effectiveTimezoneQuery(userId));
        if (typeof row?.value === 'string' && row.value.trim()) {
          return row.value.trim();
        }
      } catch {
        // Ignore lookup failures and fall back to UTC.
      }
    }
    return 'UTC';
  }

  private async recordSyncedMapping(args: {
    userId: string;
    connection: IntervalsIcuPlanConnection;
    workout: SyncWorkout;
    snapshot: PlanDeliverySnapshot;
    mapping: SyncMapping | null;
    remoteEventId: string;
    remote: IntervalsIcuEvent | null;
    compiledStatus: 'LOSSLESS' | 'DEGRADED';
    payloadHash: string;
    issues: Array<{ code: string; path: string; severity: 'ERROR' | 'WARNING' }>;
    trigger: IntervalsPlanSyncTrigger;
    window: WeekWindow;
  }) {
    const now = new Date();
    await this.upsertMapping({
      id: args.mapping?.id,
      userId: args.userId,
      connectionId: args.connection.id,
      planWorkoutId: args.workout.id,
      externalEventId: args.remoteEventId,
      externalUid: cleanString(args.remote?.uid) ?? args.mapping?.externalUid ?? null,
      externalSourceKey: externalIdForIntervalsWorkout(args.workout.id),
      externalAthleteId:
        cleanString(args.remote?.athlete_id) ??
        cleanString(args.connection.externalAthleteId) ??
        null,
      origin: 'LOCAL',
      syncState: 'SYNCED',
      scheduledDate: args.snapshot.scheduledDate
        ? parseYmd(args.snapshot.scheduledDate)
        : null,
      lastLocalChecksum: args.payloadHash,
      lastRemoteChecksum: args.payloadHash,
      lastSyncedChecksum: args.payloadHash,
      deliveryQuality: args.compiledStatus,
      lastErrorCode: null,
      lastError: null,
      nextRetryAt: null,
      retryCount: 0,
      lastSeenAt: now,
      lastPushedAt: now,
      remoteDeletedAt: null,
      localDeletedAt: null,
      rawRemote: args.remote,
      metadata: {
        ...planSyncMetadata(args.mapping?.metadata),
        adapterVersion: INTERVALS_WORKOUT_ADAPTER_VERSION,
        deliveryState: 'SYNCED',
        planId: args.workout.planId ?? null,
        scheduledDate: args.snapshot.scheduledDate,
        window: args.window,
        trigger: args.trigger,
        remoteName: args.remote?.name ?? args.snapshot.name,
        warnings: args.issues,
        remoteUpdatedAt: args.remote?.updated ?? null,
      },
    });
  }

  private async readRemoteEvent(
    credential: IntervalsIcuApiCredential,
    id: string,
  ): Promise<IntervalsIcuEvent | null> {
    this.syncLock.assertHeld();
    try {
      const event = await this.intervalsIcuClient.getEvent(credential, id);
      this.syncLock.assertHeld();
      return event;
    } catch (error) {
      if (error instanceof IntervalsIcuApiError && error.status === 404) {
        return null;
      }
      throw error;
    }
  }

  private mappingMatchesConnection(
    mapping: SyncMapping,
    connection: IntervalsIcuPlanConnection,
  ): boolean {
    if (mapping.connectionId && mapping.connectionId !== connection.id) {
      return false;
    }
    const mappingAthlete = cleanString(mapping.externalAthleteId);
    const connAthlete = cleanString(connection.externalAthleteId);
    if (
      !mappingAthlete ||
      !connAthlete ||
      mappingAthlete === '0' ||
      connAthlete === '0'
    ) {
      return true;
    }
    return mappingAthlete.replace(/^i/, '') === connAthlete.replace(/^i/, '');
  }

  private async markTerminalConnectionBlocked(
    connectionId: string,
    userId: string,
    blockedReason: 'AUTH_REVOKED' | 'MISSING_PERMISSION',
    errorCode: string,
    message: string,
  ) {
    await this.providerConnections
      .model()
      .update({
        where: { id: connectionId },
        data: {
          status: 'INVALID',
          lastError: message,
        },
      })
      .catch(() => undefined);

    if (typeof this.prisma.$executeRawUnsafe === 'function') {
      await this.prisma
        .$executeRawUnsafe(
          `INSERT INTO t_external_plan_sync_state (
             connection_id, user_id, provider, blocked_reason, last_error_code, last_error, created_at, updated_at
           )
           VALUES ($1, $2, 'intervals_icu'::enum_third_party_provider, $3, $4, $5, NOW(), NOW())
           ON CONFLICT (connection_id) DO UPDATE
             SET blocked_reason = EXCLUDED.blocked_reason,
                 last_error_code = EXCLUDED.last_error_code,
                 last_error = EXCLUDED.last_error,
                 next_retry_at = NULL,
                 lease_token = NULL,
                 lease_expires_at = NULL,
                 updated_at = NOW()`,
          connectionId,
          userId,
          blockedReason,
          errorCode,
          message,
        )
        .catch(() => undefined);
    }
  }

  private async updateConnectionPlanSyncMetadata(
    connectionId: string,
    patch: Partial<IntervalsIcuPlanSyncMetadata>,
  ) {
    const connection = await this.providerConnections.model().findUnique({
      where: { id: connectionId },
      select: { metadata: true },
    });
    const metadata = intervalsIcuMetadataOf(connection);
    const planSync = intervalsIcuPlanSyncOf(metadata);
    await this.providerConnections.model().update({
      where: { id: connectionId },
      data: {
        metadata: intervalsIcuMetadataJson({
          ...metadata,
          planSync: {
            ...planSync,
            ...patch,
          },
        }),
      },
    });
  }

  private async upsertMapping(data: Record<string, unknown>) {
    this.syncLock.assertHeld();
    const id = cleanString(data.id);
    const existing = id
      ? await this.planSync.findMappingUnique({ where: { id } })
      : await this.findExistingMapping(data);
    const write = this.mappingWriteData(data);
    this.syncLock.assertHeld();
    if (existing) {
      return this.planSync.updateMapping({
        where: { id: existing.id },
        data: write as Prisma.PlanWorkoutExternalMappingUncheckedUpdateInput,
      });
    }
    return this.planSync.createMapping({
      data: {
        userId: String(data.userId),
        provider: PROVIDER,
        ...write,
      } as Prisma.PlanWorkoutExternalMappingUncheckedCreateInput,
    });
  }

  private async findExistingMapping(data: Record<string, unknown>) {
    const planWorkoutId = cleanString(data.planWorkoutId);
    if (planWorkoutId) {
      const byWorkout = await this.planSync.findMapping({
        where: {
          userId: data.userId as string,
          provider: PROVIDER,
          planWorkoutId,
        },
      });
      if (byWorkout) return byWorkout;
    }
    const remoteId = cleanString(data.externalEventId);
    if (!remoteId) return null;
    return this.planSync.findMapping({
      where: {
        userId: data.userId as string,
        provider: PROVIDER,
        externalEventId: remoteId,
      },
    });
  }

  private mappingWriteData(data: Record<string, unknown>) {
    const jsonFields = {
      ...(data.rawRemote !== undefined
        ? { rawRemote: jsonSafe(data.rawRemote) }
        : {}),
      ...(data.metadata !== undefined
        ? { metadata: jsonSafe(data.metadata) }
        : {}),
    };
    return {
      ...(data.connectionId !== undefined
        ? { connectionId: data.connectionId }
        : {}),
      ...(data.planWorkoutId !== undefined
        ? { planWorkoutId: data.planWorkoutId }
        : {}),
      ...(data.externalEventId !== undefined
        ? { externalEventId: data.externalEventId }
        : {}),
      ...(data.externalUid !== undefined
        ? { externalUid: data.externalUid }
        : {}),
      ...(data.externalSourceKey !== undefined
        ? { externalSourceKey: data.externalSourceKey }
        : {}),
      ...(data.externalAthleteId !== undefined
        ? { externalAthleteId: data.externalAthleteId }
        : {}),
      ...(data.origin !== undefined ? { origin: data.origin } : {}),
      ...(data.syncState !== undefined ? { syncState: data.syncState } : {}),
      ...(data.scheduledDate !== undefined
        ? { scheduledDate: data.scheduledDate }
        : {}),
      ...(data.deliveryQuality !== undefined
        ? { deliveryQuality: data.deliveryQuality }
        : {}),
      ...(data.lastErrorCode !== undefined
        ? { lastErrorCode: data.lastErrorCode }
        : {}),
      ...(data.nextRetryAt !== undefined
        ? { nextRetryAt: data.nextRetryAt }
        : {}),
      ...(data.retryCount !== undefined
        ? { retryCount: data.retryCount }
        : {}),
      ...(data.lastLocalChecksum !== undefined
        ? { lastLocalChecksum: data.lastLocalChecksum }
        : {}),
      ...(data.lastRemoteChecksum !== undefined
        ? { lastRemoteChecksum: data.lastRemoteChecksum }
        : {}),
      ...(data.lastSyncedChecksum !== undefined
        ? { lastSyncedChecksum: data.lastSyncedChecksum }
        : {}),
      ...(data.lastSeenAt !== undefined ? { lastSeenAt: data.lastSeenAt } : {}),
      ...(data.lastPulledAt !== undefined
        ? { lastPulledAt: data.lastPulledAt }
        : {}),
      ...(data.lastPushedAt !== undefined
        ? { lastPushedAt: data.lastPushedAt }
        : {}),
      ...(data.lastConflictAt !== undefined
        ? { lastConflictAt: data.lastConflictAt }
        : {}),
      ...(data.localDeletedAt !== undefined
        ? { localDeletedAt: data.localDeletedAt }
        : {}),
      ...(data.remoteDeletedAt !== undefined
        ? { remoteDeletedAt: data.remoteDeletedAt }
        : {}),
      ...(data.lastError !== undefined ? { lastError: data.lastError } : {}),
      ...jsonFields,
    };
  }

  private async updateMapping(
    id: string | null | undefined,
    data: Record<string, unknown>,
  ) {
    if (!id) return null;
    this.syncLock.assertHeld();
    return this.planSync.updateMapping({
      where: { id },
      data: this.mappingWriteData(
        data,
      ) as Prisma.PlanWorkoutExternalMappingUncheckedUpdateInput,
    });
  }
}

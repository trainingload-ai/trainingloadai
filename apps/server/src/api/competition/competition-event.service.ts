import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CompetitionEventSource,
  CompetitionGoalType,
  CompetitionImportance,
  CompetitionRevisionAction,
  CompetitionStatus,
  Prisma,
  SportType,
  ThirdPartyProvider,
} from '@prisma/client';
import { createHash } from 'crypto';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import { CompetitionRepository } from './persistence/competition.repository';
import type { CompetitionDb } from './persistence/competition-db';
import { SportCatalogService } from '@/sports/sport-catalog.service';
import {
  assertIanaTimezone,
  competitionDateToYmd,
  differenceInCompetitionDays,
  parseCompetitionYmd,
} from './competition-calendar.util';
import type {
  CompetitionEventMutationActor,
  CompetitionEventWriteInput,
  CreateCompetitionEventArgs,
} from './competition-event.types';
import type { UpdateCompetitionEventDto } from './dto/update-competition-event.dto';

const MAX_EVENT_DURATION_DAYS = 31;

type CompetitionEventRow = Prisma.CompetitionEventGetPayload<{
  include: { sportDefinition: { select: { code: true; displayName: true } } };
}>;

export type CompetitionEventResponse = {
  id: string;
  title: string;
  sportType: SportType;
  sportDefinitionCode: string | null;
  sportDefinition: { code: string; displayName: string } | null;
  distanceMeters: number | null;
  startDate: string;
  endDate: string | null;
  startTimeMinute: number | null;
  timezone: string | null;
  importance: CompetitionImportance;
  goalType: CompetitionGoalType;
  targetTimeSeconds: number | null;
  location: string | null;
  notes: string | null;
  status: CompetitionStatus;
  source: CompetitionEventSource;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type NormalizedCompetitionEventWriteData = {
  title: string;
  sportType: SportType;
  sportDefinitionCode: string | null;
  distanceMeters: number | null;
  startDate: Date;
  endDate: Date | null;
  startTimeMinute: number | null;
  timezone: string | null;
  importance: CompetitionImportance;
  goalType: CompetitionGoalType;
  targetTimeSeconds: number | null;
  location: string | null;
  notes: string | null;
};

export type CompetitionUpdateMergeSource = {
  title: string;
  sportType: SportType;
  sportDefinitionCode: string | null;
  distanceMeters: number | null;
  startDate: string;
  endDate: string | null;
  startTimeMinute: number | null;
  timezone: string | null;
  importance: CompetitionImportance;
  goalType: CompetitionGoalType;
  targetTimeSeconds: number | null;
  location: string | null;
  notes: string | null;
};

export type ValidateProposedCompetitionMutationArgs =
  | {
      userId: string;
      action: 'CREATE';
      input: CompetitionEventWriteInput;
      tx?: CompetitionDb;
    }
  | {
      userId: string;
      action: 'UPDATE';
      eventId: string;
      input: UpdateCompetitionEventDto;
      normalizePatch?: (
        existing: CompetitionEventResponse,
      ) => Promise<UpdateCompetitionEventDto> | UpdateCompetitionEventDto;
      tx?: CompetitionDb;
    }
  | {
      userId: string;
      action: 'CANCEL' | 'RESTORE' | 'DELETE';
      eventId: string;
      expectedVersion: number;
      tx?: CompetitionDb;
    };

export type ValidateProposedCompetitionMutationResult =
  | {
      action: 'CREATE';
      existing: null;
      normalized: NormalizedCompetitionEventWriteData;
    }
  | {
      action: 'UPDATE';
      existing: CompetitionEventResponse;
      normalized: NormalizedCompetitionEventWriteData;
    }
  | {
      action: 'CANCEL' | 'RESTORE' | 'DELETE';
      existing: CompetitionEventResponse;
      normalized: null;
    };

const eventInclude = {
  sportDefinition: { select: { code: true, displayName: true } },
} satisfies Prisma.CompetitionEventInclude;

function normalizedString(value: string | null | undefined) {
  if (value == null) return null;
  const normalized = value.trim();
  return normalized || null;
}

export function mergeCompetitionEventUpdateInput(
  before: CompetitionUpdateMergeSource,
  patch: Omit<UpdateCompetitionEventDto, 'expectedVersion'>,
): CompetitionEventWriteInput {
  const merged: CompetitionEventWriteInput = {
    title: patch.title !== undefined ? patch.title : before.title,
    sportType:
      patch.sportType !== undefined ? patch.sportType : before.sportType,
    sportDefinitionCode:
      patch.sportDefinitionCode !== undefined
        ? patch.sportDefinitionCode
        : before.sportDefinitionCode,
    distanceMeters:
      patch.distanceMeters !== undefined
        ? patch.distanceMeters
        : before.distanceMeters,
    startDate:
      patch.startDate !== undefined ? patch.startDate : before.startDate,
    endDate: patch.endDate !== undefined ? patch.endDate : before.endDate,
    startTimeMinute:
      patch.startTimeMinute !== undefined
        ? patch.startTimeMinute
        : before.startTimeMinute,
    timezone: patch.timezone !== undefined ? patch.timezone : before.timezone,
    importance:
      patch.importance !== undefined ? patch.importance : before.importance,
    goalType: patch.goalType !== undefined ? patch.goalType : before.goalType,
    targetTimeSeconds:
      patch.targetTimeSeconds !== undefined
        ? patch.targetTimeSeconds
        : before.targetTimeSeconds,
    location: patch.location !== undefined ? patch.location : before.location,
    notes: patch.notes !== undefined ? patch.notes : before.notes,
  };
  // Only auto-clear targetTimeSeconds when changing away from TARGET_TIME without
  // an explicit targetTimeSeconds value in the patch; explicit non-null values on
  // non-TARGET_TIME goals must be rejected by normalizeWriteInput rather than silently dropped.
  if (
    patch.targetTimeSeconds === undefined &&
    merged.goalType !== CompetitionGoalType.TARGET_TIME
  ) {
    merged.targetTimeSeconds = null;
  }
  return merged;
}

export function assertCompetitionStatusTransition(
  currentStatus: CompetitionStatus,
  restore: boolean,
  latest?: CompetitionEventResponse,
): void {
  const expectedStatus = restore
    ? CompetitionStatus.CANCELLED
    : CompetitionStatus.PLANNED;
  if (currentStatus !== expectedStatus) {
    throw new ConflictException({
      code: 'COMPETITION_EVENT_STATE_CONFLICT',
      message: restore
        ? 'Only cancelled competition events can be restored'
        : 'Only planned competition events can be cancelled',
      ...(latest ? { data: { latest } } : {}),
    });
  }
}

export function validateCompetitionEventWriteInputCore(
  input: CompetitionEventWriteInput,
): NormalizedCompetitionEventWriteData {
  const title = normalizedString(input.title);
  if (!title || title.length > 120) {
    throw new BadRequestException({
      code: 'COMPETITION_EVENT_INVALID_TITLE',
      message: 'title must contain between 1 and 120 characters',
    });
  }
  if (!Object.values(SportType).includes(input.sportType)) {
    throw new BadRequestException({
      code: 'COMPETITION_EVENT_INVALID_SPORT',
      message: 'sportType is invalid',
    });
  }
  if (!Object.values(CompetitionImportance).includes(input.importance)) {
    throw new BadRequestException({
      code: 'COMPETITION_EVENT_INVALID_IMPORTANCE',
      message: 'importance is invalid',
    });
  }
  if (!Object.values(CompetitionGoalType).includes(input.goalType)) {
    throw new BadRequestException({
      code: 'COMPETITION_EVENT_INVALID_TARGET',
      message: 'goalType is invalid',
    });
  }
  const distanceMeters = input.distanceMeters ?? null;
  if (
    distanceMeters != null &&
    (!Number.isFinite(distanceMeters) ||
      distanceMeters <= 0 ||
      distanceMeters > 1_000_000)
  ) {
    throw new BadRequestException({
      code: 'COMPETITION_EVENT_INVALID_DISTANCE',
      message: 'distanceMeters must be greater than 0 and no more than 1000000',
    });
  }
  const startDate = parseCompetitionYmd(input.startDate, 'startDate');
  const endDate = input.endDate
    ? parseCompetitionYmd(input.endDate, 'endDate')
    : null;
  if (endDate && endDate < startDate) {
    throw new BadRequestException({
      code: 'COMPETITION_EVENT_INVALID_DATE',
      message: 'endDate cannot precede startDate',
    });
  }
  if (
    endDate &&
    differenceInCompetitionDays(endDate, startDate) > MAX_EVENT_DURATION_DAYS
  ) {
    throw new BadRequestException({
      code: 'COMPETITION_EVENT_INVALID_DATE',
      message: `competition event cannot span more than ${MAX_EVENT_DURATION_DAYS} days`,
    });
  }
  const timezone = normalizedString(input.timezone);
  const startTimeMinute = input.startTimeMinute ?? null;
  if (
    startTimeMinute != null &&
    (!Number.isInteger(startTimeMinute) ||
      startTimeMinute < 0 ||
      startTimeMinute > 1439)
  ) {
    throw new BadRequestException({
      code: 'COMPETITION_EVENT_INVALID_TIME',
      message: 'startTimeMinute must be an integer from 0 to 1439',
    });
  }
  if ((startTimeMinute == null) !== (timezone == null)) {
    throw new BadRequestException({
      code: 'COMPETITION_EVENT_INVALID_TIMEZONE',
      message:
        'startTimeMinute and timezone must be provided or cleared together',
    });
  }
  assertIanaTimezone(timezone);
  const targetTimeSeconds = input.targetTimeSeconds ?? null;
  if (
    targetTimeSeconds != null &&
    (!Number.isInteger(targetTimeSeconds) ||
      targetTimeSeconds <= 0 ||
      targetTimeSeconds > 31_536_000)
  ) {
    throw new BadRequestException({
      code: 'COMPETITION_EVENT_INVALID_TARGET',
      message: 'targetTimeSeconds is outside the supported range',
    });
  }
  if (
    (input.goalType === CompetitionGoalType.TARGET_TIME &&
      targetTimeSeconds == null) ||
    (input.goalType !== CompetitionGoalType.TARGET_TIME &&
      targetTimeSeconds != null)
  ) {
    throw new BadRequestException({
      code: 'COMPETITION_EVENT_INVALID_TARGET',
      message:
        'targetTimeSeconds is required only when goalType is TARGET_TIME',
    });
  }

  const sportDefinitionCode = normalizedString(input.sportDefinitionCode);
  const location = normalizedString(input.location);
  const notes = normalizedString(input.notes);
  if (location && location.length > 240) {
    throw new BadRequestException({
      code: 'COMPETITION_EVENT_INVALID_LOCATION',
      message: 'location cannot exceed 240 characters',
    });
  }
  if (notes && notes.length > 4000) {
    throw new BadRequestException({
      code: 'COMPETITION_EVENT_INVALID_NOTES',
      message: 'notes cannot exceed 4000 characters',
    });
  }

  return {
    title,
    sportType: input.sportType,
    sportDefinitionCode,
    distanceMeters,
    startDate,
    endDate,
    startTimeMinute,
    timezone,
    importance: input.importance,
    goalType: input.goalType,
    targetTimeSeconds,
    location,
    notes,
  };
}

function canonicalJson(value: unknown): string {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

@Injectable()
export class CompetitionEventService {
  constructor(
    private readonly competitions: CompetitionRepository,
    private readonly sports: SportCatalogService,
  ) {}

  async list(args: {
    userId: string;
    startDate: string;
    endDate: string;
    status?: CompetitionStatus;
    includeCancelled?: boolean;
  }) {
    const startDate = parseCompetitionYmd(args.startDate, 'startDate');
    const endDate = parseCompetitionYmd(args.endDate, 'endDate');
    if (endDate < startDate)
      this.invalidDate('endDate cannot precede startDate');
    if (differenceInCompetitionDays(endDate, startDate) > 400) {
      this.invalidDate('competition event query range cannot exceed 400 days');
    }

    const events = await this.competitions.findEvents({
      where: {
        userId: args.userId,
        deletedAt: null,
        ...(args.status
          ? { status: args.status }
          : args.includeCancelled
            ? {
                status: {
                  in: [
                    CompetitionStatus.PLANNED,
                    CompetitionStatus.COMPLETED,
                    CompetitionStatus.CANCELLED,
                  ],
                },
              }
            : {
                status: {
                  in: [CompetitionStatus.PLANNED, CompetitionStatus.COMPLETED],
                },
              }),
        startDate: { lte: endDate },
        OR: [
          { endDate: null, startDate: { gte: startDate } },
          { endDate: { gte: startDate } },
        ],
      },
      orderBy: [
        { startDate: 'asc' },
        { importance: 'desc' },
        { createdAt: 'asc' },
      ],
      include: eventInclude,
    });
    return { events: events.map((event) => this.toResponse(event)) };
  }

  async getById(userId: string, eventId: string) {
    const event = await this.findOwnedEvent(userId, eventId);
    return this.toResponse(event);
  }

  async findByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
    tx?: CompetitionDb,
  ) {
    const normalizedKey = normalizedString(idempotencyKey)?.slice(0, 200);
    if (!normalizedKey) return null;
    const existing = await this.competitions.findEventUnique(
      {
        where: {
          userId_idempotencyKey: { userId, idempotencyKey: normalizedKey },
        },
        include: eventInclude,
      },
      tx,
    );
    return existing ? this.toResponse(existing) : null;
  }

  async create(
    userId: string,
    args: CreateCompetitionEventArgs,
    tx?: CompetitionDb,
  ) {
    const normalizedKey =
      normalizedString(args.idempotencyKey)?.slice(0, 200) ?? null;
    const data = await this.normalizeWriteInput(args.input);
    const idempotencyHash = normalizedKey
      ? createHash('sha256').update(canonicalJson(data)).digest('hex')
      : null;

    if (normalizedKey) {
      const existing = await this.competitions.findEventUnique(
        {
          where: {
            userId_idempotencyKey: { userId, idempotencyKey: normalizedKey },
          },
          include: eventInclude,
        },
        tx,
      );
      if (existing) {
        if (existing.idempotencyHash !== idempotencyHash) {
          throw new ConflictException({
            code: 'COMPETITION_EVENT_IDEMPOTENCY_CONFLICT',
            message:
              'Idempotency-Key was already used with a different payload',
          });
        }
        return this.toResponse(existing);
      }
    }

    try {
      const created = await this.competitions.runTransaction(async (tx) => {
        await acquireHashtextAdvisoryXactLock(tx, userId);
        const event = await this.competitions.createEvent(
          {
            data: {
              userId,
              ...data,
              source: args.source,
              idempotencyKey: normalizedKey,
              idempotencyHash,
            },
            include: eventInclude,
          },
          tx,
        );
        await this.competitions.createRevision(
          {
            data: {
              eventId: event.id,
              userId,
              eventVersion: event.version,
              action: CompetitionRevisionAction.CREATED,
              actorType: args.actorType,
              requestId: normalizedString(args.requestId),
              after: this.toSnapshot(event),
            },
          },
          tx,
        );
        return event;
      }, tx);
      return this.toResponse(created);
    } catch (error) {
      if (normalizedKey && this.isUniqueConstraint(error)) {
        const existing = await this.competitions.findEventUnique(
          {
            where: {
              userId_idempotencyKey: { userId, idempotencyKey: normalizedKey },
            },
            include: eventInclude,
          },
          tx,
        );
        if (existing?.idempotencyHash === idempotencyHash)
          return this.toResponse(existing);
      }
      throw error;
    }
  }

  async validateWriteInput(
    input: CompetitionEventWriteInput,
  ): Promise<NormalizedCompetitionEventWriteData> {
    return this.normalizeWriteInput(input);
  }

  async validateProposedMutation(
    args: ValidateProposedCompetitionMutationArgs,
  ): Promise<ValidateProposedCompetitionMutationResult> {
    if (args.action === 'CREATE') {
      const normalized = await this.normalizeWriteInput(args.input);
      return { action: 'CREATE', existing: null, normalized };
    }

    const before = await this.findOwnedEvent(
      args.userId,
      args.eventId,
      args.tx,
    );
    const expectedVersion =
      args.action === 'UPDATE'
        ? args.input.expectedVersion
        : args.expectedVersion;
    if (before.version !== expectedVersion) this.versionConflict(before);

    const existing = this.toResponse(before);

    if (args.action === 'UPDATE') {
      const effectiveInput = args.normalizePatch
        ? await args.normalizePatch(existing)
        : args.input;
      const { expectedVersion: _version, ...patch } = effectiveInput;
      const merged = this.buildMergedUpdateInput(before, patch);
      const normalized = await this.normalizeWriteInput(merged);
      return { action: 'UPDATE', existing, normalized };
    }

    if (args.action === 'CANCEL' || args.action === 'RESTORE') {
      assertCompetitionStatusTransition(
        before.status,
        args.action === 'RESTORE',
        existing,
      );
    }

    return { action: args.action, existing, normalized: null };
  }

  async update(args: {
    userId: string;
    eventId: string;
    input: UpdateCompetitionEventDto;
    actorType: CompetitionEventMutationActor;
    requestId?: string | null;
    tx?: CompetitionDb;
  }) {
    const { expectedVersion, ...patch } = args.input;
    const before = await this.findOwnedEvent(
      args.userId,
      args.eventId,
      args.tx,
    );
    if (before.version !== expectedVersion) this.versionConflict(before);

    const merged = this.buildMergedUpdateInput(before, patch);
    const data = await this.normalizeWriteInput(merged);
    return this.updateWithRevision({
      userId: args.userId,
      eventId: args.eventId,
      expectedVersion,
      before,
      data,
      action: CompetitionRevisionAction.UPDATED,
      actorType: args.actorType,
      requestId: args.requestId,
      tx: args.tx,
    });
  }

  async cancelOrRestore(args: {
    userId: string;
    eventId: string;
    expectedVersion: number;
    restore: boolean;
    actorType: CompetitionEventMutationActor;
    requestId?: string | null;
    tx?: CompetitionDb;
  }) {
    const before = await this.findOwnedEvent(
      args.userId,
      args.eventId,
      args.tx,
    );
    if (before.version !== args.expectedVersion) this.versionConflict(before);
    assertCompetitionStatusTransition(
      before.status,
      args.restore,
      this.toResponse(before),
    );
    return this.updateWithRevision({
      userId: args.userId,
      eventId: args.eventId,
      expectedVersion: args.expectedVersion,
      before,
      data: {
        status: args.restore
          ? CompetitionStatus.PLANNED
          : CompetitionStatus.CANCELLED,
      },
      action: args.restore
        ? CompetitionRevisionAction.RESTORED
        : CompetitionRevisionAction.CANCELLED,
      actorType: args.actorType,
      requestId: args.requestId,
      tx: args.tx,
    });
  }

  async softDelete(args: {
    userId: string;
    eventId: string;
    expectedVersion: number;
    actorType: CompetitionEventMutationActor;
    requestId?: string | null;
    tx?: CompetitionDb;
  }) {
    const before = await this.findOwnedEvent(
      args.userId,
      args.eventId,
      args.tx,
    );
    if (before.version !== args.expectedVersion) this.versionConflict(before);
    return this.updateWithRevision({
      userId: args.userId,
      eventId: args.eventId,
      expectedVersion: args.expectedVersion,
      before,
      data: { deletedAt: new Date() },
      action: CompetitionRevisionAction.DELETED,
      actorType: args.actorType,
      requestId: args.requestId,
      tx: args.tx,
    });
  }

  /**
   * Idempotently upserts an imported competition event keyed by
   * (userId, externalProvider, externalEventId). Never modifies local MANUAL/AI events.
   */
  async upsertExternalEvent(args: {
    userId: string;
    externalProvider: ThirdPartyProvider;
    externalEventId: string;
    input: CompetitionEventWriteInput;
    actorType?: CompetitionEventMutationActor;
    requestId?: string | null;
    tx?: CompetitionDb;
  }): Promise<{
    action: 'created' | 'updated' | 'restored' | 'unchanged' | 'skipped';
    event: ReturnType<CompetitionEventService['toResponse']>;
  }> {
    const externalEventId = normalizedString(args.externalEventId);
    if (!externalEventId) {
      throw new BadRequestException({
        code: 'COMPETITION_EVENT_INVALID_EXTERNAL_ID',
        message: 'externalEventId is required',
      });
    }
    const actorType = args.actorType ?? 'IMPORT';

    const resolvedSportCode = await this.resolveOptionalSportDefinitionCode(
      args.input.sportType,
      args.input.sportDefinitionCode,
    );

    const existing = await this.competitions.findEvent(
      {
        where: {
          userId: args.userId,
          externalProvider: args.externalProvider,
          externalEventId,
        },
        include: eventInclude,
      },
      args.tx,
    );

    if (existing && existing.source !== CompetitionEventSource.IMPORTED) {
      return { action: 'skipped', event: this.toResponse(existing) };
    }

    const mergedInput: CompetitionEventWriteInput = {
      ...args.input,
      sportDefinitionCode: resolvedSportCode,
      // Preserve athlete-configured goal/target/location on updates when the remote provider lacks them.
      goalType: existing ? existing.goalType : args.input.goalType,
      targetTimeSeconds: existing
        ? existing.targetTimeSeconds
        : args.input.targetTimeSeconds,
      location:
        args.input.location !== undefined && args.input.location !== null
          ? args.input.location
          : (existing?.location ?? null),
    };
    const data = await this.normalizeWriteInput(mergedInput);

    if (!existing) {
      try {
        const created = await this.competitions.runTransaction(async (tx) => {
          await acquireHashtextAdvisoryXactLock(tx, args.userId);
          const event = await this.competitions.createEvent(
            {
              data: {
                userId: args.userId,
                ...data,
                source: CompetitionEventSource.IMPORTED,
                externalProvider: args.externalProvider,
                externalEventId,
              },
              include: eventInclude,
            },
            tx,
          );
          await this.competitions.createRevision(
            {
              data: {
                eventId: event.id,
                userId: args.userId,
                eventVersion: event.version,
                action: CompetitionRevisionAction.CREATED,
                actorType,
                requestId: normalizedString(args.requestId),
                after: this.toSnapshot(event),
              },
            },
            tx,
          );
          return event;
        }, args.tx);
        return { action: 'created', event: this.toResponse(created) };
      } catch (error) {
        if (this.isUniqueConstraint(error)) {
          const raced = await this.competitions.findEvent(
            {
              where: {
                userId: args.userId,
                externalProvider: args.externalProvider,
                externalEventId,
              },
              include: eventInclude,
            },
            args.tx,
          );
          if (raced) {
            return { action: 'unchanged', event: this.toResponse(raced) };
          }
        }
        throw error;
      }
    }

    if (existing.deletedAt != null) {
      const restored = await this.competitions.runTransaction(async (tx) => {
        await acquireHashtextAdvisoryXactLock(tx, args.userId);
        const updated = await this.competitions.updateEvents(
          {
            where: {
              id: existing.id,
              userId: args.userId,
              version: existing.version,
            },
            data: {
              ...data,
              status: CompetitionStatus.PLANNED,
              deletedAt: null,
              version: { increment: 1 },
            },
          },
          tx,
        );
        if (updated.count !== 1) {
          const latest = await this.competitions.findEventUniqueOrThrow(
            { where: { id: existing.id }, include: eventInclude },
            tx,
          );
          return latest;
        }
        const event = await this.competitions.findEventUniqueOrThrow(
          { where: { id: existing.id }, include: eventInclude },
          tx,
        );
        await this.competitions.createRevision(
          {
            data: {
              eventId: event.id,
              userId: args.userId,
              eventVersion: event.version,
              action: CompetitionRevisionAction.RESTORED,
              actorType,
              requestId: normalizedString(args.requestId),
              before: this.toSnapshot(existing),
              after: this.toSnapshot(event),
            },
          },
          tx,
        );
        return event;
      }, args.tx);
      return { action: 'restored', event: this.toResponse(restored) };
    }

    const unchanged =
      existing.title === data.title &&
      existing.sportType === data.sportType &&
      (existing.sportDefinitionCode ?? null) ===
        (data.sportDefinitionCode ?? null) &&
      (existing.distanceMeters ?? null) === (data.distanceMeters ?? null) &&
      competitionDateToYmd(existing.startDate) ===
        competitionDateToYmd(data.startDate) &&
      competitionDateToYmd(existing.endDate) ===
        competitionDateToYmd(data.endDate) &&
      (existing.startTimeMinute ?? null) === (data.startTimeMinute ?? null) &&
      (existing.timezone ?? null) === (data.timezone ?? null) &&
      existing.importance === data.importance &&
      (existing.notes ?? null) === (data.notes ?? null);

    if (unchanged) {
      return { action: 'unchanged', event: this.toResponse(existing) };
    }

    const updated = await this.updateWithRevision({
      userId: args.userId,
      eventId: existing.id,
      expectedVersion: existing.version,
      before: existing,
      data,
      action: CompetitionRevisionAction.UPDATED,
      actorType,
      requestId: args.requestId,
      tx: args.tx,
    });
    return { action: 'updated', event: updated };
  }

  /**
   * Soft-deletes imported competition events belonging to a specific user and
   * external provider/event IDs. Manual and AI-created events are never touched.
   */
  async softDeleteExternalEvents(args: {
    userId: string;
    externalProvider: ThirdPartyProvider;
    externalEventIds: string[];
    actorType?: CompetitionEventMutationActor;
    requestId?: string | null;
    tx?: CompetitionDb;
  }): Promise<{ deletedCount: number }> {
    const uniqueIds = Array.from(
      new Set(
        args.externalEventIds
          .map((id) => normalizedString(id))
          .filter((id): id is string => Boolean(id)),
      ),
    );
    if (uniqueIds.length === 0) return { deletedCount: 0 };

    const targets = await this.competitions.findEvents(
      {
        where: {
          userId: args.userId,
          externalProvider: args.externalProvider,
          externalEventId: { in: uniqueIds },
          source: CompetitionEventSource.IMPORTED,
          deletedAt: null,
        },
        include: eventInclude,
      },
      args.tx,
    );

    let deletedCount = 0;
    for (const target of targets) {
      await this.updateWithRevision({
        userId: args.userId,
        eventId: target.id,
        expectedVersion: target.version,
        before: target,
        data: { deletedAt: new Date() },
        action: CompetitionRevisionAction.DELETED,
        actorType: args.actorType ?? 'IMPORT',
        requestId: args.requestId,
        tx: args.tx,
      });
      deletedCount += 1;
    }
    return { deletedCount };
  }

  /**
   * Soft-deletes imported competition events within [oldest, newest] that are no
   * longer present in the remote provider snapshot.
   */
  async reconcileExternalEventsInRange(args: {
    userId: string;
    externalProvider: ThirdPartyProvider;
    oldest: string;
    newest: string;
    seenExternalEventIds: Set<string>;
    actorType?: CompetitionEventMutationActor;
    requestId?: string | null;
    tx?: CompetitionDb;
  }): Promise<{ deletedCount: number }> {
    const startDate = parseCompetitionYmd(args.oldest, 'startDate');
    const endDate = parseCompetitionYmd(args.newest, 'endDate');
    const rows = await this.competitions.findEvents(
      {
        where: {
          userId: args.userId,
          externalProvider: args.externalProvider,
          source: CompetitionEventSource.IMPORTED,
          externalEventId: { not: null },
          deletedAt: null,
          startDate: { gte: startDate, lte: endDate },
        },
        include: eventInclude,
      },
      args.tx,
    );
    const missingIds = rows
      .map((row) => row.externalEventId)
      .filter(
        (id): id is string =>
          Boolean(id) && !args.seenExternalEventIds.has(id!),
      );
    if (missingIds.length === 0) return { deletedCount: 0 };
    return this.softDeleteExternalEvents({
      userId: args.userId,
      externalProvider: args.externalProvider,
      externalEventIds: missingIds,
      actorType: args.actorType ?? 'IMPORT',
      requestId: args.requestId,
      tx: args.tx,
    });
  }

  private async resolveOptionalSportDefinitionCode(
    sportType: SportType,
    code?: string | null,
  ): Promise<string | null> {
    const normalized = normalizedString(code);
    if (!normalized) return null;
    try {
      const sport = await this.sports.get(normalized);
      return sport?.active && sport.family === sportType ? normalized : null;
    } catch {
      return null;
    }
  }

  private async updateWithRevision(args: {
    userId: string;
    eventId: string;
    expectedVersion: number;
    before: CompetitionEventRow;
    data: Prisma.CompetitionEventUpdateManyMutationInput;
    action: CompetitionRevisionAction;
    actorType: CompetitionEventMutationActor;
    requestId?: string | null;
    tx?: CompetitionDb;
  }) {
    return this.competitions.runTransaction(async (tx) => {
      await acquireHashtextAdvisoryXactLock(tx, args.userId);
      const updated = await this.competitions.updateEvents(
        {
          where: {
            id: args.eventId,
            userId: args.userId,
            version: args.expectedVersion,
            deletedAt: null,
          },
          data: { ...args.data, version: { increment: 1 } },
        },
        tx,
      );
      if (updated.count !== 1) {
        const latest = await this.competitions.findEvent(
          {
            where: { id: args.eventId, userId: args.userId, deletedAt: null },
            include: eventInclude,
          },
          tx,
        );
        if (!latest) this.notFound();
        this.versionConflict(latest);
      }
      const event = await this.competitions.findEventUniqueOrThrow(
        {
          where: { id: args.eventId },
          include: eventInclude,
        },
        tx,
      );
      await this.competitions.createRevision(
        {
          data: {
            eventId: event.id,
            userId: args.userId,
            eventVersion: event.version,
            action: args.action,
            actorType: args.actorType,
            requestId: normalizedString(args.requestId),
            before: this.toSnapshot(args.before),
            after: this.toSnapshot(event),
          },
        },
        tx,
      );
      return this.toResponse(event);
    }, args.tx);
  }

  private buildMergedUpdateInput(
    before: CompetitionEventRow,
    patch: Omit<UpdateCompetitionEventDto, 'expectedVersion'>,
  ): CompetitionEventWriteInput {
    return mergeCompetitionEventUpdateInput(
      {
        title: before.title,
        sportType: before.sportType,
        sportDefinitionCode: before.sportDefinitionCode,
        distanceMeters: before.distanceMeters,
        startDate: competitionDateToYmd(before.startDate)!,
        endDate: competitionDateToYmd(before.endDate),
        startTimeMinute: before.startTimeMinute,
        timezone: before.timezone,
        importance: before.importance,
        goalType: before.goalType,
        targetTimeSeconds: before.targetTimeSeconds,
        location: before.location,
        notes: before.notes,
      },
      patch,
    );
  }

  private async normalizeWriteInput(
    input: CompetitionEventWriteInput,
  ): Promise<NormalizedCompetitionEventWriteData> {
    const data = validateCompetitionEventWriteInputCore(input);
    if (data.sportDefinitionCode) {
      const sport = await this.sports.get(data.sportDefinitionCode);
      if (!sport?.active || sport.family !== data.sportType) {
        throw new BadRequestException({
          code: 'COMPETITION_EVENT_INVALID_SPORT_DEFINITION',
          message: 'sportDefinitionCode must be active and match sportType',
        });
      }
    }
    return data;
  }

  private async findOwnedEvent(
    userId: string,
    eventId: string,
    tx?: CompetitionDb,
  ) {
    const event = await this.competitions.findEvent(
      {
        where: { id: eventId, userId, deletedAt: null },
        include: eventInclude,
      },
      tx,
    );
    if (!event) this.notFound();
    return event;
  }

  private toResponse(event: CompetitionEventRow): CompetitionEventResponse {
    return {
      id: event.id,
      title: event.title,
      sportType: event.sportType,
      sportDefinitionCode: event.sportDefinitionCode,
      sportDefinition: event.sportDefinition,
      distanceMeters: event.distanceMeters,
      startDate: competitionDateToYmd(event.startDate)!,
      endDate: competitionDateToYmd(event.endDate),
      startTimeMinute: event.startTimeMinute,
      timezone: event.timezone,
      importance: event.importance,
      goalType: event.goalType,
      targetTimeSeconds: event.targetTimeSeconds,
      location: event.location,
      notes: event.notes,
      status: event.status,
      source: event.source,
      version: event.version,
      createdAt: event.createdAt.toISOString(),
      updatedAt: event.updatedAt.toISOString(),
    };
  }

  private toSnapshot(event: CompetitionEventRow): Prisma.InputJsonObject {
    return this.toResponse(event) as unknown as Prisma.InputJsonObject;
  }

  private versionConflict(event: CompetitionEventRow): never {
    throw new ConflictException({
      code: 'COMPETITION_EVENT_VERSION_CONFLICT',
      message: 'Competition event was changed by another request',
      data: { latest: this.toResponse(event) },
    });
  }

  private invalidDate(message: string): never {
    throw new BadRequestException({
      code: 'COMPETITION_EVENT_INVALID_DATE',
      message,
    });
  }

  private notFound(): never {
    throw new NotFoundException({
      code: 'COMPETITION_EVENT_NOT_FOUND',
      message: 'Competition event was not found',
    });
  }

  private isUniqueConstraint(error: unknown) {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    );
  }
}

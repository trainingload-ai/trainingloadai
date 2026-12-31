import {
  BadRequestException,
  ConflictException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import {
  CompetitionGoalType,
  CompetitionImportance,
  CompetitionStatus,
  SportType,
} from '@prisma/client';
import type {
  CoachPendingEntityProposal,
  CompetitionFieldChange,
} from '@shared/coach-pending-proposal';
import { assertIanaTimezone } from '@/api/competition/competition-calendar.util';
import {
  assertCompetitionStatusTransition,
  mergeCompetitionEventUpdateInput,
  validateCompetitionEventWriteInputCore,
} from '@/api/competition/competition-event.service';
import {
  aiToolError,
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolContext,
  type AiToolDef,
  type JsonSchemaObject,
} from '../tool.types';

export type CompetitionProposeMutationInput = {
  action: 'CREATE' | 'UPDATE' | 'CANCEL' | 'RESTORE' | 'DELETE';
  eventId?: string;
  expectedVersion?: number;
  title?: string;
  sportType?:
    | 'RUN'
    | 'CYCLING'
    | 'SWIM'
    | 'STRETCHING'
    | 'STRENGTH'
    | 'UNKNOWN';
  sportDefinitionCode?: string | null;
  distanceMeters?: number | null;
  startDate?: string;
  endDate?: string | null;
  startTimeMinute?: number | null;
  timezone?: string | null;
  importance?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  goalType?: 'FINISH' | 'TARGET_TIME' | 'PERFORMANCE' | 'EXPERIENCE';
  targetTimeSeconds?: number | null;
  location?: string | null;
  notes?: string | null;
  rationale?: string;
};

type Input = CompetitionProposeMutationInput;

export type CompetitionEventProposalSnapshot = {
  title: string;
  startDate: string;
  endDate?: string | null;
  sportType?: string;
  sportDefinitionCode?: string | null;
  distanceMeters?: number | null;
  startTimeMinute?: number | null;
  timezone?: string | null;
  importance?: string;
  goalType?: string;
  targetTimeSeconds?: number | null;
  location?: string | null;
  notes?: string | null;
  version?: number;
  status?: string;
};

export type PreparedCompetitionProposal = {
  existing: CompetitionEventProposalSnapshot | null;
  normalizedInput: CompetitionProposeMutationInput;
  autoFilledTimezone: string | null;
};

export type CompetitionProposeMutationOutput = {
  kind: 'pending_entity_proposal';
  status: 'PENDING_UI_CONFIRMATION';
  category: 'competitions';
  proposal: CoachPendingEntityProposal;
  instruction: string;
};

function isValidStartTimeMinute(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 1439
  );
}

export async function resolveAthleteDefaultCompetitionTimezone(
  ctx: AiToolContext,
  userId?: string | null,
): Promise<string | null> {
  const tryValidIana = (raw: string | null | undefined): string | null => {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (!trimmed) return null;
    try {
      assertIanaTimezone(trimmed);
      return trimmed;
    } catch {
      return null;
    }
  };

  const fromTurn = tryValidIana(ctx?.currentTurnCalendar?.timezone);
  if (fromTurn) return fromTurn;

  if (userId && typeof ctx?.userService?.getPreferredTimezone === 'function') {
    try {
      const preferred = await ctx.userService.getPreferredTimezone(userId);
      const validPreferred = tryValidIana(preferred);
      if (validPreferred) return validPreferred;
    } catch {
      return null;
    }
  }

  return null;
}

export async function applyCompetitionCreateNormalization(args: {
  ctx: AiToolContext;
  userId?: string | null;
  input: CompetitionProposeMutationInput;
}): Promise<{
  normalizedInput: CompetitionProposeMutationInput;
  autoFilledTimezone: string | null;
}> {
  const { ctx, userId, input } = args;
  const normalizedInput: CompetitionProposeMutationInput = { ...input };
  let autoFilledTimezone: string | null = null;

  // Rule N4 (2A): CREATE with startTimeMinute and omitted timezone auto-fills the
  // athlete's valid default IANA timezone, or fails explicitly when none is available.
  if (
    isValidStartTimeMinute(normalizedInput.startTimeMinute) &&
    normalizedInput.timezone === undefined
  ) {
    const defaultTz = await resolveAthleteDefaultCompetitionTimezone(
      ctx,
      userId,
    );
    if (!defaultTz) {
      throw new BadRequestException({
        code: 'COMPETITION_EVENT_INVALID_TIMEZONE',
        message:
          'startTimeMinute and timezone must be provided or cleared together. No valid default athlete timezone is available; provide an explicit IANA timezone or omit startTimeMinute.',
      });
    }
    normalizedInput.timezone = defaultTz;
    autoFilledTimezone = defaultTz;
  }

  return { normalizedInput, autoFilledTimezone };
}

export async function applyCompetitionUpdateNormalization(args: {
  ctx: AiToolContext;
  userId?: string | null;
  input: CompetitionProposeMutationInput;
  existing: CompetitionEventProposalSnapshot;
}): Promise<{
  normalizedInput: CompetitionProposeMutationInput;
  autoFilledTimezone: string | null;
}> {
  const { ctx, userId, input, existing } = args;
  const normalizedInput: CompetitionProposeMutationInput = { ...input };
  let autoFilledTimezone: string | null = null;

  // Rule N1 (1E): UPDATE changing goalType away from TARGET_TIME without explicit
  // targetTimeSeconds sets targetTimeSeconds to null so proposal payload and preview stay aligned.
  if (
    normalizedInput.goalType !== undefined &&
    normalizedInput.goalType !== CompetitionGoalType.TARGET_TIME &&
    normalizedInput.targetTimeSeconds === undefined &&
    existing.targetTimeSeconds != null
  ) {
    normalizedInput.targetTimeSeconds = null;
  }

  // Rule N2 (2D clear startTimeMinute only): clearing startTimeMinute without explicit
  // timezone pairs timezone: null so proposal payload and preview stay aligned.
  if (
    normalizedInput.startTimeMinute === null &&
    normalizedInput.timezone === undefined &&
    existing.timezone != null
  ) {
    normalizedInput.timezone = null;
  }

  // Rule N3: changing sportType without explicit sportDefinitionCode clears any existing
  // sportDefinitionCode that belonged to the previous sport family.
  if (
    normalizedInput.sportType !== undefined &&
    existing.sportType !== undefined &&
    normalizedInput.sportType !== existing.sportType &&
    normalizedInput.sportDefinitionCode === undefined &&
    existing.sportDefinitionCode != null
  ) {
    normalizedInput.sportDefinitionCode = null;
  }

  // Rule N4 (2C startTimeMinute only): setting a valid startTimeMinute when neither patch
  // nor existing event has a timezone auto-fills the athlete's valid default IANA timezone.
  if (
    isValidStartTimeMinute(normalizedInput.startTimeMinute) &&
    normalizedInput.timezone === undefined &&
    !existing.timezone
  ) {
    const defaultTz = await resolveAthleteDefaultCompetitionTimezone(
      ctx,
      userId,
    );
    if (!defaultTz) {
      throw new BadRequestException({
        code: 'COMPETITION_EVENT_INVALID_TIMEZONE',
        message:
          'startTimeMinute and timezone must be provided or cleared together. No valid default athlete timezone is available; provide an explicit IANA timezone or omit startTimeMinute.',
      });
    }
    normalizedInput.timezone = defaultTz;
    autoFilledTimezone = defaultTz;
  }

  return { normalizedInput, autoFilledTimezone };
}

function extractCompetitionValidationError(error: unknown): {
  code: string;
  message: string;
} {
  if (error instanceof HttpException) {
    const response = error.getResponse();
    if (response && typeof response === 'object') {
      const rec = response as Record<string, unknown>;
      const code =
        typeof rec.code === 'string' && rec.code.trim()
          ? rec.code
          : 'INVALID_INPUT';
      const rawMessage =
        typeof rec.message === 'string'
          ? rec.message
          : Array.isArray(rec.message)
            ? rec.message.join('; ')
            : error.message;
      return {
        code,
        message: formatCompetitionErrorForModel(code, rawMessage),
      };
    }
  }
  return {
    code: 'INVALID_INPUT',
    message: error instanceof Error ? error.message : String(error),
  };
}

function formatCompetitionErrorForModel(code: string, message: string): string {
  if (
    code === 'COMPETITION_EVENT_INVALID_TARGET' &&
    message ===
      'targetTimeSeconds is required only when goalType is TARGET_TIME'
  ) {
    return `${message}. Provide a positive integer targetTimeSeconds when goalType is TARGET_TIME, or set goalType to FINISH/PERFORMANCE/EXPERIENCE and omit or clear targetTimeSeconds.`;
  }
  if (
    code === 'COMPETITION_EVENT_INVALID_TIMEZONE' &&
    message ===
      'startTimeMinute and timezone must be provided or cleared together'
  ) {
    return `${message}. Omit timezone when startTimeMinute is unknown, provide both startTimeMinute and a valid IANA timezone, or clear both together.`;
  }
  if (code === 'COMPETITION_EVENT_VERSION_CONFLICT') {
    return `${message}. Read the latest event via competition.events.list before retrying.`;
  }
  return message;
}

function assertBasicActionInput(input: CompetitionProposeMutationInput): void {
  if (input.action === 'CREATE') {
    if (
      input.title === undefined ||
      input.sportType === undefined ||
      input.importance === undefined ||
      input.goalType === undefined ||
      input.startDate === undefined
    ) {
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message:
          'CREATE requires title, sportType, startDate, importance, and goalType.',
      });
    }
  } else if (
    !input.eventId ||
    !Number.isInteger(input.expectedVersion) ||
    input.expectedVersion! < 1
  ) {
    throw new BadRequestException({
      code: 'INVALID_INPUT',
      message:
        'UPDATE/CANCEL/RESTORE/DELETE require eventId and expectedVersion from competition.events.list.',
    });
  }
}

async function prepareCompetitionProposalInTool(
  ctx: AiToolContext,
  input: CompetitionProposeMutationInput,
): Promise<PreparedCompetitionProposal> {
  assertBasicActionInput(input);

  if (typeof ctx?.coachTools?.prepareCompetitionProposal === 'function') {
    return ctx.coachTools.prepareCompetitionProposal(ctx, input);
  }

  const userId = ctx?.session?.user?.id ?? null;

  if (input.action === 'CREATE') {
    const { normalizedInput, autoFilledTimezone } =
      await applyCompetitionCreateNormalization({ ctx, userId, input });
    validateCompetitionEventWriteInputCore({
      title: normalizedInput.title!,
      sportType: normalizedInput.sportType as SportType,
      sportDefinitionCode: normalizedInput.sportDefinitionCode,
      distanceMeters: normalizedInput.distanceMeters,
      startDate: normalizedInput.startDate!,
      endDate: normalizedInput.endDate,
      startTimeMinute: normalizedInput.startTimeMinute,
      timezone: normalizedInput.timezone,
      importance: normalizedInput.importance as CompetitionImportance,
      goalType: normalizedInput.goalType as CompetitionGoalType,
      targetTimeSeconds: normalizedInput.targetTimeSeconds,
      location: normalizedInput.location,
      notes: normalizedInput.notes,
    });
    return { existing: null, normalizedInput, autoFilledTimezone };
  }

  // Fallback path for lightweight unit tests that supply a preview mock without CoachToolsService.
  let existing: CompetitionEventProposalSnapshot | null = null;
  if (typeof ctx?.coachTools?.competitionEventPreview === 'function') {
    existing = await ctx.coachTools.competitionEventPreview(
      ctx,
      input.eventId!,
    );
    if (!existing) {
      throw new NotFoundException({
        code: 'COMPETITION_EVENT_NOT_FOUND',
        message: 'Competition event was not found',
      });
    }
    if (
      typeof existing.version === 'number' &&
      existing.version !== input.expectedVersion
    ) {
      throw new ConflictException({
        code: 'COMPETITION_EVENT_VERSION_CONFLICT',
        message: 'Competition event was changed by another request',
      });
    }
  }

  if (input.action === 'UPDATE') {
    if (existing) {
      const { normalizedInput, autoFilledTimezone } =
        await applyCompetitionUpdateNormalization({
          ctx,
          userId,
          input,
          existing,
        });
      const merged = mergeCompetitionEventUpdateInput(
        {
          title: existing.title,
          sportType: (existing.sportType ?? SportType.RUN) as SportType,
          sportDefinitionCode: existing.sportDefinitionCode ?? null,
          distanceMeters: existing.distanceMeters ?? null,
          startDate: String(existing.startDate ?? '').slice(0, 10),
          endDate: existing.endDate
            ? String(existing.endDate).slice(0, 10)
            : null,
          startTimeMinute: existing.startTimeMinute ?? null,
          timezone: existing.timezone ?? null,
          importance: (existing.importance ??
            CompetitionImportance.MEDIUM) as CompetitionImportance,
          goalType: (existing.goalType ??
            CompetitionGoalType.FINISH) as CompetitionGoalType,
          targetTimeSeconds: existing.targetTimeSeconds ?? null,
          location: existing.location ?? null,
          notes: existing.notes ?? null,
        },
        {
          title: normalizedInput.title,
          sportType: normalizedInput.sportType as SportType | undefined,
          sportDefinitionCode: normalizedInput.sportDefinitionCode,
          distanceMeters: normalizedInput.distanceMeters,
          startDate: normalizedInput.startDate,
          endDate: normalizedInput.endDate,
          startTimeMinute: normalizedInput.startTimeMinute,
          timezone: normalizedInput.timezone,
          importance: normalizedInput.importance as
            | CompetitionImportance
            | undefined,
          goalType: normalizedInput.goalType as CompetitionGoalType | undefined,
          targetTimeSeconds: normalizedInput.targetTimeSeconds,
          location: normalizedInput.location,
          notes: normalizedInput.notes,
        },
      );
      validateCompetitionEventWriteInputCore(merged);
      return { existing, normalizedInput, autoFilledTimezone };
    }

    // Stateless UPDATE validation fallback when no preview/service is attached in unit tests.
    const bothTimeFieldsProvided =
      input.startTimeMinute !== undefined && input.timezone !== undefined;
    const bothGoalFieldsProvided =
      input.goalType !== undefined && input.targetTimeSeconds !== undefined;
    validateCompetitionEventWriteInputCore({
      title: input.title !== undefined ? input.title : 'Placeholder',
      sportType: (input.sportType ?? SportType.RUN) as SportType,
      distanceMeters: input.distanceMeters ?? null,
      startDate: input.startDate ?? input.endDate ?? '2026-01-01',
      endDate: input.endDate ?? null,
      startTimeMinute: bothTimeFieldsProvided
        ? input.startTimeMinute
        : input.startTimeMinute != null
          ? input.startTimeMinute
          : null,
      timezone: bothTimeFieldsProvided
        ? input.timezone
        : input.startTimeMinute != null
          ? 'UTC'
          : null,
      importance: (input.importance ??
        CompetitionImportance.MEDIUM) as CompetitionImportance,
      goalType: bothGoalFieldsProvided
        ? (input.goalType as CompetitionGoalType)
        : input.targetTimeSeconds != null
          ? CompetitionGoalType.TARGET_TIME
          : CompetitionGoalType.FINISH,
      targetTimeSeconds: bothGoalFieldsProvided
        ? input.targetTimeSeconds
        : input.targetTimeSeconds != null
          ? input.targetTimeSeconds
          : null,
      location: input.location ?? null,
      notes: input.notes ?? null,
    });
    if (input.timezone != null) {
      assertIanaTimezone(input.timezone);
    }
    return {
      existing: null,
      normalizedInput: { ...input },
      autoFilledTimezone: null,
    };
  }

  if (
    (input.action === 'CANCEL' || input.action === 'RESTORE') &&
    existing?.status
  ) {
    assertCompetitionStatusTransition(
      existing.status as CompetitionStatus,
      input.action === 'RESTORE',
    );
  }

  return { existing, normalizedInput: { ...input }, autoFilledTimezone: null };
}

/**
 * Tier-1 pre-commit proposal tool for competition events.
 * Completely removes the model-reported `userConfirmed` boolean — confirmation
 * happens exclusively when the athlete clicks the UI confirmation button.
 */
export const competitionProposeMutationTool: AiToolDef<
  Input,
  CompetitionProposeMutationOutput
> = buildAiTool({
  name: 'competition.propose_mutation',
  aliases: [
    'mutation_competition_event',
    'competition.event_mutate',
    'race_event_mutate',
  ],
  kind: 'draft',
  isReadOnly: false,
  isConcurrencySafe: false,
  description:
    'Propose creating, updating, cancelling, restoring, or soft-deleting an independent competition event. Does NOT write to the database directly — stages a pending proposal in the "Competitions" group of the UI confirmation bar and applies ONLY when the athlete clicks "Confirm changes". Importance is the athlete’s stated priority; never infer or silently change it. Read existing events with competition.events.list before UPDATE/CANCEL/RESTORE/DELETE.',
  searchHint:
    'propose create edit cancel restore delete race competition event',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['action'],
    properties: {
      action: {
        type: 'string',
        enum: ['CREATE', 'UPDATE', 'CANCEL', 'RESTORE', 'DELETE'],
      },
      eventId: { type: 'string' },
      expectedVersion: { type: 'integer', minimum: 1 },
      title: { type: 'string', minLength: 1, maxLength: 120 },
      sportType: {
        type: 'string',
        enum: ['RUN', 'CYCLING', 'SWIM', 'STRETCHING', 'STRENGTH', 'UNKNOWN'],
      },
      sportDefinitionCode: { type: ['string', 'null'] },
      distanceMeters: {
        type: ['number', 'null'],
        exclusiveMinimum: 0,
        maximum: 1_000_000,
      },
      startDate: { type: 'string', description: 'YYYY-MM-DD' },
      endDate: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
      startTimeMinute: {
        type: ['integer', 'null'],
        minimum: 0,
        maximum: 1439,
        description:
          'Start time in minutes since midnight (0-1439). Must be provided or cleared together with timezone.',
      },
      timezone: {
        type: ['string', 'null'],
        maxLength: 100,
        description:
          'Valid IANA timezone (e.g. "Asia/Shanghai", "UTC"). Must be provided or cleared together with startTimeMinute; never pass timezone alone when startTimeMinute is unknown.',
      },
      importance: {
        type: 'string',
        enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'],
      },
      goalType: {
        type: 'string',
        enum: ['FINISH', 'TARGET_TIME', 'PERFORMANCE', 'EXPERIENCE'],
      },
      targetTimeSeconds: {
        type: ['integer', 'null'],
        minimum: 1,
        maximum: 31_536_000,
        description:
          'Required if and only if goalType is "TARGET_TIME". Omit or pass null for FINISH, PERFORMANCE, and EXPERIENCE.',
      },
      location: { type: ['string', 'null'], maxLength: 240 },
      notes: { type: ['string', 'null'], maxLength: 4000 },
      rationale: { type: 'string', maxLength: 500 },
    },
  } satisfies JsonSchemaObject,
  cost: 'medium',
  isEnabled: async (ctx) =>
    hasSignedInUser(ctx) && Boolean(ctx.pendingProposals),
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  validateInput: async (ctx, input) => {
    try {
      await prepareCompetitionProposalInTool(ctx, input);
      return { ok: true };
    } catch (error) {
      const { code, message } = extractCompetitionValidationError(error);
      return aiToolError(message, code);
    }
  },
  execute: async (ctx, input) => {
    const userId = ctx.session.user.id;
    const { existing, normalizedInput, autoFilledTimezone } =
      await prepareCompetitionProposalInTool(ctx, input);

    const previousTitle: string | null = existing?.title ?? null;
    const previousStartDate: string | null = existing?.startDate
      ? String(existing.startDate).slice(0, 10) || null
      : null;

    const fieldChanges: CompetitionFieldChange[] = [];
    if (normalizedInput.action === 'UPDATE') {
      const normalizeOptStr = (v: string | null | undefined) =>
        v === undefined ? undefined : v === null ? null : v.trim() || null;
      const compareField = (
        field: CompetitionFieldChange['field'],
        rawNext: string | number | null | undefined,
        rawPrev: string | number | null | undefined,
      ) => {
        if (rawNext === undefined) return;
        const prev = rawPrev === undefined ? null : rawPrev;
        const next = rawNext;
        if (next === null) {
          if (existing && prev === null) return;
          fieldChanges.push({
            field,
            status: 'CLEARED',
            before: prev,
            after: null,
          });
          return;
        }
        if (existing && prev === next) return;
        fieldChanges.push({
          field,
          status: prev === null ? 'SET' : 'UPDATED',
          before: prev,
          after: next,
        });
      };

      compareField(
        'title',
        normalizedInput.title?.trim(),
        existing?.title ?? null,
      );
      compareField(
        'sportType',
        normalizedInput.sportType,
        existing?.sportType ?? null,
      );
      compareField(
        'sportDefinitionCode',
        normalizeOptStr(normalizedInput.sportDefinitionCode),
        existing?.sportDefinitionCode ?? null,
      );
      compareField(
        'distanceMeters',
        normalizedInput.distanceMeters,
        existing?.distanceMeters ?? null,
      );
      compareField(
        'startDate',
        normalizedInput.startDate,
        existing?.startDate ? String(existing.startDate).slice(0, 10) : null,
      );
      compareField(
        'endDate',
        normalizedInput.endDate,
        existing?.endDate ? String(existing.endDate).slice(0, 10) : null,
      );
      compareField(
        'startTimeMinute',
        normalizedInput.startTimeMinute,
        existing?.startTimeMinute ?? null,
      );
      compareField(
        'timezone',
        normalizeOptStr(normalizedInput.timezone),
        existing?.timezone ?? null,
      );
      compareField(
        'importance',
        normalizedInput.importance,
        existing?.importance ?? null,
      );
      compareField(
        'goalType',
        normalizedInput.goalType,
        existing?.goalType ?? null,
      );
      compareField(
        'targetTimeSeconds',
        normalizedInput.targetTimeSeconds,
        existing?.targetTimeSeconds ?? null,
      );
      compareField(
        'location',
        normalizeOptStr(normalizedInput.location),
        existing?.location ?? null,
      );
      compareField(
        'notes',
        normalizeOptStr(normalizedInput.notes),
        existing?.notes ?? null,
      );
    }

    const trimmedTitle =
      normalizedInput.title !== undefined
        ? normalizedInput.title.trim()
        : undefined;
    const normalizedTimezone =
      normalizedInput.timezone === undefined
        ? undefined
        : normalizedInput.timezone === null
          ? null
          : normalizedInput.timezone.trim() || null;

    const displayTitle =
      trimmedTitle || previousTitle || normalizedInput.eventId || '';
    const displayDate = normalizedInput.startDate || previousStartDate || '';
    const changedFieldNames = fieldChanges.map((c) =>
      c.status === 'CLEARED' ? `clear ${c.field}` : c.field,
    );
    const diffSuffix =
      changedFieldNames.length > 0 ? ` (${changedFieldNames.join(', ')})` : '';
    const summary =
      `${normalizedInput.action} ${displayTitle}${displayDate ? ` · ${displayDate}` : ''}${diffSuffix}`.trim();

    const dedupeKey = normalizedInput.eventId
      ? `competition:${normalizedInput.eventId}`
      : `competition:create:${displayTitle.toLowerCase()}:${displayDate}`;

    const proposal = await ctx.pendingProposals!.createProposal({
      userId,
      category: 'competitions',
      summary,
      rationale: normalizedInput.rationale ?? null,
      dedupeKey,
      payload: {
        kind: 'competition_event_mutation',
        action: normalizedInput.action,
        eventId: normalizedInput.eventId,
        expectedVersion: normalizedInput.expectedVersion,
        title: trimmedTitle,
        sportType: normalizedInput.sportType,
        sportDefinitionCode: normalizedInput.sportDefinitionCode,
        distanceMeters: normalizedInput.distanceMeters,
        startDate: normalizedInput.startDate,
        endDate: normalizedInput.endDate,
        startTimeMinute: normalizedInput.startTimeMinute,
        timezone: normalizedTimezone,
        importance: normalizedInput.importance,
        goalType: normalizedInput.goalType,
        targetTimeSeconds: normalizedInput.targetTimeSeconds,
        location: normalizedInput.location,
        notes: normalizedInput.notes,
        previousTitle,
        previousStartDate,
        ...(fieldChanges.length > 0 ? { fieldChanges } : {}),
      },
    });

    const baseInstruction =
      'Competition change is staged in the confirmation bar under Competitions. Nothing has been written to the database yet. Explain the proposed competition change concisely and guide the athlete to click "Confirm changes" in the confirmation bar below.';
    const instruction = autoFilledTimezone
      ? `${baseInstruction} Automatically applied the athlete's default timezone (${autoFilledTimezone}) for the proposed start time; explicitly mention ${autoFilledTimezone} in your reply and confirm with the athlete that it matches the event timezone.`
      : baseInstruction;

    return {
      kind: 'pending_entity_proposal',
      status: 'PENDING_UI_CONFIRMATION',
      category: 'competitions',
      proposal,
      instruction,
    };
  },
});

export const competitionEventMutationTool = competitionProposeMutationTool;

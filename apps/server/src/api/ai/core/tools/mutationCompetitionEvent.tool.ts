import type {
  CoachPendingEntityProposal,
  CompetitionFieldChange,
} from '@shared/coach-pending-proposal';
import {
  aiToolError,
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
  type JsonSchemaObject,
} from '../tool.types';

type Input = {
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

export type CompetitionProposeMutationOutput = {
  kind: 'pending_entity_proposal';
  status: 'PENDING_UI_CONFIRMATION';
  category: 'competitions';
  proposal: CoachPendingEntityProposal;
  instruction: string;
};

const YMD = /^\d{4}-\d{2}-\d{2}$/;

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
      title: { type: 'string' },
      sportType: {
        type: 'string',
        enum: ['RUN', 'CYCLING', 'SWIM', 'STRETCHING', 'STRENGTH', 'UNKNOWN'],
      },
      sportDefinitionCode: { type: ['string', 'null'] },
      distanceMeters: { type: ['number', 'null'], minimum: 0 },
      startDate: { type: 'string', description: 'YYYY-MM-DD' },
      endDate: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
      startTimeMinute: { type: ['integer', 'null'], minimum: 0, maximum: 1439 },
      timezone: {
        type: ['string', 'null'],
        description: 'IANA timezone; required with startTimeMinute.',
      },
      importance: {
        type: 'string',
        enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'],
      },
      goalType: {
        type: 'string',
        enum: ['FINISH', 'TARGET_TIME', 'PERFORMANCE', 'EXPERIENCE'],
      },
      targetTimeSeconds: { type: ['integer', 'null'], minimum: 1 },
      location: { type: ['string', 'null'] },
      notes: { type: ['string', 'null'] },
      rationale: { type: 'string', maxLength: 500 },
    },
  } satisfies JsonSchemaObject,
  cost: 'medium',
  isEnabled: async (ctx) =>
    hasSignedInUser(ctx) && Boolean(ctx.pendingProposals),
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  validateInput: async (_ctx, input) => {
    if (input.action === 'CREATE') {
      if (
        !input.title?.trim() ||
        !input.sportType ||
        !input.importance ||
        !input.goalType ||
        !input.startDate ||
        !YMD.test(input.startDate)
      ) {
        return aiToolError(
          'CREATE requires title, sportType, startDate, importance, and goalType.',
          'INVALID_INPUT',
        );
      }
    } else if (
      !input.eventId ||
      !Number.isInteger(input.expectedVersion) ||
      input.expectedVersion! < 1
    ) {
      return aiToolError(
        'UPDATE/CANCEL/RESTORE/DELETE require eventId and expectedVersion from competition.events.list.',
        'INVALID_INPUT',
      );
    }
    if (input.startDate != null && !YMD.test(input.startDate)) {
      return aiToolError('startDate must be YYYY-MM-DD.', 'INVALID_INPUT');
    }
    if (input.endDate != null && !YMD.test(input.endDate)) {
      return aiToolError(
        'endDate must be YYYY-MM-DD or null.',
        'INVALID_INPUT',
      );
    }
    return { ok: true };
  },
  execute: async (ctx, input) => {
    const userId = ctx.session.user.id;
    let previousTitle: string | null = null;
    let previousStartDate: string | null = null;
    let existing: {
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
    } | null = null;

    if (input.eventId && ctx.coachTools?.competitionEventPreview) {
      try {
        existing = await ctx.coachTools.competitionEventPreview(
          ctx,
          input.eventId,
        );
        if (existing) {
          previousTitle = existing.title;
          previousStartDate = String(existing.startDate ?? '').slice(0, 10) || null;
        }
      } catch {
        // Non-fatal preview lookup
      }
    }

    const fieldChanges: CompetitionFieldChange[] = [];
    if (input.action === 'UPDATE') {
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

      compareField('title', input.title?.trim(), existing?.title ?? null);
      compareField('sportType', input.sportType, existing?.sportType ?? null);
      compareField(
        'sportDefinitionCode',
        normalizeOptStr(input.sportDefinitionCode),
        existing?.sportDefinitionCode ?? null,
      );
      compareField(
        'distanceMeters',
        input.distanceMeters,
        existing?.distanceMeters ?? null,
      );
      compareField(
        'startDate',
        input.startDate,
        existing?.startDate ? String(existing.startDate).slice(0, 10) : null,
      );
      compareField(
        'endDate',
        input.endDate,
        existing?.endDate ? String(existing.endDate).slice(0, 10) : null,
      );
      compareField(
        'startTimeMinute',
        input.startTimeMinute,
        existing?.startTimeMinute ?? null,
      );
      compareField(
        'timezone',
        normalizeOptStr(input.timezone),
        existing?.timezone ?? null,
      );
      compareField('importance', input.importance, existing?.importance ?? null);
      compareField('goalType', input.goalType, existing?.goalType ?? null);
      compareField(
        'targetTimeSeconds',
        input.targetTimeSeconds,
        existing?.targetTimeSeconds ?? null,
      );
      compareField(
        'location',
        normalizeOptStr(input.location),
        existing?.location ?? null,
      );
      compareField(
        'notes',
        normalizeOptStr(input.notes),
        existing?.notes ?? null,
      );
    }

    const displayTitle = input.title?.trim() || previousTitle || input.eventId || '';
    const displayDate = input.startDate || previousStartDate || '';
    const changedFieldNames = fieldChanges.map((c) =>
      c.status === 'CLEARED' ? `clear ${c.field}` : c.field,
    );
    const diffSuffix =
      changedFieldNames.length > 0 ? ` (${changedFieldNames.join(', ')})` : '';
    const summary = `${input.action} ${displayTitle}${displayDate ? ` · ${displayDate}` : ''}${diffSuffix}`.trim();

    const dedupeKey = input.eventId
      ? `competition:${input.eventId}`
      : `competition:create:${displayTitle.toLowerCase()}:${displayDate}`;

    const proposal = await ctx.pendingProposals!.createProposal({
      userId,
      category: 'competitions',
      summary,
      rationale: input.rationale ?? null,
      dedupeKey,
      payload: {
        kind: 'competition_event_mutation',
        action: input.action,
        eventId: input.eventId,
        expectedVersion: input.expectedVersion,
        title: input.title?.trim(),
        sportType: input.sportType,
        sportDefinitionCode: input.sportDefinitionCode,
        distanceMeters: input.distanceMeters,
        startDate: input.startDate,
        endDate: input.endDate,
        startTimeMinute: input.startTimeMinute,
        timezone: input.timezone,
        importance: input.importance,
        goalType: input.goalType,
        targetTimeSeconds: input.targetTimeSeconds,
        location: input.location,
        notes: input.notes,
        previousTitle,
        previousStartDate,
        ...(fieldChanges.length > 0 ? { fieldChanges } : {}),
      },
    });

    return {
      kind: 'pending_entity_proposal',
      status: 'PENDING_UI_CONFIRMATION',
      category: 'competitions',
      proposal,
      instruction:
        'Competition change is staged in the confirmation bar under Competitions. Nothing has been written to the database yet. Explain the proposed competition change concisely and guide the athlete to click "Confirm changes" in the confirmation bar below.',
    };
  },
});

export const competitionEventMutationTool = competitionProposeMutationTool;

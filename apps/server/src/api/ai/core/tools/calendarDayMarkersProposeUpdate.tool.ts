import type {
  CalendarDayMarkerKind,
  CoachPendingEntityProposal,
} from '@shared/coach-pending-proposal';
import {
  aiToolError,
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_TYPES: readonly CalendarDayMarkerKind[] = [
  'REST',
  'SICK',
  'INJURED',
  'VACATION',
  'NOTE',
];

function isRealYmd(raw: string): boolean {
  if (!ISO_DATE_RE.test(raw)) return false;
  const parsed = new Date(`${raw}T00:00:00.000Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === raw
  );
}

type Input = {
  dates: string[];
  type: CalendarDayMarkerKind | null;
  note?: string | null;
  rationale?: string;
};

export type CalendarDayMarkersProposeUpdateOutput = {
  kind: 'pending_entity_proposal';
  status: 'PENDING_UI_CONFIRMATION';
  category: 'dayMarkers';
  proposal: CoachPendingEntityProposal;
  instruction: string;
};

function formatDateRangeLabel(dates: string[]): string {
  if (dates.length === 1) return dates[0];
  return `${dates[0]} – ${dates[dates.length - 1]} (${dates.length}d)`;
}

export const calendarDayMarkersProposeUpdateTool: AiToolDef<
  Input,
  CalendarDayMarkersProposeUpdateOutput
> = buildAiTool({
  name: 'calendar.day_markers.propose_update',
  aliases: ['calendar_day_markers_propose_update', 'day_markers.propose_update'],
  kind: 'draft',
  isReadOnly: false,
  isConcurrencySafe: false,
  cost: 'low',
  description:
    'Stage a pending proposal to set, update, or clear calendar day markers (REST, SICK, INJURED, VACATION, NOTE, or null to clear) on specific YYYY-MM-DD dates. Does NOT write to the database directly — changes enter the "Calendar status" group in the UI confirmation bar and take effect ONLY after the athlete clicks the UI confirmation button. RED LINE: ONLY propose marker changes when the athlete explicitly asks to mark/update/clear those dates (e.g., reporting injury, illness, vacation, or rest). NEVER silently clear or modify existing REST/SICK/INJURED/VACATION markers to bypass a workout conflict.',
  searchHint:
    'propose calendar day marker rest sick injured vacation note update clear',
  isEnabled: async (ctx) =>
    hasSignedInUser(ctx) && Boolean(ctx.pendingProposals),
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['dates', 'type'],
    properties: {
      dates: {
        type: 'array',
        minItems: 1,
        maxItems: 62,
        items: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        description: 'Array of unique YYYY-MM-DD dates to mark or clear.',
      },
      type: {
        type: ['string', 'null'],
        enum: ['REST', 'SICK', 'INJURED', 'VACATION', 'NOTE', null],
        description:
          'Marker type to apply, or JSON null to clear markers on those dates (only when the athlete explicitly requests clearing them).',
      },
      note: {
        type: ['string', 'null'],
        maxLength: 500,
        description: 'Optional concise note (e.g., "Left knee strain").',
      },
      rationale: {
        type: 'string',
        maxLength: 500,
        description: 'Short explanation of why this marker update is proposed.',
      },
    },
  },
  validateInput: async (_ctx, input) => {
    if (!Array.isArray(input?.dates) || input.dates.length === 0) {
      return aiToolError('dates must be a non-empty array', 'INVALID_INPUT');
    }
    if (input.dates.length > 62) {
      return aiToolError('At most 62 dates per proposal', 'INVALID_INPUT');
    }
    for (const raw of input.dates) {
      if (typeof raw !== 'string' || !isRealYmd(raw)) {
        return aiToolError(
          `Invalid calendar date: ${String(raw)}`,
          'INVALID_INPUT',
        );
      }
    }
    if (
      input.type !== null &&
      !VALID_TYPES.includes(input.type as CalendarDayMarkerKind)
    ) {
      return aiToolError(
        `type must be one of ${VALID_TYPES.join(', ')} or null`,
        'INVALID_INPUT',
      );
    }
    return { ok: true };
  },
  execute: async (ctx, input) => {
    const userId = ctx.session.user.id;
    const dates = Array.from(new Set(input.dates)).sort();
    const note =
      typeof input.note === 'string' && input.note.trim().length > 0
        ? input.note.trim()
        : null;

    const existingRows = ctx.prisma?.calendarDayMarker?.findMany
      ? await ctx.prisma.calendarDayMarker.findMany({
          where: {
            userId,
            date: { in: dates.map((d) => new Date(`${d}T00:00:00.000Z`)) },
          },
          orderBy: { date: 'asc' },
        })
      : [];

    const existingMarkers = existingRows.map((row) => ({
      date: row.date.toISOString().slice(0, 10),
      type: row.type as CalendarDayMarkerKind,
      note: row.note ?? null,
      updatedAt:
        row.updatedAt instanceof Date
          ? row.updatedAt.toISOString()
          : typeof row.updatedAt === 'string'
            ? row.updatedAt
            : null,
    }));

    const rangeLabel = formatDateRangeLabel(dates);
    const summary =
      input.type === null
        ? `Clear calendar markers on ${rangeLabel}`
        : `Mark ${rangeLabel} as ${input.type}${note ? ` (${note})` : ''}`;

    const proposal = await ctx.pendingProposals!.createProposal({
      userId,
      category: 'dayMarkers',
      summary,
      rationale: input.rationale ?? null,
      dedupeKey: `day-markers:${dates.join(',')}`,
      payload: {
        kind: 'day_marker_update',
        dates,
        type: input.type,
        note,
        existingMarkers,
      },
    });

    return {
      kind: 'pending_entity_proposal',
      status: 'PENDING_UI_CONFIRMATION',
      category: 'dayMarkers',
      proposal,
      instruction:
        'Day marker proposal is staged in the confirmation bar under Calendar status. Nothing has been written to the database yet. Explain the proposed markers clearly and guide the athlete to click "Confirm changes" in the confirmation bar below.',
    };
  },
});

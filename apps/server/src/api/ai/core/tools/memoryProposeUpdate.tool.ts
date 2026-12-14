import type { CoachPendingEntityProposal } from '@shared/coach-pending-proposal';
import {
  applyMemoryLinePatch,
  computeMemoryLineDiff,
  validateMemoryDocument,
} from '@/athlete-memory/domain/memory-document';
import {
  aiToolError,
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolContext,
  type AiToolDef,
} from '../tool.types';

const STANDARD_SECTIONS = [
  'Training background',
  'Preferences and regular constraints',
  'Current goals',
  'Recent context',
] as const;

type MemorySection = (typeof STANDARD_SECTIONS)[number];

type Input = {
  operation: 'UPDATE' | 'FORGET';
  summary: string;
  section?: MemorySection;
  addLines?: string[];
  removeLines?: string[];
  afterMarkdown?: string;
  rationale?: string;
};

export type MemoryProposeUpdateOutput = {
  kind: 'pending_entity_proposal';
  status: 'PENDING_UI_CONFIRMATION';
  category: 'memory';
  proposal: CoachPendingEntityProposal;
  instruction: string;
};

async function isAthleteMemoryEnabledForContext(
  ctx: AiToolContext,
): Promise<boolean> {
  const userId = ctx.session?.user?.id;
  if (!userId) return false;
  if (typeof ctx.athleteMemoryPreferences?.isEnabled === 'function') {
    return ctx.athleteMemoryPreferences.isEnabled(userId);
  }
  if (typeof ctx.athleteMemoryDocuments?.isEnabled === 'function') {
    return ctx.athleteMemoryDocuments.isEnabled(userId);
  }
  return true;
}

export const memoryProposeUpdateTool: AiToolDef<
  Input,
  MemoryProposeUpdateOutput
> = buildAiTool({
  name: 'memory.propose_update',
  aliases: ['athlete_memory.propose_update', 'memory_propose_update'],
  kind: 'draft',
  isReadOnly: false,
  isConcurrencySafe: false,
  cost: 'low',
  description:
    'Stage a pending diff proposal to update or forget facts in the athlete’s persistent athlete.md memory document when the athlete explicitly asks to remember, update, or forget personal training constraints, preferences, goals, equipment, or injury history. Captures the current documentVersion for optimistic concurrency safety. Does NOT write athlete.md directly — enters the "Memory" group in the UI confirmation bar and writes ONLY after the athlete clicks "Confirm changes".',
  searchHint: 'athlete memory remember forget update preferences constraints md',
  isEnabled: async (ctx) => {
    if (
      !hasSignedInUser(ctx) ||
      !ctx.pendingProposals ||
      !ctx.athleteMemoryDocuments
    ) {
      return false;
    }
    return isAthleteMemoryEnabledForContext(ctx);
  },
  checkPermissions: async (ctx) => {
    const auth = requireSignedInUser(ctx);
    if (!auth.ok) return auth;
    if (!(await isAthleteMemoryEnabledForContext(ctx))) {
      return aiToolError(
        'Athlete memory is currently disabled.',
        'MEMORY_DISABLED',
      );
    }
    return { ok: true };
  },
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['operation', 'summary'],
    properties: {
      operation: {
        type: 'string',
        enum: ['UPDATE', 'FORGET'],
        description:
          'UPDATE to add/revise persistent facts; FORGET to remove facts the athlete asked to erase.',
      },
      summary: {
        type: 'string',
        minLength: 1,
        maxLength: 240,
        description:
          'Concise human-readable summary shown in the confirmation bar (in the athlete’s language).',
      },
      section: {
        type: 'string',
        enum: [...STANDARD_SECTIONS],
        description:
          'Target section in athlete.md (default: "Preferences and regular constraints").',
      },
      addLines: {
        type: 'array',
        items: { type: 'string', minLength: 1, maxLength: 300 },
        maxItems: 20,
        description:
          'Bullet lines to add to the selected section (concise, English preferred to match athlete.md).',
      },
      removeLines: {
        type: 'array',
        items: { type: 'string', minLength: 1, maxLength: 300 },
        maxItems: 20,
        description:
          'Existing lines or substrings to remove from athlete.md (for revisions or FORGET).',
      },
      afterMarkdown: {
        type: 'string',
        maxLength: 32_000,
        description:
          'Optional complete replacement athlete.md markdown when editing across multiple sections.',
      },
      rationale: {
        type: 'string',
        maxLength: 500,
      },
    },
  },
  validateInput: async (_ctx, input) => {
    if (input.operation !== 'UPDATE' && input.operation !== 'FORGET') {
      return aiToolError('operation must be UPDATE or FORGET', 'INVALID_INPUT');
    }
    if (!String(input.summary ?? '').trim()) {
      return aiToolError('summary is required', 'INVALID_INPUT');
    }
    const hasAdds = Array.isArray(input.addLines) && input.addLines.length > 0;
    const hasRemoves =
      Array.isArray(input.removeLines) && input.removeLines.length > 0;
    const hasReplacement =
      typeof input.afterMarkdown === 'string' &&
      input.afterMarkdown.trim().length > 0;
    if (!hasAdds && !hasRemoves && !hasReplacement) {
      return aiToolError(
        'Provide addLines, removeLines, or afterMarkdown for memory.propose_update',
        'INVALID_INPUT',
      );
    }
    return { ok: true };
  },
  execute: async (ctx, input) => {
    const userId = ctx.session.user.id;
    if (!(await isAthleteMemoryEnabledForContext(ctx))) {
      throw new Error('Athlete memory is disabled');
    }
    const current = await ctx.athleteMemoryDocuments!.read(userId);
    const beforeMarkdown = current.markdown ?? '';
    const section: MemorySection =
      input.section ?? 'Preferences and regular constraints';

    const rawAfter =
      typeof input.afterMarkdown === 'string' && input.afterMarkdown.trim()
        ? input.afterMarkdown.trim()
        : applyMemoryLinePatch({
            beforeMarkdown,
            section,
            addedLines: input.addLines ?? [],
            removedLines: input.removeLines ?? [],
          });

    const lines = new Set(rawAfter.split('\n').map((l) => l.trim()));
    const validated = validateMemoryDocument(
      {
        markdown: rawAfter,
        timing: (current.timing ?? []).filter((rule) =>
          lines.has(rule.text.trim()),
        ),
      },
      beforeMarkdown.length,
    );

    const { addedLines, removedLines } = computeMemoryLineDiff(
      beforeMarkdown,
      validated.markdown,
    );
    const sourceMessageId = ctx.currentUserMessageId ?? null;

    const proposal = await ctx.pendingProposals!.createProposal({
      userId,
      category: 'memory',
      summary: input.summary.trim(),
      rationale: input.rationale ?? null,
      dedupeKey: 'athlete-memory-document',
      payload: {
        kind: 'athlete_memory_update',
        operation: input.operation,
        summary: input.summary.trim(),
        section,
        expectedDocumentVersion: current.version,
        beforeMarkdown,
        afterMarkdown: validated.markdown,
        addedLines,
        removedLines,
        baseTiming: current.timing ?? [],
        sourceMessageId,
      },
    });

    if (
      sourceMessageId &&
      ctx.prisma?.aiCoachMemoryExtractionJob?.updateMany
    ) {
      await ctx.prisma.aiCoachMemoryExtractionJob.updateMany({
        where: {
          userId,
          sourceMessageId,
          status: { in: ['PENDING', 'FAILED'] },
        },
        data: {
          status: 'SUCCEEDED',
          finishedAt: new Date(),
          nextRetryAt: null,
          decisionJson: {
            operation: 'SKIPPED_EXPLICIT_PROPOSAL',
            proposalId: proposal.id,
            sourceMessageId,
          },
        },
      });
    }

    return {
      kind: 'pending_entity_proposal',
      status: 'PENDING_UI_CONFIRMATION',
      category: 'memory',
      proposal,
      instruction:
        'Memory update proposal is staged in the confirmation bar under Memory (with documentVersion protection). athlete.md has NOT been written yet. Explain the proposed memory change concisely and guide the athlete to click "Confirm changes" in the confirmation bar below.',
    };
  },
});

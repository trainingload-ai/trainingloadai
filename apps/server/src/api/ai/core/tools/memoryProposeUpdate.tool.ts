import {
  applyMemoryLinePatch,
  computeMemoryLineDiff,
  MemoryDocumentConflictError,
  validateMemoryDocument,
} from '@/athlete-memory/domain/memory-document';
import { MemoryValidationError } from '@/athlete-memory/domain/memory-time';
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
  kind: 'athlete_memory_updated';
  status: 'APPLIED' | 'NO_OP';
  category: 'memory';
  operation: 'UPDATE' | 'FORGET';
  summary: string;
  section: MemorySection;
  documentVersion: number;
  addedLines: string[];
  removedLines: string[];
  instruction: string;
};

async function isAccountDeletionPending(ctx: AiToolContext): Promise<boolean> {
  const userId = ctx.session?.user?.id;
  if (!userId) return false;
  if (
    typeof ctx.athleteMemoryPreferences?.isAccountDeletionPending === 'function'
  ) {
    return ctx.athleteMemoryPreferences.isAccountDeletionPending(userId);
  }
  const userRepo =
    typeof ctx.users?.users === 'function' ? ctx.users.users() : null;
  if (typeof userRepo?.findUnique !== 'function') return false;
  const user = await userRepo.findUnique({
    where: { id: userId },
    select: { accountDeletionRequestedAt: true },
  });
  return Boolean(user && user.accountDeletionRequestedAt);
}

async function isAthleteMemoryEnabledForContext(
  ctx: AiToolContext,
): Promise<boolean> {
  const userId = ctx.session?.user?.id;
  if (!userId) return false;
  if (await isAccountDeletionPending(ctx)) return false;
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
  aliases: [
    'athlete_memory.propose_update',
    'memory_propose_update',
    'memory.update',
    'athlete_memory.update',
  ],
  kind: 'mutation',
  isReadOnly: false,
  isConcurrencySafe: false,
  cost: 'low',
  description:
    'Directly save, update, or forget persistent facts in the athlete’s athlete.md memory document when the athlete shares durable training constraints, preferences, goals, equipment, or injury history or asks to remember/forget them. Writes athlete.md safely with optimistic-concurrency retry and unified automatic-memory maintenance; does NOT enter the UI confirmation bar. Naturally tell the athlete it has been saved to their athlete memory and can be viewed or edited anytime on the Athlete Memory page.',
  searchHint:
    'athlete memory remember forget update preferences constraints md',
  isEnabled: async (ctx) => {
    if (!hasSignedInUser(ctx) || !ctx.athleteMemoryDocuments) {
      return false;
    }
    return isAthleteMemoryEnabledForContext(ctx);
  },
  checkPermissions: async (ctx) => {
    const auth = requireSignedInUser(ctx);
    if (!auth.ok) return auth;
    if (await isAccountDeletionPending(ctx)) {
      return aiToolError(
        'Athlete memory cannot be updated while account deletion is pending.',
        'ACCOUNT_DELETION_PENDING',
      );
    }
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
          'Concise human-readable summary of the memory update (in the athlete’s language).',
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
          'Bullet lines to add to the selected section (concise, English preferred to match athlete.md). When an athlete states a future race/goal date without a year (e.g. "July 17" mentioned in December), resolve it to the next upcoming calendar date strictly after athlete-local today (next year if that month/day has already passed this year).',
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
    if (input.operation === 'FORGET' && !hasRemoves && !hasReplacement) {
      return aiToolError(
        'FORGET requires removeLines or afterMarkdown for memory.propose_update',
        'INVALID_INPUT',
      );
    }
    if (!hasAdds && !hasRemoves && !hasReplacement) {
      return aiToolError(
        'Provide addLines, removeLines, or afterMarkdown for memory.propose_update',
        'INVALID_INPUT',
      );
    }
    return { ok: true };
  },
  summarizeForModel: ({ output }) => ({
    ...output,
    directWrite: true,
    requiresConfirmationBar: false,
  }),
  execute: async (ctx, input) => {
    const userId = ctx.session.user.id;
    if (await isAccountDeletionPending(ctx)) {
      throw new Error('Account deletion is pending');
    }
    if (!(await isAthleteMemoryEnabledForContext(ctx))) {
      throw new Error('Athlete memory is disabled');
    }
    const section: MemorySection =
      input.section ?? 'Preferences and regular constraints';
    const summary = input.summary.trim();
    let sourceMessageId = ctx.currentUserMessageId ?? null;
    if (
      !sourceMessageId &&
      ctx.sid &&
      typeof ctx.prisma?.aiCoachMessage?.findFirst === 'function'
    ) {
      const latestUserMessage = await ctx.prisma.aiCoachMessage.findFirst({
        where: { userId, sessionId: ctx.sid, role: 'USER' },
        orderBy: [{ sequence: 'desc' }, { createdAt: 'desc' }],
        select: { id: true },
      });
      sourceMessageId = latestUserMessage?.id ?? null;
    }
    const asOfLocalDate =
      ctx.currentTurnCalendar?.date ?? new Date().toISOString().slice(0, 10);
    const docs = ctx.athleteMemoryDocuments!;

    let documentVersion: number;
    let applied: boolean;
    let addedLines: string[];
    let removedLines: string[];

    const effectiveAddLines =
      input.operation === 'FORGET' ? [] : (input.addLines ?? []);
    const effectiveRemoveLines = input.removeLines ?? [];

    if (typeof docs.applyDirectUpdate === 'function') {
      const result = await docs.applyDirectUpdate({
        userId,
        operation: input.operation,
        summary,
        section,
        addedLines: effectiveAddLines,
        removedLines: effectiveRemoveLines,
        afterMarkdown: input.afterMarkdown,
        sourceMessageId,
        sessionId: ctx.sid ?? null,
        asOfLocalDate,
      });
      documentVersion = result.document.version;
      applied = result.applied;
      addedLines = result.addedLines;
      removedLines = result.removedLines;
    } else {
      // Fallback path for lightweight test doubles that mock only read/save.
      const maxAttempts = 3;
      let savedVersion = 1;
      let didApply = false;
      let diffAdded: string[] = [];
      let diffRemoved: string[] = [];
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          const current = await docs.read(userId);
          const beforeMarkdown = current.markdown ?? '';
          const hasLinePatch =
            effectiveAddLines.length > 0 || effectiveRemoveLines.length > 0;
          const rawAfter =
            !hasLinePatch &&
            typeof input.afterMarkdown === 'string' &&
            input.afterMarkdown.trim()
              ? input.afterMarkdown.trim()
              : applyMemoryLinePatch({
                  beforeMarkdown,
                  section,
                  addedLines: effectiveAddLines,
                  removedLines: effectiveRemoveLines,
                });
          const retainedLines = new Set(
            rawAfter
              .split('\n')
              .map((line) => line.trim())
              .filter(Boolean),
          );
          const validated = validateMemoryDocument(
            {
              markdown: rawAfter,
              timing: (current.timing ?? []).filter((rule) =>
                retainedLines.has(rule.text.trim()),
              ),
            },
            beforeMarkdown.length,
            {
              previousMarkdown: beforeMarkdown,
              asOfLocalDate,
            },
          );
          const diff = computeMemoryLineDiff(
            beforeMarkdown,
            validated.markdown,
          );
          const hasNetChange = hasLinePatch
            ? diff.addedLines.length > 0 || diff.removedLines.length > 0
            : beforeMarkdown.trim() !== validated.markdown.trim();
          if (!hasNetChange) {
            savedVersion = current.version;
            didApply = false;
            diffAdded = [];
            diffRemoved = [];
            break;
          }
          const saved = await docs.save(
            {
              userId,
              markdown: validated.markdown,
              expectedVersion: current.version,
            },
            { preserveProvenance: true },
          );
          savedVersion = saved?.version ?? current.version + 1;
          didApply = true;
          diffAdded = diff.addedLines;
          diffRemoved = diff.removedLines;
          break;
        } catch (error) {
          const isConflict =
            error instanceof MemoryDocumentConflictError ||
            (error instanceof MemoryValidationError &&
              /version conflict/i.test(error.message));
          if (!isConflict || attempt >= maxAttempts) {
            throw error;
          }
        }
      }
      if (
        didApply &&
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
              reason: 'DIRECT_MEMORY_UPDATE',
              sourceMessageId,
              documentVersion: savedVersion,
            },
          },
        });
      }
      documentVersion = savedVersion;
      applied = didApply;
      addedLines = diffAdded;
      removedLines = diffRemoved;
    }

    const instruction =
      input.operation === 'FORGET'
        ? applied
          ? `Removed the requested entry from athlete memory (athlete.md, v${documentVersion}). Do NOT ask the athlete to click "Confirm changes" for this memory update. Naturally mention that it has been removed from their athlete memory and that they can view or edit it anytime on the Athlete Memory page.`
          : `No matching line was found in athlete memory (athlete.md, v${documentVersion}; no change made). Do NOT claim the entry was removed. If the athlete still wants something removed, inspect the current athlete.md text and retry with exact matching text in removeLines (or an updated afterMarkdown).`
        : applied
          ? `Athlete memory (athlete.md) has been updated directly (v${documentVersion}). Do NOT ask the athlete to click "Confirm changes" for this memory update. Naturally mention that it has been saved to their athlete memory and that they can view or edit it anytime on the Athlete Memory page.`
          : `Athlete memory (athlete.md) already includes this fact (v${documentVersion}; no change needed). Do NOT ask the athlete to click "Confirm changes" for memory.`;

    return {
      kind: 'athlete_memory_updated',
      status: applied ? 'APPLIED' : 'NO_OP',
      category: 'memory',
      operation: input.operation,
      summary,
      section,
      documentVersion,
      addedLines,
      removedLines,
      instruction,
    };
  },
});

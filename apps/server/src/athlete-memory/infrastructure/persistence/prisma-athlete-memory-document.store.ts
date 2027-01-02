import { Injectable } from '@nestjs/common';
import { CoachDecisionState, Prisma } from '@prisma/client';
import {
  COACH_ENTITY_PROPOSAL_DECISION_TYPES,
  type AthleteMemoryProposalPayload,
} from '@shared/coach-pending-proposal';
import { PrismaService } from '@/prisma/prisma.service';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import {
  isPrismaSerializableConflict,
  serializableRetryDelayMs,
} from '@/prisma/prisma-transaction-errors';
import { AthleteStateUpdates } from '@/athlete-state/updates/athlete-state-updates.service';
import { AthleteMemoryPreferenceService } from '../../application/athlete-memory-preference.service';
import type {
  AthleteMemoryDocumentStore,
  ClearMemoryDocumentResult,
  DirectMemoryUpdateInput,
  DirectMemoryUpdateResult,
  MemoryBackgroundUpdateSnapshot,
  MemoryDocumentRecord,
} from '../../application/ports/athlete-memory-document-store';
import {
  applyMemoryLinePatch,
  computeMemoryLineDiff,
  isStructuralMemoryLine,
  MemoryDocumentConflictError,
  refreshMemoryDocument,
  validateMemoryDocument,
  validateMemoryDocumentUpdate,
} from '../../domain/memory-document';
import type { MemoryDocumentContent } from '../../domain/memory-document';
import {
  MemoryIsolationError,
  MemoryValidationError,
} from '../../domain/memory-time';

type Tx = Prisma.TransactionClient;
type Row = Prisma.AthleteMemoryDocumentGetPayload<Record<string, never>>;
const json = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value));
const record = (row: Row): MemoryDocumentRecord => ({
  ...row,
  timing: row.timing as unknown as MemoryDocumentContent['timing'],
  provenance: row.provenance as unknown as MemoryDocumentRecord['provenance'],
});

async function lock(tx: Tx, userId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('athlete-memory-document'), hashtext(${userId}))`;
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function extractMemoryProposalSourceMessageId(raw: unknown): string | null {
  const envelope = asObject(raw);
  const payload = asObject(envelope?.payload);
  if (
    typeof payload?.sourceMessageId === 'string' &&
    payload.sourceMessageId.trim()
  ) {
    return payload.sourceMessageId.trim();
  }
  return null;
}

function scrubMemoryProposalEnvelope(raw: unknown): Record<string, unknown> {
  const envelope = asObject(raw) ?? {};
  const payload = asObject(envelope.payload) ?? {};
  return {
    ...envelope,
    summary: '',
    payload: {
      ...payload,
      kind: 'athlete_memory_update',
      summary: '',
      beforeMarkdown: '',
      afterMarkdown: '',
      addedLines: [],
      removedLines: [],
      ...(payload.baseTiming !== undefined ? { baseTiming: [] } : {}),
    },
  };
}

export const DIRECT_MEMORY_UPDATE_POLICY_VERSION = 'direct-tool-v1';
const DEFAULT_DIRECT_UPDATE_MAX_ATTEMPTS = 3;

function isRetryableDirectMemoryError(error: unknown): boolean {
  if (error instanceof MemoryIsolationError) return false;
  if (error instanceof MemoryDocumentConflictError) return true;
  if (
    error instanceof MemoryValidationError &&
    /version conflict/i.test(error.message)
  ) {
    return true;
  }
  return isPrismaSerializableConflict(error);
}

export async function hasExplicitMemoryProposalForSourceMessage(
  client: Pick<Tx, 'coachDecision'> &
    Partial<Pick<Tx, 'aiCoachMemoryExtractionJob'>>,
  userId: string,
  sourceMessageId: string,
): Promise<boolean> {
  const trimmedSourceMessageId = sourceMessageId.trim();
  if (!trimmedSourceMessageId) return false;

  if (typeof client?.aiCoachMemoryExtractionJob?.findFirst === 'function') {
    const directMarker = await client.aiCoachMemoryExtractionJob.findFirst({
      where: {
        userId,
        sourceMessageId: trimmedSourceMessageId,
        policyVersion: DIRECT_MEMORY_UPDATE_POLICY_VERSION,
        status: 'SUCCEEDED',
      },
      select: {
        id: true,
        policyVersion: true,
        status: true,
        decisionJson: true,
      },
    });
    if (
      directMarker &&
      directMarker.policyVersion === DIRECT_MEMORY_UPDATE_POLICY_VERSION &&
      directMarker.status === 'SUCCEEDED' &&
      asObject(directMarker.decisionJson)?.applied !== false
    ) {
      return true;
    }
  }

  if (!client?.coachDecision?.findMany) return false;
  const rows = await client.coachDecision.findMany({
    where: {
      decisionType: COACH_ENTITY_PROPOSAL_DECISION_TYPES.memory,
      context: { userId },
    },
    select: { payload: true },
  });
  return rows.some(
    (row) =>
      extractMemoryProposalSourceMessageId(row.payload) ===
      trimmedSourceMessageId,
  );
}

/**
 * Batch-resolve which recent user message IDs were already applied to
 * athlete.md via `memory.propose_update` (`direct-tool-v1`) or an explicit
 * memory proposal so the background Judge never re-extracts them on Turn N+1.
 */
export async function findMemoryAppliedSourceMessageIds(
  client: Partial<Pick<Tx, 'coachDecision' | 'aiCoachMemoryExtractionJob'>>,
  userId: string,
  messageIds: string[],
): Promise<Set<string>> {
  const uniqueIds = [
    ...new Set(messageIds.map((id) => id.trim()).filter(Boolean)),
  ];
  const applied = new Set<string>();
  if (uniqueIds.length === 0) return applied;

  if (typeof client?.aiCoachMemoryExtractionJob?.findMany === 'function') {
    const markers = await client.aiCoachMemoryExtractionJob.findMany({
      where: {
        userId,
        sourceMessageId: { in: uniqueIds },
        policyVersion: DIRECT_MEMORY_UPDATE_POLICY_VERSION,
        status: 'SUCCEEDED',
      },
      select: {
        sourceMessageId: true,
        decisionJson: true,
      },
    });
    for (const marker of markers) {
      if (
        marker.sourceMessageId &&
        asObject(marker.decisionJson)?.applied !== false
      ) {
        applied.add(marker.sourceMessageId);
      }
    }
  }

  if (
    applied.size < uniqueIds.length &&
    typeof client?.coachDecision?.findMany === 'function'
  ) {
    const idSet = new Set(uniqueIds);
    const rows = await client.coachDecision.findMany({
      where: {
        decisionType: COACH_ENTITY_PROPOSAL_DECISION_TYPES.memory,
        context: { userId },
      },
      select: { payload: true },
    });
    for (const row of rows) {
      const sourceId = extractMemoryProposalSourceMessageId(row.payload);
      if (sourceId && idSet.has(sourceId)) {
        applied.add(sourceId);
      }
    }
  }

  return applied;
}

/** Clear current content and invalidate old in-flight extraction inputs. */
export async function clearMemoryDocument(tx: Tx, userId: string) {
  await lock(tx, userId);
  return tx.athleteMemoryDocument.upsert({
    where: { userId },
    create: {
      userId,
      markdown: '',
      timing: [],
      provenance: [],
      userEditedAt: new Date(),
      // Start at version 2 so any proposal staged against virtual version 1
      // before the first row existed fails optimistic concurrency checks.
      version: 2,
    },
    update: {
      markdown: '',
      timing: [],
      provenance: [],
      userEditedAt: new Date(),
      version: { increment: 1 },
    },
  });
}

/** Remove current lines derived from withdrawn chat sources. No history is kept. */
export async function retractMemoryDocumentSources(
  tx: Tx,
  userId: string,
  sourceMessageIds: string[],
) {
  await lock(tx, userId);
  const row = await tx.athleteMemoryDocument.findUnique({ where: { userId } });
  if (!row) return 0;
  const current = record(row);
  const removed = new Set(
    current.provenance
      .filter(
        (line) =>
          !isStructuralMemoryLine(line.text) &&
          line.sourceMessageIds.some((id) => sourceMessageIds.includes(id)),
      )
      .map((line) => line.text.trim()),
  );
  if (!removed.size) return 0;
  await tx.athleteMemoryDocument.update({
    where: { userId },
    data: {
      markdown: row.markdown
        .split('\n')
        .filter((line) => !removed.has(line.trim()))
        .join('\n'),
      timing: json(
        current.timing.filter((rule) => !removed.has(rule.text.trim())),
      ),
      provenance: json(
        current.provenance.filter((line) => !removed.has(line.text.trim())),
      ),
      version: { increment: 1 },
    },
  });
  return removed.size;
}

function normalizeStoredLineText(text: string): string {
  return text.replace(/(?:\r\n|\r)+$/, '');
}

function refreshedProvenance(
  current: MemoryDocumentRecord,
  markdown: string,
): MemoryDocumentRecord['provenance'] {
  return markdown
    .split('\n')
    .filter((line) => line.trim())
    .map((text) => {
      const normalizedText = normalizeStoredLineText(text);
      return {
        text,
        sourceMessageIds:
          current.provenance.find((line) => {
            const normalizedLine = normalizeStoredLineText(line.text);
            return (
              normalizedLine === normalizedText ||
              normalizedText.startsWith(
                normalizedLine + ' _(status needs confirmation',
              )
            );
          })?.sourceMessageIds ?? [],
      };
    });
}

function applyReadRefresh(
  current: MemoryDocumentRecord,
  now = new Date(),
): MemoryDocumentRecord {
  const refreshed = refreshMemoryDocument(current, now);
  if (refreshed.markdown === current.markdown) return current;
  return {
    ...current,
    markdown: refreshed.markdown,
    timing: refreshed.timing,
    provenance: refreshedProvenance(current, refreshed.markdown),
  };
}

@Injectable()
export class PrismaAthleteMemoryDocumentStore implements AthleteMemoryDocumentStore {
  constructor(
    private readonly prisma: PrismaService,
    private readonly preferences: AthleteMemoryPreferenceService,
    private readonly updates: AthleteStateUpdates,
  ) {}

  private async ensureRow(tx: Tx, userId: string) {
    let row = await tx.athleteMemoryDocument.findUnique({ where: { userId } });
    if (!row)
      row = await tx.athleteMemoryDocument.create({
        data: { userId, markdown: '' },
      });
    return row;
  }

  async read(userId: string, transaction?: Tx): Promise<MemoryDocumentRecord> {
    const client = transaction ?? this.prisma;
    const row = await client.athleteMemoryDocument.findUnique({
      where: { userId },
    });
    if (!row) {
      return {
        userId,
        markdown: '',
        timing: [],
        provenance: [],
        version: 1,
        updatedAt: new Date(0),
        userEditedAt: null,
      };
    }
    return applyReadRefresh(record(row));
  }

  isEnabled(userId: string, transaction?: Tx): Promise<boolean> {
    return this.preferences.isEnabled(userId, transaction);
  }

  async clear(
    userId: string,
    options?: { enabled?: boolean },
  ): Promise<ClearMemoryDocumentResult> {
    return this.prisma.$transaction(async (tx) => {
      // Acquire locks in the same order as CoachPendingProposalService
      // (userId -> athlete-memory-document) to prevent cross-transaction deadlocks.
      await acquireHashtextAdvisoryXactLock(tx, userId);
      const preference =
        typeof options?.enabled === 'boolean'
          ? await this.preferences.set(userId, options.enabled, tx)
          : undefined;
      const clearedRow = await clearMemoryDocument(tx, userId);
      await tx.aiCoachMemoryExtractionJob.deleteMany({ where: { userId } });
      if (tx.coachDecision?.findMany && tx.coachDecision?.update) {
        const memoryDecisions = await tx.coachDecision.findMany({
          where: {
            decisionType: COACH_ENTITY_PROPOSAL_DECISION_TYPES.memory,
            context: { userId },
          },
          select: { id: true, state: true, payload: true },
        });
        for (const decision of memoryDecisions) {
          await tx.coachDecision.update({
            where: { id: decision.id },
            data: {
              ...(decision.state === CoachDecisionState.PROPOSED
                ? { state: CoachDecisionState.REJECTED }
                : {}),
              payload: json(scrubMemoryProposalEnvelope(decision.payload)),
            },
          });
        }
      }
      await this.updates.requestUpdate(
        { userId, triggerType: 'MEMORY_CHANGED' },
        tx,
      );
      return {
        version: clearedRow.version,
        updatedAt: clearedRow.updatedAt,
        ...(preference ? { preference } : {}),
      };
    });
  }

  retractSources(userId: string, sourceMessageIds: string[], transaction?: Tx) {
    const retract = async (tx: Tx) => {
      const count = await retractMemoryDocumentSources(
        tx,
        userId,
        sourceMessageIds,
      );
      await tx.aiCoachMemoryExtractionJob.deleteMany({
        where: { userId, sourceMessageId: { in: sourceMessageIds } },
      });
      if (count)
        await this.updates.requestUpdate(
          { userId, triggerType: 'MEMORY_CHANGED' },
          tx,
        );
      return count;
    };
    return transaction
      ? retract(transaction)
      : this.prisma.$transaction(retract);
  }

  pending(userId: string, excludeSourceMessageId?: string) {
    return this.prisma.aiCoachMemoryExtractionJob.findMany({
      where: {
        userId,
        OR: [
          { status: { in: ['PENDING', 'RUNNING', 'FAILED'] } },
          {
            status: 'DEAD',
            createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) },
          },
        ],
        ...(excludeSourceMessageId
          ? { sourceMessageId: { not: excludeSourceMessageId } }
          : {}),
      },
      select: { id: true, status: true },
      take: 100,
    });
  }

  save(
    input: MemoryDocumentContent & {
      userId: string;
      expectedVersion: number;
      preserveProvenance?: boolean;
      reviewed?: MemoryDocumentContent;
    },
    transaction?: Tx,
  ) {
    const run = async (tx: Tx) => {
      await lock(tx, input.userId);
      const currentRow = await this.ensureRow(tx, input.userId);
      const current = applyReadRefresh(record(currentRow));
      // A line can expire while waiting for the lock without a version bump.
      if (
        current.version !== input.expectedVersion ||
        (input.reviewed &&
          (current.markdown !== input.reviewed.markdown ||
            JSON.stringify(current.timing) !==
              JSON.stringify(input.reviewed.timing) ||
            !(await this.preferences.isEnabled(input.userId, tx))))
      ) {
        const Conflict = input.reviewed
          ? MemoryDocumentConflictError
          : MemoryValidationError;
        throw new Conflict('Memory document version conflict');
      }
      if (input.preserveProvenance) {
        const currentProvenance = current.provenance;
        const retainedLines = new Set(
          input.markdown
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean),
        );
        const nextProvenance = currentProvenance.filter((entry) =>
          retainedLines.has(entry.text.trim()),
        );
        const row = await tx.athleteMemoryDocument.update({
          where: { userId: input.userId },
          data: {
            markdown: input.markdown,
            timing: json(input.timing),
            provenance: json(nextProvenance),
            version: { increment: 1 },
          },
        });
        await this.updates.requestUpdate(
          { userId: input.userId, triggerType: 'MEMORY_CHANGED' },
          tx,
        );
        return record(row);
      }
      const row = await tx.athleteMemoryDocument.update({
        where: { userId: input.userId },
        data: {
          markdown: input.markdown,
          timing: json(input.timing),
          provenance: [],
          userEditedAt: new Date(),
          version: { increment: 1 },
        },
      });
      await tx.aiCoachMemoryExtractionJob.deleteMany({
        where: {
          userId: input.userId,
          sourceMessage: { createdAt: { lte: row.userEditedAt! } },
        },
      });
      // An explicit save independently confirms the document. Older queued
      // messages cannot recreate text the user just removed.
      await this.updates.requestUpdate(
        { userId: input.userId, triggerType: 'MEMORY_CHANGED' },
        tx,
      );
      return record(row);
    };
    return transaction ? run(transaction) : this.prisma.$transaction(run);
  }

  applyExplicitProposal(
    input: {
      userId: string;
      payload: AthleteMemoryProposalPayload;
      now?: Date;
    },
    transaction?: Tx,
  ): Promise<MemoryDocumentRecord> {
    const run = async (tx: Tx) => {
      await lock(tx, input.userId);
      if (!(await this.preferences.isEnabled(input.userId, tx))) {
        throw new MemoryIsolationError('Athlete memory is disabled');
      }
      const currentRow = await this.ensureRow(tx, input.userId);
      const current = applyReadRefresh(
        record(currentRow),
        input.now ?? new Date(),
      );
      const recomputeConflictDiff = () => {
        const recomputedAfter = applyMemoryLinePatch({
          beforeMarkdown: current.markdown,
          section: input.payload.section,
          addedLines: input.payload.addedLines ?? [],
          removedLines: input.payload.removedLines ?? [],
        });
        const diff = computeMemoryLineDiff(current.markdown, recomputedAfter);
        return {
          currentVersion: current.version,
          beforeMarkdown: current.markdown,
          afterMarkdown: recomputedAfter,
          addedLines: diff.addedLines,
          removedLines: diff.removedLines,
        };
      };

      if (currentRow.version !== input.payload.expectedDocumentVersion) {
        throw new MemoryDocumentConflictError(
          'Memory document version conflict',
          recomputeConflictDiff(),
        );
      }

      const baselineChanged = current.markdown !== input.payload.beforeMarkdown;
      const timingChanged =
        Array.isArray(input.payload.baseTiming) &&
        JSON.stringify(current.timing) !==
          JSON.stringify(input.payload.baseTiming);
      if (baselineChanged || timingChanged) {
        const refreshedDiff = recomputeConflictDiff();
        throw new MemoryDocumentConflictError(
          `Memory document baseline or timing conflict; review refreshed diff (+${refreshedDiff.addedLines.length}/-${refreshedDiff.removedLines.length})`,
          refreshedDiff,
        );
      }

      const retainedLines = new Set(
        input.payload.afterMarkdown
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean),
      );
      const validated = validateMemoryDocument(
        {
          markdown: input.payload.afterMarkdown,
          timing: current.timing.filter((rule) =>
            retainedLines.has(rule.text.trim()),
          ),
        },
        current.markdown.length,
      );
      const nextProvenance = current.provenance.filter((entry) =>
        retainedLines.has(entry.text.trim()),
      );
      const row = await tx.athleteMemoryDocument.update({
        where: { userId: input.userId },
        data: {
          markdown: validated.markdown,
          timing: json(validated.timing),
          provenance: json(nextProvenance),
          version: { increment: 1 },
        },
      });
      await this.updates.requestUpdate(
        { userId: input.userId, triggerType: 'MEMORY_CHANGED' },
        tx,
      );
      return record(row);
    };
    return transaction ? run(transaction) : this.prisma.$transaction(run);
  }

  async applyDirectUpdate(
    input: DirectMemoryUpdateInput,
  ): Promise<DirectMemoryUpdateResult> {
    const maxAttempts = Math.max(
      1,
      input.maxAttempts ?? DEFAULT_DIRECT_UPDATE_MAX_ATTEMPTS,
    );
    const initialSourceMessageId = input.sourceMessageId?.trim() || null;
    const sessionId = input.sessionId?.trim() || null;

    let attempt = 0;
    while (true) {
      attempt += 1;
      try {
        return await this.prisma.$transaction(
          async (tx) => {
            await lock(tx, input.userId);
            if (!(await this.preferences.isEnabled(input.userId, tx))) {
              throw new MemoryIsolationError('Athlete memory is disabled');
            }
            if (
              typeof this.preferences.isAccountDeletionPending === 'function' &&
              (await this.preferences.isAccountDeletionPending(
                input.userId,
                tx,
              ))
            ) {
              throw new MemoryIsolationError('Account deletion is pending');
            }

            const now = input.now ?? new Date();
            let sourceMessageId = initialSourceMessageId;
            if (
              !sourceMessageId &&
              sessionId &&
              typeof tx.aiCoachMessage?.findFirst === 'function'
            ) {
              const latestUserMsg = await tx.aiCoachMessage.findFirst({
                where: {
                  userId: input.userId,
                  sessionId,
                  role: 'USER',
                },
                orderBy: [{ sequence: 'desc' }, { createdAt: 'desc' }],
                select: { id: true },
              });
              sourceMessageId = latestUserMsg?.id ?? null;
            }
            const existingRow = await tx.athleteMemoryDocument.findUnique({
              where: { userId: input.userId },
            });
            const current: MemoryDocumentRecord = existingRow
              ? applyReadRefresh(record(existingRow), now)
              : {
                  userId: input.userId,
                  markdown: '',
                  timing: [],
                  provenance: [],
                  version: 1,
                  updatedAt: new Date(0),
                  userEditedAt: null,
                };

            const hasLinePatch =
              (input.addedLines?.length ?? 0) > 0 ||
              (input.removedLines?.length ?? 0) > 0;
            const rawAfter =
              typeof input.transformMarkdown === 'function'
                ? input.transformMarkdown(current.markdown).trim()
                : !hasLinePatch &&
                    typeof input.afterMarkdown === 'string' &&
                    input.afterMarkdown.trim()
                  ? input.afterMarkdown.trim()
                  : applyMemoryLinePatch({
                      beforeMarkdown: current.markdown,
                      section:
                        input.section ?? 'Preferences and regular constraints',
                      addedLines: input.addedLines ?? [],
                      removedLines: input.removedLines ?? [],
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
                timing: current.timing.filter((rule) =>
                  retainedLines.has(rule.text.trim()),
                ),
              },
              current.markdown.length,
              {
                previousMarkdown: current.markdown,
                asOfLocalDate: input.asOfLocalDate,
              },
            );

            const { addedLines, removedLines } = computeMemoryLineDiff(
              current.markdown,
              validated.markdown,
            );
            const timingChanged =
              JSON.stringify(current.timing) !==
              JSON.stringify(validated.timing);
            const markdownChanged =
              current.markdown.trim() !== validated.markdown.trim();
            const hasNetChange = hasLinePatch
              ? addedLines.length > 0 ||
                removedLines.length > 0 ||
                timingChanged
              : markdownChanged || timingChanged;

            let nextDoc: MemoryDocumentRecord = current;
            let snapshot: MemoryBackgroundUpdateSnapshot | undefined;

            if (hasNetChange) {
              const currentRow =
                existingRow ?? (await this.ensureRow(tx, input.userId));
              if (currentRow.version !== current.version) {
                throw new MemoryDocumentConflictError(
                  'Memory document version conflict',
                );
              }

              const currentProvenanceByLine = new Map<string, string[]>();
              for (const entry of current.provenance) {
                const normalizedText = normalizeStoredLineText(entry.text);
                const existing = currentProvenanceByLine.get(normalizedText);
                currentProvenanceByLine.set(
                  normalizedText,
                  existing
                    ? [...new Set([...existing, ...entry.sourceMessageIds])]
                    : [...entry.sourceMessageIds],
                );
              }
              const addedSet = new Set(addedLines.map((line) => line.trim()));
              const nextProvenance = validated.markdown
                .split('\n')
                .filter((line) => line.trim())
                .map((text) => {
                  if (isStructuralMemoryLine(text)) {
                    return { text, sourceMessageIds: [] };
                  }
                  const normalizedText = normalizeStoredLineText(text);
                  const existingSources =
                    currentProvenanceByLine.get(normalizedText) ?? [];
                  const sources =
                    sourceMessageId && addedSet.has(text.trim())
                      ? [...new Set([...existingSources, sourceMessageId])]
                      : existingSources;
                  return { text, sourceMessageIds: sources };
                });

              const updated = await tx.athleteMemoryDocument.updateMany({
                where: {
                  userId: input.userId,
                  version: currentRow.version,
                },
                data: {
                  markdown: validated.markdown,
                  timing: json(validated.timing),
                  provenance: json(nextProvenance),
                  version: { increment: 1 },
                },
              });
              if (updated.count !== 1) {
                throw new MemoryDocumentConflictError(
                  'Memory document version conflict',
                );
              }
              const latestRow =
                await tx.athleteMemoryDocument.findUniqueOrThrow({
                  where: { userId: input.userId },
                });
              nextDoc = record(latestRow);
              if (sourceMessageId) {
                snapshot = {
                  beforeVersion: current.version,
                  afterVersion: nextDoc.version,
                  beforeMarkdown: current.markdown,
                  afterMarkdown: nextDoc.markdown,
                  beforeTiming: current.timing,
                  beforeProvenance: current.provenance,
                  addedLines,
                  removedLines,
                  sourceMessageId,
                };
              }
              await this.updates.requestUpdate(
                { userId: input.userId, triggerType: 'MEMORY_CHANGED' },
                tx,
              );

              if (sourceMessageId) {
                if (
                  typeof tx.aiCoachMemoryExtractionJob?.updateMany ===
                  'function'
                ) {
                  await tx.aiCoachMemoryExtractionJob.updateMany({
                    where: {
                      userId: input.userId,
                      sourceMessageId,
                      status: { in: ['PENDING', 'FAILED'] },
                    },
                    data: {
                      status: 'SUCCEEDED',
                      finishedAt: now,
                      nextRetryAt: null,
                      decisionJson: json({
                        operation: 'SKIPPED_EXPLICIT_PROPOSAL',
                        reason: 'DIRECT_MEMORY_UPDATE',
                        sourceMessageId,
                        documentVersion: nextDoc.version,
                      }),
                    },
                  });
                }

                const sourceMessage =
                  typeof tx.aiCoachMessage?.findFirst === 'function'
                    ? await tx.aiCoachMessage.findFirst({
                        where: { id: sourceMessageId, userId: input.userId },
                        select: { id: true, sessionId: true },
                      })
                    : null;
                if (
                  sourceMessage &&
                  typeof tx.aiCoachMemoryExtractionJob?.upsert === 'function'
                ) {
                  let effectiveSnapshot = snapshot;
                  if (
                    snapshot &&
                    typeof tx.aiCoachMemoryExtractionJob.findUnique ===
                      'function'
                  ) {
                    const existingMarker =
                      await tx.aiCoachMemoryExtractionJob.findUnique({
                        where: {
                          sourceMessageId_policyVersion: {
                            sourceMessageId: sourceMessage.id,
                            policyVersion: DIRECT_MEMORY_UPDATE_POLICY_VERSION,
                          },
                        },
                        select: { decisionJson: true },
                      });
                    const existingDecision = asObject(
                      existingMarker?.decisionJson,
                    );
                    const existingSnapshot = asObject(
                      existingDecision?.reversibleSnapshot,
                    ) as MemoryBackgroundUpdateSnapshot | null;
                    if (
                      existingDecision &&
                      !existingDecision.undoneAt &&
                      existingSnapshot &&
                      existingSnapshot.afterVersion === current.version &&
                      typeof existingSnapshot.beforeMarkdown === 'string' &&
                      typeof existingSnapshot.beforeVersion === 'number'
                    ) {
                      effectiveSnapshot = {
                        beforeVersion: existingSnapshot.beforeVersion,
                        afterVersion: nextDoc.version,
                        beforeMarkdown: existingSnapshot.beforeMarkdown,
                        afterMarkdown: nextDoc.markdown,
                        beforeTiming: existingSnapshot.beforeTiming ?? [],
                        beforeProvenance:
                          existingSnapshot.beforeProvenance ?? [],
                        ...computeMemoryLineDiff(
                          existingSnapshot.beforeMarkdown,
                          nextDoc.markdown,
                        ),
                        sourceMessageId: sourceMessage.id,
                      };
                    }
                  }

                  const markerDecision = json({
                    operation: 'DIRECT_TOOL_UPDATE',
                    sourceMessageId: sourceMessage.id,
                    documentVersion: nextDoc.version,
                    applied: true,
                    ...(effectiveSnapshot
                      ? { reversibleSnapshot: effectiveSnapshot }
                      : {}),
                  });
                  await tx.aiCoachMemoryExtractionJob.upsert({
                    where: {
                      sourceMessageId_policyVersion: {
                        sourceMessageId: sourceMessage.id,
                        policyVersion: DIRECT_MEMORY_UPDATE_POLICY_VERSION,
                      },
                    },
                    create: {
                      userId: input.userId,
                      sessionId: sourceMessage.sessionId,
                      sourceMessageId: sourceMessage.id,
                      policyVersion: DIRECT_MEMORY_UPDATE_POLICY_VERSION,
                      status: 'SUCCEEDED',
                      finishedAt: now,
                      decisionJson: markerDecision,
                    },
                    update: {
                      status: 'SUCCEEDED',
                      finishedAt: now,
                      nextRetryAt: null,
                      decisionJson: markerDecision,
                    },
                  });
                }
              }
            }

            return {
              document: nextDoc,
              applied: hasNetChange,
              noOp: !hasNetChange,
              addedLines,
              removedLines,
              attempts: attempt,
            };
          },
          { maxWait: 5_000, timeout: 15_000 },
        );
      } catch (error) {
        if (!isRetryableDirectMemoryError(error) || attempt >= maxAttempts) {
          throw error;
        }
        await new Promise<void>((resolve) => {
          setTimeout(resolve, serializableRetryDelayMs(attempt));
        });
      }
    }
  }

  apply(input: Parameters<AthleteMemoryDocumentStore['apply']>[0]) {
    return this.prisma.$transaction(
      async (tx) => {
        await lock(tx, input.userId);
        const job = await tx.aiCoachMemoryExtractionJob.findFirst({
          where: {
            id: input.jobId,
            userId: input.userId,
            sourceMessageId: input.sourceMessageId,
            status: 'RUNNING',
            leaseOwner: input.leaseOwner,
            leaseExpiresAt: { gt: new Date() },
          },
        });
        if (!job)
          throw new MemoryIsolationError('Memory job lease is no longer valid');
        if (!(await this.preferences.isEnabled(input.userId, tx)))
          throw new MemoryIsolationError('Memory is disabled');
        const source = await tx.aiCoachMessage.findFirst({
          where: {
            id: input.sourceMessageId,
            userId: input.userId,
            sessionId: job.sessionId,
            role: 'USER',
          },
        });
        if (!source) throw new MemoryIsolationError('Memory source is missing');
        if (
          await hasExplicitMemoryProposalForSourceMessage(
            tx,
            input.userId,
            input.sourceMessageId,
          )
        ) {
          const skipped = await tx.aiCoachMemoryExtractionJob.updateMany({
            where: {
              id: job.id,
              status: 'RUNNING',
              leaseOwner: input.leaseOwner,
            },
            data: {
              status: 'SUCCEEDED',
              model: input.model,
              finishedAt: new Date(),
              leaseOwner: null,
              leaseExpiresAt: null,
              lastError: null,
              nextRetryAt: null,
              decisionJson: {
                operation: 'SKIPPED_EXPLICIT_PROPOSAL',
                sourceMessageId: input.sourceMessageId,
              },
            },
          });
          if (skipped.count !== 1)
            throw new MemoryIsolationError('Memory job lease was lost');
          return { applied: false };
        }
        const currentRow = await this.ensureRow(tx, input.userId);
        if (currentRow.version !== input.expectedVersion)
          throw new MemoryDocumentConflictError(
            'Memory document version conflict',
          );
        const current = applyReadRefresh(record(currentRow));
        const content = validateMemoryDocumentUpdate(input, current, {
          sourceCreatedAt: source.createdAt,
          asOfLocalDate: input.asOfLocalDate,
        });
        const currentNormalizedLines = new Set(
          current.markdown.replace(/\r\n?/g, '\n').split('\n'),
        );
        const currentProvenanceByLine = new Map<string, string[]>();
        for (const entry of current.provenance) {
          const normalizedText = normalizeStoredLineText(entry.text);
          const existing = currentProvenanceByLine.get(normalizedText);
          currentProvenanceByLine.set(
            normalizedText,
            existing
              ? [...new Set([...existing, ...entry.sourceMessageIds])]
              : [...entry.sourceMessageIds],
          );
        }
        const obsolete =
          current.userEditedAt && source.createdAt <= current.userEditedAt;
        const changed =
          !obsolete &&
          (current.markdown !== content.markdown ||
            JSON.stringify(current.timing) !== JSON.stringify(content.timing));
        const snapshot: MemoryBackgroundUpdateSnapshot | undefined = changed
          ? {
              beforeVersion: current.version,
              afterVersion: current.version + 1,
              beforeMarkdown: current.markdown,
              afterMarkdown: content.markdown,
              beforeTiming: current.timing,
              beforeProvenance: current.provenance,
              ...computeMemoryLineDiff(current.markdown, content.markdown),
              sourceMessageId: source.id,
            }
          : undefined;
        const completed = await tx.aiCoachMemoryExtractionJob.updateMany({
          where: {
            id: job.id,
            status: 'RUNNING',
            leaseOwner: input.leaseOwner,
          },
          data: {
            status: 'SUCCEEDED',
            model: input.model,
            finishedAt: new Date(),
            leaseOwner: null,
            leaseExpiresAt: null,
            lastError: null,
            nextRetryAt: null,
            decisionJson: json({
              operation: obsolete
                ? 'OBSOLETE_SOURCE'
                : changed
                  ? 'DOCUMENT_UPDATE'
                  : 'IGNORE',
              ...(snapshot ? { reversibleSnapshot: snapshot } : {}),
            }),
          },
        });
        if (completed.count !== 1)
          throw new MemoryIsolationError('Memory job lease was lost');
        if (!changed) return { applied: false };
        await tx.athleteMemoryDocument.update({
          where: { userId: input.userId },
          data: {
            markdown: content.markdown,
            timing: json(content.timing),
            version: { increment: 1 },
            provenance: json(
              content.markdown
                .split('\n')
                .filter((line) => line.trim())
                .map((text) => {
                  const lineageItem = content.lineage.find(
                    (item) => item.text === text,
                  );
                  return {
                    text,
                    sourceMessageIds: isStructuralMemoryLine(text)
                      ? []
                      : currentNormalizedLines.has(text)
                        ? (currentProvenanceByLine.get(text) ?? [])
                        : [
                            ...new Set([
                              ...(lineageItem?.previousLines ?? []).flatMap(
                                (previousLine) =>
                                  currentProvenanceByLine.get(previousLine) ??
                                  [],
                              ),
                              ...(lineageItem?.usesSourceMessage
                                ? [source.id]
                                : []),
                            ]),
                          ],
                  };
                }),
            ),
          },
        });
        await this.updates.requestUpdate(
          { userId: input.userId, triggerType: 'MEMORY_CHANGED' },
          tx,
        );
        return { applied: true, jobId: job.id, snapshot };
      },
      { maxWait: 5_000, timeout: 15_000 },
    );
  }

  undoBackgroundUpdate(input: {
    userId: string;
    jobId: string;
  }): Promise<MemoryDocumentRecord> {
    return this.prisma.$transaction(async (tx) => {
      await lock(tx, input.userId);
      const job = await tx.aiCoachMemoryExtractionJob.findFirst({
        where: {
          id: input.jobId,
          userId: input.userId,
          status: 'SUCCEEDED',
        },
      });
      const decision = asObject(job?.decisionJson);
      const snapshot = asObject(
        decision?.reversibleSnapshot,
      ) as MemoryBackgroundUpdateSnapshot | null;
      if (!job || !decision || !snapshot) {
        throw new MemoryValidationError(
          'Reversible memory background update not found',
        );
      }
      if (decision.undoneAt) {
        throw new MemoryValidationError(
          'Memory background update was already undone',
        );
      }
      const currentRow = await tx.athleteMemoryDocument.findUnique({
        where: { userId: input.userId },
      });
      if (!currentRow || currentRow.version !== snapshot.afterVersion) {
        throw new MemoryDocumentConflictError(
          'Memory document version conflict; subsequent edits prevent automatic undo',
        );
      }
      const restored = await tx.athleteMemoryDocument.update({
        where: { userId: input.userId },
        data: {
          markdown: snapshot.beforeMarkdown,
          timing: json(snapshot.beforeTiming ?? []),
          provenance: json(snapshot.beforeProvenance ?? []),
          version: { increment: 1 },
        },
      });
      await tx.aiCoachMemoryExtractionJob.update({
        where: { id: job.id },
        data: {
          decisionJson: json({
            ...decision,
            operation: 'DOCUMENT_UPDATE_UNDONE',
            undoneAt: new Date().toISOString(),
          }),
        },
      });
      await this.updates.requestUpdate(
        { userId: input.userId, triggerType: 'MEMORY_CHANGED' },
        tx,
      );
      return record(restored);
    });
  }
}

import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { AthleteStateUpdates } from '@/athlete-state/updates/athlete-state-updates.service';
import { AthleteMemoryPreferenceService } from '../../application/athlete-memory-preference.service';
import type {
  AthleteMemoryDocumentStore,
  MemoryDocumentRecord,
} from '../../application/ports/athlete-memory-document-store';
import {
  refreshMemoryDocument,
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

/** Clear current content and invalidate old in-flight extraction inputs. */
export async function clearMemoryDocument(tx: Tx, userId: string) {
  await lock(tx, userId);
  await tx.athleteMemoryDocument.upsert({
    where: { userId },
    create: {
      userId,
      markdown: '',
      timing: [],
      provenance: [],
      userEditedAt: new Date(),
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
      .filter((line) =>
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

function refreshedProvenance(
  current: MemoryDocumentRecord,
  markdown: string,
): MemoryDocumentRecord['provenance'] {
  return markdown
    .split('\n')
    .filter((line) => line.trim())
    .map((text) => ({
      text,
      sourceMessageIds:
        current.provenance.find(
          (line) =>
            line.text === text ||
            text.startsWith(line.text + ' _(status needs confirmation'),
        )?.sourceMessageIds ?? [],
    }));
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

  async clear(userId: string) {
    await this.prisma.$transaction(async (tx) => {
      await clearMemoryDocument(tx, userId);
      await tx.aiCoachMemoryExtractionJob.deleteMany({ where: { userId } });
      await this.updates.requestUpdate(
        { userId, triggerType: 'MEMORY_CHANGED' },
        tx,
      );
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
    },
    transaction?: Tx,
  ) {
    const run = async (tx: Tx) => {
      await lock(tx, input.userId);
      const currentRow = await this.ensureRow(tx, input.userId);
      if (currentRow.version !== input.expectedVersion)
        throw new MemoryValidationError('Memory document version conflict');
      const current = applyReadRefresh(record(currentRow));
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

  apply(input: Parameters<AthleteMemoryDocumentStore['apply']>[0]) {
    return this.prisma.$transaction(async (tx) => {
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
      const currentRow = await this.ensureRow(tx, input.userId);
      if (currentRow.version !== input.expectedVersion)
        throw new MemoryValidationError('Memory document version conflict');
      const current = applyReadRefresh(record(currentRow));
      const content = validateMemoryDocumentUpdate(input, current);
      const obsolete =
        current.userEditedAt && source.createdAt <= current.userEditedAt;
      const changed =
        !obsolete &&
        (current.markdown !== input.markdown ||
          JSON.stringify(current.timing) !== JSON.stringify(content.timing));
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
          decisionJson: {
            operation: obsolete
              ? 'OBSOLETE_SOURCE'
              : changed
                ? 'DOCUMENT_UPDATE'
                : 'IGNORE',
          },
        },
      });
      if (completed.count !== 1)
        throw new MemoryIsolationError('Memory job lease was lost');
      if (!changed) return { applied: false };
      await tx.athleteMemoryDocument.update({
        where: { userId: input.userId },
        data: {
          markdown: input.markdown,
          timing: json(content.timing),
          version: { increment: 1 },
          provenance: json(
            input.markdown
              .split('\n')
              .filter((line) => line.trim())
              .map((text) => ({
                text,
                sourceMessageIds: current.markdown.split('\n').includes(text)
                  ? (current.provenance.find(
                      (line) => line.text === text,
                    )?.sourceMessageIds ?? [])
                  : [
                      ...new Set([
                        ...(
                          content.lineage.find((item) => item.text === text)
                            ?.previousLines ?? []
                        ).flatMap(
                          (previousLine) =>
                            current.provenance.find(
                              (line) => line.text === previousLine,
                            )?.sourceMessageIds ?? [],
                        ),
                        ...(content.lineage.find((item) => item.text === text)
                          ?.usesSourceMessage
                          ? [source.id]
                          : []),
                      ]),
                    ],
              })),
          ),
        },
      });
      await this.updates.requestUpdate(
        { userId: input.userId, triggerType: 'MEMORY_CHANGED' },
        tx,
      );
      return { applied: true };
    });
  }
}

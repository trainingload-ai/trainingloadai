import { describe, expect, it, jest } from '@jest/globals';
import { PrismaAthleteMemoryDocumentStore } from './prisma-athlete-memory-document.store';

describe('PrismaAthleteMemoryDocumentStore legacy CRLF provenance handling', () => {
  it('preserves unchanged provenance and inherits rewritten provenance when historical rows have trailing \\r', async () => {
    let persistedUpdate: Record<string, unknown> | undefined;
    const nowMs = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const updatedAt = new Date(nowMs - 6 * dayMs);
    const messageCreatedAt = new Date(nowMs - 5 * dayMs);
    const futureReviewAfterDate = new Date(nowMs + 7 * dayMs);
    futureReviewAfterDate.setUTCHours(0, 0, 0, 0);
    const futureReviewAfterIso = futureReviewAfterDate.toISOString();
    const futureReviewAfterOffset = futureReviewAfterIso.replace(
      /\.000Z$/,
      '+00:00',
    );

    const tx = {
      $executeRaw: jest.fn(async () => 1),
      aiCoachMemoryExtractionJob: {
        findFirst: jest.fn(async () => ({
          id: 'job-crlf-1',
          userId: 'athlete-1',
          sessionId: 'session-1',
          sourceMessageId: 'msg-new-3',
          status: 'RUNNING',
          leaseOwner: 'owner-1',
        })),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      aiCoachMessage: {
        findFirst: jest.fn(async () => ({
          id: 'msg-new-3',
          userId: 'athlete-1',
          sessionId: 'session-1',
          role: 'USER',
          createdAt: messageCreatedAt,
        })),
      },
      athleteMemoryDocument: {
        findUnique: jest.fn(async () => ({
          userId: 'athlete-1',
          // Historical CRLF markdown whose prior split('\n') left trailing \r in provenance[].text
          markdown:
            '# Athlete memory\r\n\r\n- Left calf tight\r\n- Prefers morning runs',
          timing: [
            {
              text: '- Left calf tight\r',
              reviewAfter: futureReviewAfterIso,
            },
          ],
          provenance: [
            { text: '# Athlete memory\r', sourceMessageIds: [] },
            { text: '- Left calf tight\r', sourceMessageIds: ['msg-old-1'] },
            {
              text: '- Prefers morning runs\r',
              sourceMessageIds: ['msg-old-2'],
            },
          ],
          version: 4,
          updatedAt,
          userEditedAt: null,
        })),
        update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          persistedUpdate = data;
          return data;
        }),
      },
    };

    const store = new PrismaAthleteMemoryDocumentStore(
      {
        $transaction: jest.fn(async (cb: (client: typeof tx) => unknown) =>
          cb(tx),
        ),
      } as never,
      { isEnabled: jest.fn(async () => true) } as never,
      { requestUpdate: jest.fn(async () => undefined) } as never,
    );

    const applied = await store.apply({
      userId: 'athlete-1',
      expectedVersion: 4,
      jobId: 'job-crlf-1',
      leaseOwner: 'owner-1',
      sourceMessageId: 'msg-new-3',
      markdown:
        '# Athlete memory\r\n\r\n- Left calf tight\r\n- Prefers evening runs',
      timing: [
        {
          text: '- Left calf tight\r\n',
          reviewAfter: futureReviewAfterOffset,
        },
      ],
      lineage: [
        {
          text: '- Prefers evening runs\r',
          previousLines: ['- Prefers morning runs\r\n'],
          usesSourceMessage: true,
        },
      ],
      model: 'fixture-model',
    } as never);

    expect(applied.applied).toBe(true);
    expect(persistedUpdate?.markdown).toBe(
      '# Athlete memory\n\n- Left calf tight\n- Prefers evening runs',
    );
    expect(persistedUpdate?.timing).toEqual([
      {
        text: '- Left calf tight',
        reviewAfter: futureReviewAfterIso,
      },
    ]);

    const persistedProvenance = persistedUpdate?.provenance as Array<{
      text: string;
      sourceMessageIds: string[];
    }>;
    expect(persistedProvenance).toEqual([
      { text: '# Athlete memory', sourceMessageIds: [] },
      { text: '- Left calf tight', sourceMessageIds: ['msg-old-1'] },
      {
        text: '- Prefers evening runs',
        sourceMessageIds: ['msg-old-2', 'msg-new-3'],
      },
    ]);
    for (const entry of persistedProvenance) {
      expect(entry.text).not.toMatch(/[\r\n]/);
    }
  });
});

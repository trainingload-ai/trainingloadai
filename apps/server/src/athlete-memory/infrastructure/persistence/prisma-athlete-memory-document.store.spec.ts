import { describe, expect, it, jest } from '@jest/globals';
import {
  ONBOARDING_BLOCK_END,
  ONBOARDING_BLOCK_START,
} from '@/onboarding/onboarding-memory-seeder';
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

describe('PrismaAthleteMemoryDocumentStore heading provenance invariants', () => {
  const TEMPLATE_HEADINGS = [
    '# Athlete memory',
    '## Training background',
    '## Preferences and regular constraints',
    '## Current goals',
    '## Recent context',
  ];

  function createEmptyDocApplyHarness(sourceMessageId: string) {
    let currentRow = {
      userId: 'athlete-1',
      markdown: '',
      timing: [] as unknown[],
      provenance: [] as Array<{ text: string; sourceMessageIds: string[] }>,
      version: 1,
      updatedAt: new Date(Date.now() - 60_000),
      userEditedAt: null,
    };
    const messageCreatedAt = new Date(Date.now() - 30_000);
    const tx = {
      $executeRaw: jest.fn(async () => 1),
      aiCoachMemoryExtractionJob: {
        findFirst: jest.fn(async () => ({
          id: `job-${sourceMessageId}`,
          userId: 'athlete-1',
          sessionId: 'session-1',
          sourceMessageId,
          status: 'RUNNING',
          leaseOwner: 'owner-1',
        })),
        updateMany: jest.fn(async () => ({ count: 1 })),
        deleteMany: jest.fn(async () => ({ count: 1 })),
      },
      aiCoachMessage: {
        findFirst: jest.fn(async () => ({
          id: sourceMessageId,
          userId: 'athlete-1',
          sessionId: 'session-1',
          role: 'USER',
          createdAt: messageCreatedAt,
        })),
      },
      athleteMemoryDocument: {
        findUnique: jest.fn(async () => currentRow),
        update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
          currentRow = {
            ...currentRow,
            markdown: data.markdown as string,
            timing: data.timing as unknown[],
            provenance: data.provenance as Array<{
              text: string;
              sourceMessageIds: string[];
            }>,
            version: currentRow.version + 1,
          };
          return currentRow;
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
    return { store, getRow: () => currentRow };
  }

  it('persists empty heading provenance when initializing an empty document with headings omitted from lineage', async () => {
    const { store, getRow } = createEmptyDocApplyHarness('msg-init-1');
    const markdown = [
      '# Athlete memory',
      '',
      '## Training background',
      '- Runs 50 km/week',
      '',
      '## Preferences and regular constraints',
      '- Prefers morning sessions',
      '',
      '## Current goals',
      '',
      '## Recent context',
    ].join('\n');

    const applied = await store.apply({
      userId: 'athlete-1',
      expectedVersion: 1,
      jobId: 'job-msg-init-1',
      leaseOwner: 'owner-1',
      sourceMessageId: 'msg-init-1',
      markdown,
      timing: [],
      lineage: [
        {
          text: '- Runs 50 km/week',
          previousLines: [],
          usesSourceMessage: true,
        },
        {
          text: '- Prefers morning sessions',
          previousLines: [],
          usesSourceMessage: true,
        },
      ],
      model: 'fixture-model',
    } as never);

    expect(applied.applied).toBe(true);
    const row = getRow();
    expect(row.version).toBe(2);
    expect(row.provenance).toHaveLength(TEMPLATE_HEADINGS.length + 2);
    expect(row.provenance).toEqual([
      { text: '# Athlete memory', sourceMessageIds: [] },
      { text: '## Training background', sourceMessageIds: [] },
      { text: '- Runs 50 km/week', sourceMessageIds: ['msg-init-1'] },
      {
        text: '## Preferences and regular constraints',
        sourceMessageIds: [],
      },
      {
        text: '- Prefers morning sessions',
        sourceMessageIds: ['msg-init-1'],
      },
      { text: '## Current goals', sourceMessageIds: [] },
      { text: '## Recent context', sourceMessageIds: [] },
    ]);
  });

  it('forces sourceMessageIds to [] for headings even if lineage sets usesSourceMessage: true so retractSources never deletes headings', async () => {
    const { store, getRow } = createEmptyDocApplyHarness('msg-init-2');
    const markdown = [
      '# Athlete memory',
      '',
      '## Training background',
      '',
      '## Preferences and regular constraints',
      '',
      '## Current goals',
      '- Target autumn half marathon',
      '',
      '## Recent context',
    ].join('\n');

    const applied = await store.apply({
      userId: 'athlete-1',
      expectedVersion: 1,
      jobId: 'job-msg-init-2',
      leaseOwner: 'owner-1',
      sourceMessageId: 'msg-init-2',
      markdown,
      timing: [],
      lineage: [
        {
          text: '# Athlete memory',
          previousLines: [],
          usesSourceMessage: true,
        },
        {
          text: '## Current goals',
          previousLines: [],
          usesSourceMessage: true,
        },
        {
          text: '- Target autumn half marathon',
          previousLines: [],
          usesSourceMessage: true,
        },
      ],
      model: 'fixture-model',
    } as never);

    expect(applied.applied).toBe(true);
    const afterApply = getRow();
    for (const heading of TEMPLATE_HEADINGS) {
      expect(afterApply.provenance).toContainEqual({
        text: heading,
        sourceMessageIds: [],
      });
    }
    expect(afterApply.provenance).toContainEqual({
      text: '- Target autumn half marathon',
      sourceMessageIds: ['msg-init-2'],
    });

    const retractedCount = await store.retractSources('athlete-1', [
      'msg-init-2',
    ]);
    expect(retractedCount).toBe(1);
    const afterRetract = getRow();
    expect(afterRetract.markdown).not.toContain(
      '- Target autumn half marathon',
    );
    for (const heading of TEMPLATE_HEADINGS) {
      expect(afterRetract.markdown).toContain(heading);
      expect(afterRetract.provenance).toContainEqual({
        text: heading,
        sourceMessageIds: [],
      });
    }
  });

  it('persists empty provenance for managed onboarding markers and never deletes headings or splits onboarding marker pairs on retractSources', async () => {
    const { store, getRow } = createEmptyDocApplyHarness('msg-init-3');
    const markdown = [
      '# Athlete memory',
      '',
      '## Training background',
      ONBOARDING_BLOCK_START,
      '- Training experience level: Intermediate.',
      ONBOARDING_BLOCK_END,
      '',
      '## Preferences and regular constraints',
      '- Prefers trail runs',
      '',
      '## Current goals',
      '',
      '## Recent context',
    ].join('\n');

    const applied = await store.apply({
      userId: 'athlete-1',
      expectedVersion: 1,
      jobId: 'job-msg-init-3',
      leaseOwner: 'owner-1',
      sourceMessageId: 'msg-init-3',
      markdown,
      timing: [],
      lineage: [
        {
          text: ONBOARDING_BLOCK_START,
          previousLines: [],
          usesSourceMessage: true,
        },
        {
          text: '- Training experience level: Intermediate.',
          previousLines: [],
          usesSourceMessage: true,
        },
        {
          text: ONBOARDING_BLOCK_END,
          previousLines: [],
          usesSourceMessage: true,
        },
        {
          text: '- Prefers trail runs',
          previousLines: [],
          usesSourceMessage: true,
        },
      ],
      model: 'fixture-model',
    } as never);

    expect(applied.applied).toBe(true);
    const afterApply = getRow();
    expect(afterApply.provenance).toContainEqual({
      text: ONBOARDING_BLOCK_START,
      sourceMessageIds: [],
    });
    expect(afterApply.provenance).toContainEqual({
      text: ONBOARDING_BLOCK_END,
      sourceMessageIds: [],
    });
    expect(afterApply.provenance).toContainEqual({
      text: '- Prefers trail runs',
      sourceMessageIds: ['msg-init-3'],
    });

    const retractedCount = await store.retractSources('athlete-1', [
      'msg-init-3',
    ]);
    expect(retractedCount).toBe(2);
    const afterRetract = getRow();
    expect(afterRetract.markdown).not.toContain('- Prefers trail runs');
    expect(afterRetract.markdown).not.toContain(
      '- Training experience level: Intermediate.',
    );
    for (const heading of TEMPLATE_HEADINGS) {
      expect(afterRetract.markdown).toContain(heading);
    }
    expect(afterRetract.markdown).toContain(ONBOARDING_BLOCK_START);
    expect(afterRetract.markdown).toContain(ONBOARDING_BLOCK_END);
    expect(afterRetract.provenance).toContainEqual({
      text: ONBOARDING_BLOCK_START,
      sourceMessageIds: [],
    });
    expect(afterRetract.provenance).toContainEqual({
      text: ONBOARDING_BLOCK_END,
      sourceMessageIds: [],
    });
  });

  it('defensively preserves structural lines in retractSources even if legacy provenance rows tagged them with a sourceMessageId', async () => {
    let persistedMarkdown = '';
    const tx = {
      $executeRaw: jest.fn(async () => 1),
      aiCoachMemoryExtractionJob: {
        deleteMany: jest.fn(async () => ({ count: 1 })),
      },
      athleteMemoryDocument: {
        findUnique: jest.fn(async () => ({
          userId: 'athlete-1',
          markdown: [
            '# Athlete memory',
            '## Training background',
            ONBOARDING_BLOCK_START,
            '- Legacy sourced line',
            ONBOARDING_BLOCK_END,
          ].join('\n'),
          timing: [],
          provenance: [
            { text: '# Athlete memory', sourceMessageIds: ['msg-legacy-1'] },
            {
              text: '## Training background',
              sourceMessageIds: ['msg-legacy-1'],
            },
            {
              text: ONBOARDING_BLOCK_START,
              sourceMessageIds: ['msg-legacy-1'],
            },
            {
              text: '- Legacy sourced line',
              sourceMessageIds: ['msg-legacy-1'],
            },
            {
              text: ONBOARDING_BLOCK_END,
              sourceMessageIds: ['msg-legacy-1'],
            },
          ],
          version: 3,
          updatedAt: new Date(),
          userEditedAt: null,
        })),
        update: jest.fn(async ({ data }: { data: { markdown: string } }) => {
          persistedMarkdown = data.markdown;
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

    const retractedCount = await store.retractSources('athlete-1', [
      'msg-legacy-1',
    ]);
    expect(retractedCount).toBe(1);
    expect(persistedMarkdown).not.toContain('- Legacy sourced line');
    expect(persistedMarkdown).toContain('# Athlete memory');
    expect(persistedMarkdown).toContain('## Training background');
    expect(persistedMarkdown).toContain(ONBOARDING_BLOCK_START);
    expect(persistedMarkdown).toContain(ONBOARDING_BLOCK_END);
  });
});

import { fork, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { CoachDecisionState, PrismaClient } from '@prisma/client';
import {
  DIRECT_MEMORY_UPDATE_POLICY_VERSION,
  hasExplicitMemoryProposalForSourceMessage,
  PrismaAthleteMemoryDocumentStore,
} from './prisma-athlete-memory-document.store';
import { AthleteMemoryDocumentService } from '../../application/athlete-memory-document.service';
import { CoachMemoryExtractionEnqueuer } from '@/api/ai/memory/coach-memory-extraction-enqueuer.service';
import { CoachPendingProposalService } from '@/api/ai/coach-pending-proposal.service';

// The shared helper runs the real complete Core migration chain on an isolated PostgreSQL engine.
describe('Current athlete.md persistence', () => {
  let database: ChildProcess;
  let prisma: PrismaClient;
  let store: PrismaAthleteMemoryDocumentStore;
  let service: AthleteMemoryDocumentService;
  let enabled = true;
  let nextSeq = 1;
  const requestUpdate = jest.fn(async () => {});
  beforeAll(async () => {
    database = fork(
      resolve(
        __dirname,
        '../../../athlete-state/infrastructure/spec/athlete-state-postgres.mjs',
      ),
      [],
      { execArgv: [], stdio: ['ignore', 'inherit', 'inherit', 'ipc'] },
    );
    const address = await new Promise<string>((done, reject) => {
      database.once('message', (value: { address: string }) =>
        done(value.address),
      );
      database.once('error', reject);
      database.once('exit', (code) =>
        reject(new Error(`Test database exited: ${code}`)),
      );
    });
    prisma = new PrismaClient({
      datasourceUrl: `postgresql://postgres:postgres@${address}/postgres?connection_limit=1&sslmode=disable`,
    });
    store = new PrismaAthleteMemoryDocumentStore(
      prisma as never,
      {
        isEnabled: async () => enabled,
        isAccountDeletionPending: async (uid: string, tx?: any) => {
          const row = await (tx ?? prisma).t_user.findUnique({
            where: { id: uid },
            select: { accountDeletionRequestedAt: true },
          });
          return !row || Boolean(row.accountDeletionRequestedAt);
        },
        set: async (_userId: string, nextEnabled: boolean) => {
          enabled = nextEnabled;
          return {
            available: true,
            enabled: nextEnabled,
            effectiveEnabled: nextEnabled,
            updatedAt: new Date().toISOString(),
            consentRequired: false,
          };
        },
      } as never,
      { requestUpdate } as never,
    );
    service = new AthleteMemoryDocumentService(store);
    await prisma.$connect();
  }, 30_000);
  afterAll(async () => {
    await prisma?.$disconnect();
    if (database && database.exitCode === null)
      await new Promise<void>((done) => {
        database.once('exit', () => done());
        database.send('close');
      });
  });
  beforeEach(async () => {
    enabled = true;
    nextSeq = 1;
    requestUpdate.mockClear();
    await prisma.$disconnect();
    await prisma.$connect();
    await prisma.$executeRawUnsafe('DELETE FROM t_user');
    await prisma.$executeRawUnsafe(
      "INSERT INTO t_user(id) VALUES ('athlete'),('other')",
    );
  });
  async function job(id = 'source', userId = 'athlete') {
    await prisma.aiCoachSession.upsert({
      where: { userId_id: { userId, id: 'session' } },
      create: { userId, id: 'session' },
      update: {},
    });
    await prisma.aiCoachMessage.create({
      data: {
        id,
        userId,
        sessionId: 'session',
        role: 'USER',
        content: 'I prefer evenings',
        sequence: nextSeq++,
        createdAt: new Date(Date.now() + 1000),
      },
    });
    await prisma.aiCoachMemoryExtractionJob.create({
      data: {
        id: `job-${id}`,
        userId,
        sessionId: 'session',
        sourceMessageId: id,
        policyVersion: 'athlete-document-v1',
        status: 'RUNNING',
        leaseOwner: 'worker',
        leaseExpiresAt: new Date(Date.now() + 60_000),
      },
    });
    return {
      userId,
      jobId: `job-${id}`,
      sourceMessageId: id,
      leaseOwner: 'worker',
      model: 'fixture',
    };
  }
  function apply(
    input: Omit<
      Parameters<AthleteMemoryDocumentService['apply']>[0],
      'lineage'
    > & {
      lineage?: Parameters<AthleteMemoryDocumentService['apply']>[0]['lineage'];
    },
  ) {
    return service.apply({
      ...input,
      lineage:
        input.lineage ??
        input.markdown
          .split('\n')
          .filter((text) => text.trim())
          .map((text) => ({
            text,
            previousLines: [],
            usesSourceMessage: true,
          })),
    });
  }
  it('saves one current document and rejects concurrent stale versions', async () => {
    const initial = await service.read('athlete');
    const outcomes = await Promise.allSettled([
      service.save({
        userId: 'athlete',
        expectedVersion: initial.version,
        markdown: '- Morning training',
      }),
      service.save({
        userId: 'athlete',
        expectedVersion: initial.version,
        markdown: '- Evening training',
      }),
    ]);
    expect(
      outcomes.filter((outcome) => outcome.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      outcomes.filter((outcome) => outcome.status === 'rejected'),
    ).toHaveLength(1);
    expect(await prisma.athleteMemoryDocument.count()).toBe(1);
    expect((await service.read('other')).markdown).toBe('');
  });
  it('atomically merges new evidence and withdraws only source-dependent current lines', async () => {
    const initial = await service.read('athlete');
    const saved = await service.save({
      userId: 'athlete',
      expectedVersion: initial.version,
      markdown: '- Own bike',
    });
    const source = await job();
    await apply({
      ...source,
      expectedVersion: saved.version,
      markdown: '- Own bike\n- Prefer evenings',
      timing: [],
    });
    expect((await service.read('athlete')).markdown).toContain(
      'Prefer evenings',
    );
    expect(
      (
        await prisma.aiCoachMemoryExtractionJob.findUniqueOrThrow({
          where: { id: source.jobId },
        })
      ).status,
    ).toBe('SUCCEEDED');
    await service.retractSources({
      userId: 'athlete',
      sourceMessageIds: [source.sourceMessageId],
    });
    expect((await service.read('athlete')).markdown).toBe('- Own bike');
    expect(await prisma.aiCoachMemoryExtractionJob.count()).toBe(0);
  });
  it('retains a document independently confirmed by the user after its chat source is removed', async () => {
    const initial = await service.read('athlete');
    const source = await job();
    await apply({
      ...source,
      expectedVersion: initial.version,
      markdown: '- Evening training',
      timing: [],
    });
    const merged = await service.read('athlete');
    await service.save({
      userId: 'athlete',
      expectedVersion: merged.version,
      markdown: merged.markdown,
    });
    await service.retractSources({
      userId: 'athlete',
      sourceMessageIds: [source.sourceMessageId],
    });
    expect((await service.read('athlete')).markdown).toBe('- Evening training');
  });
  it('clears content, metadata and outstanding jobs without recreating old content', async () => {
    const initial = await service.read('athlete');
    const source = await job();
    await apply({
      ...source,
      expectedVersion: initial.version,
      markdown: '- Morning training',
      timing: [],
    });
    await service.clear('athlete');
    expect(await service.read('athlete')).toMatchObject({
      markdown: '',
      provenance: [],
      timing: [],
    });
    expect(await prisma.aiCoachMemoryExtractionJob.count()).toBe(0);
    expect(await service.read('athlete')).toMatchObject({ markdown: '' });
  });
  it('expires a temporary line and preserves provenance when an unresolved condition needs confirmation', async () => {
    await prisma.athleteMemoryDocument.create({
      data: {
        userId: 'athlete',
        markdown: '- Travel\n- Foot pain',
        timing: [
          { text: '- Travel', validUntil: '2026-01-01T00:00:00Z' },
          { text: '- Foot pain', reviewAfter: '2026-01-01T00:00:00Z' },
        ],
        provenance: [{ text: '- Foot pain', sourceMessageIds: ['source'] }],
      },
    });
    const current = await service.read('athlete');
    expect(current.markdown).not.toContain('Travel');
    expect(current.markdown).toContain('needs confirmation');
    expect(current.version).toBe(1);
    expect(requestUpdate).not.toHaveBeenCalled();
    expect(
      (
        await prisma.athleteMemoryDocument.findUniqueOrThrow({
          where: { userId: 'athlete' },
        })
      ).version,
    ).toBe(1);
    await service.retractSources({
      userId: 'athlete',
      sourceMessageIds: ['source'],
    });
    expect((await service.read('athlete')).markdown).not.toContain('Foot pain');
  });
  it('rechecks memory permission and source ownership before committing model output', async () => {
    const initial = await service.read('athlete');
    const source = await job();
    enabled = false;
    await expect(
      apply({
        ...source,
        expectedVersion: initial.version,
        markdown: '- Evening training',
        timing: [],
      }),
    ).rejects.toThrow('disabled');
    enabled = true;
    await expect(
      apply({
        ...source,
        userId: 'other',
        expectedVersion: 1,
        markdown: '- Evening training',
        timing: [],
      }),
    ).rejects.toThrow();
    expect((await service.read('athlete')).markdown).toBe('');
  });
  it('does not attach unrelated old chat sources to a new independent fact', async () => {
    const initial = await service.read('athlete');
    const first = await job();
    await apply({
      ...first,
      expectedVersion: initial.version,
      markdown: '- Prefers mornings',
      timing: [],
    });
    const current = await service.read('athlete');
    const second = await job('source-b');
    await apply({
      ...second,
      expectedVersion: current.version,
      markdown: '- Prefers mornings\n- Peanut allergy',
      timing: [],
    });
    await service.retractSources({
      userId: 'athlete',
      sourceMessageIds: ['source'],
    });
    expect((await service.read('athlete')).markdown).toContain(
      'Peanut allergy',
    );
    expect((await service.read('athlete')).markdown).not.toContain(
      'Prefers mornings',
    );
  });
  it('keeps independently confirmed user content independent after pure rewording', async () => {
    const initial = await service.read('athlete');
    const saved = await service.save({
      userId: 'athlete',
      expectedVersion: initial.version,
      markdown: '- Morning workouts preferred',
    });
    const source = await job();
    await apply({
      ...source,
      expectedVersion: saved.version,
      markdown: '- Prefers morning workouts',
      timing: [],
      lineage: [
        {
          text: '- Prefers morning workouts',
          previousLines: ['- Morning workouts preferred'],
          usesSourceMessage: false,
        },
      ],
    });
    await service.retractSources({
      userId: 'athlete',
      sourceMessageIds: ['source'],
    });
    expect((await service.read('athlete')).markdown).toBe(
      '- Prefers morning workouts',
    );
  });
  it('allows editing and automatically merging an existing migrated document over the normal length limit', async () => {
    const markdown = '- ' + 'x'.repeat(33_000);
    await prisma.athleteMemoryDocument.create({
      data: { userId: 'athlete', markdown },
    });
    const saved = await service.save({
      userId: 'athlete',
      expectedVersion: 1,
      markdown: markdown.replace('x', 'y'),
    });
    const source = await job();
    await apply({
      ...source,
      expectedVersion: saved.version,
      markdown: saved.markdown.replace('y', 'z'),
      timing: [],
    });
    expect((await service.read('athlete')).markdown.length).toBe(
      markdown.length,
    );
  });

  async function seedMemoryProposal(args: {
    id: string;
    state?: 'PROPOSED' | 'APPLIED' | 'REJECTED';
    sourceMessageId?: string | null;
    beforeMarkdown?: string;
    afterMarkdown?: string;
  }) {
    const plan = await prisma.plan.upsert({
      where: { id: 'plan-mem-test' },
      create: {
        id: 'plan-mem-test',
        userId: 'athlete',
        title: 'Primary',
        startDate: new Date('2026-12-01T00:00:00Z'),
        status: 'ACTIVE',
      },
      update: {},
    });
    const ctx = await prisma.coachContext.upsert({
      where: { id: 'ctx-mem-test' },
      create: {
        id: 'ctx-mem-test',
        userId: 'athlete',
        planId: plan.id,
        status: 'ACTIVE',
      },
      update: {},
    });
    const thread = await prisma.coachThread.upsert({
      where: { id: 'thread-mem-test' },
      create: {
        id: 'thread-mem-test',
        contextId: ctx.id,
        kind: 'MAIN',
        status: 'OPEN',
      },
      update: {},
    });
    const branch = await prisma.coachBranch.upsert({
      where: { id: 'branch-mem-test' },
      create: {
        id: 'branch-mem-test',
        contextId: ctx.id,
        threadId: thread.id,
        status: 'OPEN',
        baseEventSeq: 0,
        openedBy: 'athlete',
        openReason: 'entity_proposals',
      },
      update: {},
    });
    return prisma.coachDecision.create({
      data: {
        id: args.id,
        branchId: branch.id,
        contextId: ctx.id,
        state: args.state ?? 'PROPOSED',
        riskTier: 'HIGH',
        decisionType: 'ENTITY_ATHLETE_MEMORY_UPDATE',
        createdBy: 'athlete',
        payload: {
          summary: 'Sensitive knee note',
          dedupeKey: 'athlete-memory-document',
          payload: {
            kind: 'athlete_memory_update',
            operation: 'UPDATE',
            summary: 'Sensitive knee note',
            expectedDocumentVersion: 1,
            beforeMarkdown: args.beforeMarkdown ?? '- Secret A',
            afterMarkdown: args.afterMarkdown ?? '- Secret A\n- Secret B',
            addedLines: ['- Secret B'],
            removedLines: [],
            ...(args.sourceMessageId !== undefined
              ? { sourceMessageId: args.sourceMessageId }
              : {}),
          },
        },
      },
    });
  }

  it('M01: clear() atomically disables preference, increments version, rejects PROPOSED memory proposals and scrubs markdown copies', async () => {
    const initial = await service.read('athlete');
    await service.save({
      userId: 'athlete',
      expectedVersion: initial.version,
      markdown: '- Secret A',
    });
    await seedMemoryProposal({
      id: 'dec-m01-1',
      state: 'PROPOSED',
      beforeMarkdown: '- Secret A',
      afterMarkdown: '- Secret A\n- Secret B',
    });

    const cleared = await service.clear('athlete', { enabled: false });
    expect(cleared.preference?.enabled).toBe(false);
    expect(cleared.version).toBe(3);

    const row = await prisma.coachDecision.findUniqueOrThrow({
      where: { id: 'dec-m01-1' },
    });
    expect(row.state).toBe('REJECTED');
    expect(JSON.stringify(row.payload)).not.toContain('Secret A');
    expect(JSON.stringify(row.payload)).not.toContain('Secret B');

    await expect(
      service.applyExplicitProposal({
        userId: 'athlete',
        payload: {
          kind: 'athlete_memory_update',
          operation: 'UPDATE',
          summary: 'Attempt while disabled',
          expectedDocumentVersion: cleared.version,
          beforeMarkdown: '',
          afterMarkdown: '- Sneaky write',
          addedLines: ['- Sneaky write'],
          removedLines: [],
        },
      }),
    ).rejects.toThrow('disabled');
  });

  it('M02: clearing an empty user bumps version so pre-clear proposals staged at virtual version 1 fail version checks', async () => {
    const emptyRead = await service.read('athlete');
    expect(emptyRead.version).toBe(1);

    const cleared = await service.clear('athlete');
    expect(cleared.version).toBe(2);

    await expect(
      service.save({
        userId: 'athlete',
        expectedVersion: 1,
        markdown: '- Stale pre-clear proposal',
      }),
    ).rejects.toThrow('version conflict');

    await expect(
      service.applyExplicitProposal({
        userId: 'athlete',
        payload: {
          kind: 'athlete_memory_update',
          operation: 'UPDATE',
          summary: 'Pre-clear proposal',
          expectedDocumentVersion: 1,
          beforeMarkdown: '',
          afterMarkdown: '- Stale pre-clear proposal',
          addedLines: ['- Stale pre-clear proposal'],
          removedLines: [],
        },
      }),
    ).rejects.toThrow('version conflict');
  });

  it('M03: rejects explicit proposal with refreshed diff when temporary line expired or reviewAfter crossed, without resurrecting expired items', async () => {
    const beforeDeadline = new Date('2026-12-13T10:00:00Z');
    const afterDeadline = new Date('2026-12-13T10:05:00Z');
    await prisma.athleteMemoryDocument.create({
      data: {
        userId: 'athlete',
        version: 4,
        markdown:
          '# Athlete memory\n\n## Recent context\n- Temp knee soreness\n\n## Preferences and regular constraints\n- Weekday 45m',
        timing: [
          {
            text: '- Temp knee soreness',
            validUntil: '2026-12-13T10:02:00Z',
          },
        ],
        provenance: [
          { text: '- Temp knee soreness', sourceMessageIds: ['src-temp'] },
        ],
      },
    });
    const baseMarkdown =
      '# Athlete memory\n\n## Recent context\n- Temp knee soreness\n\n## Preferences and regular constraints\n- Weekday 45m';
    const proposedAfter =
      '# Athlete memory\n\n## Recent context\n- Temp knee soreness\n\n## Preferences and regular constraints\n- Weekday 45m\n- Sunday long run';

    // After validUntil passes (DB version is still 4!), confirming stale proposal must reject with refreshed diff
    await expect(
      service.applyExplicitProposal({
        userId: 'athlete',
        now: afterDeadline,
        payload: {
          kind: 'athlete_memory_update',
          operation: 'UPDATE',
          summary: 'Add Sunday long run',
          section: 'Preferences and regular constraints',
          expectedDocumentVersion: 4,
          beforeMarkdown: baseMarkdown,
          afterMarkdown: proposedAfter,
          addedLines: ['- Sunday long run'],
          removedLines: [],
          baseTiming: [
            {
              text: '- Temp knee soreness',
              validUntil: '2026-12-13T10:02:00Z',
            },
          ],
        },
      }),
    ).rejects.toMatchObject({
      name: 'MemoryDocumentConflictError',
      refreshedDiff: expect.objectContaining({
        currentVersion: 4,
        addedLines: ['- Sunday long run'],
        removedLines: [],
      }),
    });
    const rejectedError = await service
      .applyExplicitProposal({
        userId: 'athlete',
        now: afterDeadline,
        payload: {
          kind: 'athlete_memory_update',
          operation: 'UPDATE',
          summary: 'Add Sunday long run',
          section: 'Preferences and regular constraints',
          expectedDocumentVersion: 4,
          beforeMarkdown: baseMarkdown,
          afterMarkdown: proposedAfter,
          addedLines: ['- Sunday long run'],
          removedLines: [],
        },
      })
      .catch((err) => err);
    expect(rejectedError.refreshedDiff.afterMarkdown).not.toContain(
      'Temp knee soreness',
    );
    // DB remains untouched at version 4
    expect(
      (
        await prisma.athleteMemoryDocument.findUniqueOrThrow({
          where: { userId: 'athlete' },
        })
      ).version,
    ).toBe(4);

    // Before deadline, confirming succeeds and preserves timing + provenance
    const appliedBefore = await service.applyExplicitProposal({
      userId: 'athlete',
      now: beforeDeadline,
      payload: {
        kind: 'athlete_memory_update',
        operation: 'UPDATE',
        summary: 'Add Sunday long run',
        section: 'Preferences and regular constraints',
        expectedDocumentVersion: 4,
        beforeMarkdown: baseMarkdown,
        afterMarkdown: proposedAfter,
        addedLines: ['- Sunday long run'],
        removedLines: [],
        baseTiming: [
          {
            text: '- Temp knee soreness',
            validUntil: '2026-12-13T10:02:00Z',
          },
        ],
      },
    });
    expect(appliedBefore.version).toBe(5);
    expect(appliedBefore.timing).toEqual([
      { text: '- Temp knee soreness', validUntil: '2026-12-13T10:02:00.000Z' },
    ]);

    // ReviewAfter crossing also rejects and preserves confirmation marker in refreshedDiff
    await prisma.athleteMemoryDocument.update({
      where: { userId: 'athlete' },
      data: {
        version: 6,
        markdown: '# Athlete memory\n\n## Recent context\n- Foot pain',
        timing: [{ text: '- Foot pain', reviewAfter: '2026-12-13T10:02:00Z' }],
      },
    });
    const reviewConflict = await service
      .applyExplicitProposal({
        userId: 'athlete',
        now: afterDeadline,
        payload: {
          kind: 'athlete_memory_update',
          operation: 'UPDATE',
          summary: 'Add preference',
          section: 'Preferences and regular constraints',
          expectedDocumentVersion: 6,
          beforeMarkdown: '# Athlete memory\n\n## Recent context\n- Foot pain',
          afterMarkdown:
            '# Athlete memory\n\n## Recent context\n- Foot pain\n\n## Preferences and regular constraints\n- Prefer trails',
          addedLines: ['- Prefer trails'],
          removedLines: [],
        },
      })
      .catch((err) => err);
    expect(reviewConflict.name).toBe('MemoryDocumentConflictError');
    expect(reviewConflict.refreshedDiff.afterMarkdown).toContain(
      'status needs confirmation',
    );
  });

  it('S13: skips background apply when explicit proposal exists for sourceMessageId and supports reversible undo for normal background updates', async () => {
    const initial = await service.read('athlete');
    const sourceExplicit = await job('msg-explicit');
    await seedMemoryProposal({
      id: 'dec-s13-rejected',
      state: 'REJECTED',
      sourceMessageId: 'msg-explicit',
    });

    const skipped = await apply({
      ...sourceExplicit,
      expectedVersion: initial.version,
      markdown: '- Never write Wednesdays',
      timing: [],
    });
    expect(skipped).toEqual({ applied: false });
    expect((await service.read('athlete')).markdown).toBe('');
    const skippedJob =
      await prisma.aiCoachMemoryExtractionJob.findUniqueOrThrow({
        where: { id: sourceExplicit.jobId },
      });
    expect(skippedJob.decisionJson).toMatchObject({
      operation: 'SKIPPED_EXPLICIT_PROPOSAL',
      sourceMessageId: 'msg-explicit',
    });

    // Normal background update stores reversible snapshot and can be undone cleanly
    const sourceBg = await job('msg-bg');
    const bgResult = await apply({
      ...sourceBg,
      expectedVersion: initial.version,
      markdown: '- Prefers evening sessions',
      timing: [],
    });
    expect(bgResult.applied).toBe(true);
    expect(bgResult.snapshot).toMatchObject({
      beforeVersion: 1,
      afterVersion: 2,
      beforeMarkdown: '',
      afterMarkdown: '- Prefers evening sessions',
      addedLines: ['- Prefers evening sessions'],
    });
    expect((await service.read('athlete')).markdown).toBe(
      '- Prefers evening sessions',
    );

    const undone = await service.undoBackgroundUpdate({
      userId: 'athlete',
      jobId: sourceBg.jobId,
    });
    expect(undone.markdown).toBe('');
    expect(undone.version).toBe(3);

    // Subsequent edit blocks automatic undo of another background job
    const sourceBg2 = await job('msg-bg-2');
    await apply({
      ...sourceBg2,
      expectedVersion: undone.version,
      markdown: '- Background line',
      timing: [],
    });
    await service.save({
      userId: 'athlete',
      expectedVersion: 4,
      markdown: '- User manually edited line',
    });
    await expect(
      service.undoBackgroundUpdate({
        userId: 'athlete',
        jobId: sourceBg2.jobId,
      }),
    ).rejects.toThrow('version conflict');
  });

  it('does not restore a line that expired before the section write acquired its lock', async () => {
    const userId = 'athlete';
    const reviewed = await service.save({
      userId,
      expectedVersion: 1,
      markdown: '## Goals\n- old\n- temporary',
    });
    await prisma.athleteMemoryDocument.update({
      where: { userId },
      data: {
        timing: [{ text: '- temporary', validUntil: '2001-01-01T00:00:00Z' }],
      },
    });
    const save = {
      userId,
      expectedVersion: reviewed.version,
      reviewed,
      markdown: '## Goals\n- new\n- temporary',
      timing: [],
      preserveProvenance: true,
    };
    await expect(store.save(save)).rejects.toThrow(/version conflict/);
    expect((await service.read(userId)).version).toBe(reviewed.version);
  });

  it('commits a section and its timing only in the caller transaction and rejects stale retries', async () => {
    const userId = 'athlete';
    const original = await service.save({
      userId,
      expectedVersion: 1,
      markdown: '## Goals\n- old',
    });
    const validUntil = '2099-01-01T00:00:00.000Z';
    const commit = async (rollback = false) =>
      prisma.$transaction(async (tx) => {
        const saved = await service.saveSection(
          original,
          'Goals',
          {
            op: 'replace',
            before: '- old',
            after: '- new',
            timing: { validUntil },
          },
          tx,
        );
        if (rollback) throw new Error('cancel');
        return saved;
      });
    enabled = false;
    await expect(commit()).rejects.toThrow(/version conflict/);
    enabled = true;
    await expect(commit(true)).rejects.toThrow('cancel');
    expect(await service.read(userId)).toMatchObject(original);
    await expect(commit()).resolves.toMatchObject({
      version: original.version + 1,
      timing: [{ text: '- new', validUntil }],
    });
    await expect(commit()).rejects.toThrow(/version conflict/);
  });

  it('auto-maintains athlete.md directly across turns, deduplicates same-turn extraction, allows next-turn extraction, and stays idempotent on no-op', async () => {
    const userId = 'athlete';
    await prisma.aiCoachSession.create({
      data: { userId, id: 'session-direct' },
    });
    await prisma.aiCoachMessage.create({
      data: {
        id: 'turn-1-msg',
        userId,
        sessionId: 'session-direct',
        role: 'USER',
        content: 'Remember I cannot train on Wednesdays',
        sequence: 1,
      },
    });
    await prisma.aiCoachMemoryExtractionJob.create({
      data: {
        id: 'job-turn-1',
        userId,
        sessionId: 'session-direct',
        sourceMessageId: 'turn-1-msg',
        policyVersion: 'athlete-document-v1',
        status: 'PENDING',
      },
    });

    // Turn 1: direct write updates athlete.md immediately and skips same-turn background job
    const turn1 = await service.applyDirectUpdate({
      userId,
      operation: 'UPDATE',
      summary: 'No Wednesday training',
      section: 'Preferences and regular constraints',
      addedLines: ['Cannot train on Wednesdays'],
      sourceMessageId: 'turn-1-msg',
      sessionId: 'session-direct',
    });
    expect(turn1).toMatchObject({
      applied: true,
      noOp: false,
      attempts: 1,
      addedLines: ['- Cannot train on Wednesdays'],
    });
    expect(turn1.document.version).toBe(2);
    expect(turn1.document.markdown).toContain('- Cannot train on Wednesdays');

    // Zero PROPOSED ENTITY_ATHLETE_MEMORY_UPDATE decisions created
    const memoryDecisions = await prisma.coachDecision.count({
      where: { decisionType: 'ENTITY_ATHLETE_MEMORY_UPDATE' },
    });
    expect(memoryDecisions).toBe(0);

    // Existing PENDING job for turn-1 is marked SUCCEEDED/skipped
    const turn1Job = await prisma.aiCoachMemoryExtractionJob.findUnique({
      where: { id: 'job-turn-1' },
    });
    expect(turn1Job?.status).toBe('SUCCEEDED');
    expect(turn1Job?.decisionJson).toMatchObject({
      operation: 'SKIPPED_EXPLICIT_PROPOSAL',
      reason: 'DIRECT_MEMORY_UPDATE',
      sourceMessageId: 'turn-1-msg',
    });

    // Durable marker exists so even a late enqueue or worker apply for turn-1 is skipped
    const marker = await prisma.aiCoachMemoryExtractionJob.findUnique({
      where: {
        sourceMessageId_policyVersion: {
          sourceMessageId: 'turn-1-msg',
          policyVersion: DIRECT_MEMORY_UPDATE_POLICY_VERSION,
        },
      },
    });
    expect(marker?.status).toBe('SUCCEEDED');
    await expect(
      hasExplicitMemoryProposalForSourceMessage(prisma, userId, 'turn-1-msg'),
    ).resolves.toBe(true);

    const enqueuer = new CoachMemoryExtractionEnqueuer(
      { isEnabled: async () => true } as never,
      { isGranted: async () => true } as never,
    );
    const lateEnqueue = await prisma.$transaction((tx) =>
      enqueuer.enqueueEligibleMessage({
        tx,
        userId,
        sessionId: 'session-direct',
        sourceMessageId: 'turn-1-msg',
        content: 'Remember I cannot train on Wednesdays',
        policyVersion: 'athlete-document-v1:late',
      }),
    );
    expect(lateEnqueue).toBeNull();

    // Idempotent repeat of same fact does NOT increment version
    const repeat = await service.applyDirectUpdate({
      userId,
      operation: 'UPDATE',
      summary: 'No Wednesday training',
      section: 'Preferences and regular constraints',
      addedLines: ['Cannot train on Wednesdays'],
      sourceMessageId: 'turn-1-msg',
    });
    expect(repeat).toMatchObject({
      applied: false,
      noOp: true,
      addedLines: [],
      removedLines: [],
    });
    expect(repeat.document.version).toBe(2);

    // Repeating no-op must preserve applied=true and reversibleSnapshot on the marker
    const markerAfterRepeat =
      await prisma.aiCoachMemoryExtractionJob.findUnique({
        where: {
          sourceMessageId_policyVersion: {
            sourceMessageId: 'turn-1-msg',
            policyVersion: DIRECT_MEMORY_UPDATE_POLICY_VERSION,
          },
        },
      });
    expect(markerAfterRepeat?.decisionJson).toMatchObject({
      operation: 'DIRECT_TOOL_UPDATE',
      applied: true,
      documentVersion: 2,
      reversibleSnapshot: expect.objectContaining({
        beforeVersion: 1,
        afterVersion: 2,
        beforeMarkdown: '',
        sourceMessageId: 'turn-1-msg',
      }),
    });

    // Turn 2 (different sourceMessageId): normal background enqueue & apply STILL works
    await prisma.aiCoachMessage.create({
      data: {
        id: 'turn-2-msg',
        userId,
        sessionId: 'session-direct',
        role: 'USER',
        content: 'I also prefer morning runs',
        sequence: 2,
      },
    });
    const turn2Enqueued = await prisma.$transaction((tx) =>
      enqueuer.enqueueEligibleMessage({
        tx,
        userId,
        sessionId: 'session-direct',
        sourceMessageId: 'turn-2-msg',
        content: 'I also prefer morning runs',
      }),
    );
    expect(turn2Enqueued?.id).toBeTruthy();
    await prisma.aiCoachMemoryExtractionJob.update({
      where: { id: turn2Enqueued!.id },
      data: {
        status: 'RUNNING',
        leaseOwner: 'worker-turn-2',
        leaseExpiresAt: new Date(Date.now() + 60_000),
      },
    });
    const turn2Applied = await apply({
      userId,
      jobId: turn2Enqueued!.id,
      sourceMessageId: 'turn-2-msg',
      leaseOwner: 'worker-turn-2',
      model: 'fixture',
      expectedVersion: 2,
      markdown: `${turn1.document.markdown}\n- Prefers morning runs`,
      timing: [],
    });
    expect(turn2Applied.applied).toBe(true);
    expect((await service.read(userId)).version).toBe(3);

    // Turn 3: subsequent direct update cleanly merges on top of version 3 without conflict
    const turn3 = await service.applyDirectUpdate({
      userId,
      operation: 'UPDATE',
      summary: 'Add sub-90 half marathon goal',
      section: 'Current goals',
      addedLines: ['Target sub-1:30 half marathon in spring'],
    });
    expect(turn3.applied).toBe(true);
    expect(turn3.document.version).toBe(4);
    expect(turn3.document.markdown).toContain('- Cannot train on Wednesdays');
    expect(turn3.document.markdown).toContain('- Prefers morning runs');
    expect(turn3.document.markdown).toContain(
      '- Target sub-1:30 half marathon in spring',
    );
  });

  it('retries applyDirectUpdate on concurrent version conflict and enforces disabled & pending account deletion guards', async () => {
    const userId = 'athlete';
    await service.save({
      userId,
      expectedVersion: 1,
      markdown:
        '# Athlete memory\n\n## Preferences and regular constraints\n- Existing line',
    });

    // Simulate one transient version conflict before succeeding on attempt 2
    const origTx = prisma.$transaction.bind(prisma);
    let injectedConflict = false;
    const txSpy = jest.spyOn(prisma, '$transaction').mockImplementation((async (
      fn: any,
      opts?: any,
    ) => {
      if (!injectedConflict) {
        injectedConflict = true;
        // Advance version concurrently to simulate background extraction racing
        await prisma.athleteMemoryDocument.update({
          where: { userId },
          data: {
            markdown:
              '# Athlete memory\n\n## Preferences and regular constraints\n- Existing line\n- Background fact',
            version: { increment: 1 },
          },
        });
        const err: any = new Error('Simulated serialization conflict');
        err.code = 'P2034';
        throw err;
      }
      return origTx(fn, opts);
    }) as never);

    try {
      const merged = await service.applyDirectUpdate({
        userId,
        operation: 'UPDATE',
        summary: 'Add hill allergy',
        section: 'Preferences and regular constraints',
        addedLines: ['Avoids steep downhill reps'],
      });
      expect(merged.applied).toBe(true);
      expect(merged.attempts).toBe(2);
      expect(merged.document.version).toBe(4);
      expect(merged.document.markdown).toContain('- Background fact');
      expect(merged.document.markdown).toContain(
        '- Avoids steep downhill reps',
      );
    } finally {
      txSpy.mockRestore();
    }

    // Memory disabled blocks direct write
    enabled = false;
    await expect(
      service.applyDirectUpdate({
        userId,
        operation: 'UPDATE',
        summary: 'Blocked while disabled',
        addedLines: ['Should not write'],
      }),
    ).rejects.toThrow(/disabled/i);
    enabled = true;

    // Pending account deletion blocks direct write
    await prisma.t_user.update({
      where: { id: userId },
      data: { accountDeletionRequestedAt: new Date() },
    });
    await expect(
      service.applyDirectUpdate({
        userId,
        operation: 'UPDATE',
        summary: 'Blocked during deletion',
        addedLines: ['Should not write'],
      }),
    ).rejects.toThrow(/deletion/i);
  });

  it('excludes legacy PROPOSED ENTITY_ATHLETE_MEMORY_UPDATE from listPending and retires it safely on mixed confirmProposals', async () => {
    const userId = 'athlete';
    const plan = await prisma.plan.create({
      data: {
        userId,
        title: 'Primary Plan',
        status: 'ACTIVE',
        startDate: new Date('2026-12-01T00:00:00.000Z'),
      },
    });
    const context = await prisma.coachContext.create({
      data: { userId, planId: plan.id, status: 'ACTIVE' },
    });
    const thread = await prisma.coachThread.create({
      data: { contextId: context.id, kind: 'MAIN', status: 'OPEN' },
    });
    const branch = await prisma.coachBranch.create({
      data: {
        threadId: thread.id,
        contextId: context.id,
        status: 'OPEN',
        baseEventSeq: 0,
        openedBy: userId,
        openReason: 'entity_proposals',
      },
    });

    const legacyMemory = await prisma.coachDecision.create({
      data: {
        branchId: branch.id,
        contextId: context.id,
        state: CoachDecisionState.PROPOSED,
        riskTier: 'HIGH',
        decisionType: 'ENTITY_ATHLETE_MEMORY_UPDATE',
        payload: {
          summary: 'Stale legacy memory proposal',
          payload: {
            kind: 'athlete_memory_update',
            operation: 'UPDATE',
            summary: 'Stale legacy memory proposal',
            expectedDocumentVersion: 1,
            beforeMarkdown: '',
            afterMarkdown: '- Stale fact',
            addedLines: ['- Stale fact'],
            removedLines: [],
          },
        },
        createdBy: userId,
      },
    });
    const validMarker = await prisma.coachDecision.create({
      data: {
        branchId: branch.id,
        contextId: context.id,
        state: CoachDecisionState.PROPOSED,
        riskTier: 'HIGH',
        decisionType: 'ENTITY_DAY_MARKER_UPDATE',
        payload: {
          summary: 'Mark Dec 28 as REST',
          payload: {
            kind: 'day_marker_update',
            dates: ['2026-12-28'],
            type: 'REST',
            note: 'Planned recovery',
          },
        },
        createdBy: userId,
      },
    });

    const pendingService = new CoachPendingProposalService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      service,
    );

    // Read-only listPending strictly excludes legacy memory proposal while keeping validMarker
    const pending = await pendingService.listPending(userId);
    expect(pending.map((item) => item.id)).toEqual([validMarker.id]);
    // Still untouched in DB (listPending has zero side effects)
    expect(
      (
        await prisma.coachDecision.findUnique({
          where: { id: legacyMemory.id },
        })
      )?.state,
    ).toBe(CoachDecisionState.PROPOSED);

    // Mixed batch confirm from an older client retires legacy memory without VERSION_CONFLICT
    // and applies the valid day marker proposal cleanly
    const confirmed = await pendingService.confirmProposals(userId, [
      legacyMemory.id,
      validMarker.id,
    ]);
    expect(confirmed.failed).toEqual([]);
    expect(confirmed.appliedIds).toEqual([legacyMemory.id, validMarker.id]);
    expect(
      (
        await prisma.coachDecision.findUnique({
          where: { id: legacyMemory.id },
        })
      )?.state,
    ).toBe(CoachDecisionState.SUPERSEDED);
    expect(
      (await prisma.coachDecision.findUnique({ where: { id: validMarker.id } }))
        ?.state,
    ).toBe(CoachDecisionState.APPLIED);
    const markerRow = await prisma.calendarDayMarker.findUnique({
      where: {
        userId_date: {
          userId,
          date: new Date('2026-12-28T00:00:00.000Z'),
        },
      },
    });
    expect(markerRow?.type).toBe('REST');
  });
});

import { fork, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { PrismaAthleteMemoryDocumentStore } from './prisma-athlete-memory-document.store';
import { AthleteMemoryDocumentService } from '../../application/athlete-memory-document.service';

// The shared helper runs the real complete Core migration chain on an isolated PostgreSQL engine.
describe('Current athlete.md persistence', () => {
  let database: ChildProcess;
  let prisma: PrismaClient;
  let store: PrismaAthleteMemoryDocumentStore;
  let service: AthleteMemoryDocumentService;
  let enabled = true;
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
      { isEnabled: async () => enabled } as never,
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
        sequence: id === 'source' ? 1 : 2,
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
});

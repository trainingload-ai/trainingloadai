import { AiCoachMemoryExtractionWorker } from './ai-coach-memory-extraction.worker';
import { MemoryValidationError } from '@/athlete-memory/domain/memory-time';

jest.mock('@/prisma/prisma.service', () => ({ PrismaService: class {} }));
jest.mock('@/api/user/user.service', () => ({ UserService: class {} }));
jest.mock('@/runtime-capabilities/runtime-capability.service', () => ({
  RuntimeCapabilityService: class {},
}));

function fixture() {
  const at = new Date('2026-12-09T00:00:00Z');
  const job = {
    id: 'job',
    userId: 'athlete',
    sessionId: 'session',
    sourceMessageId: 'source',
    attempts: 1,
  };
  const message = {
    id: 'source',
    role: 'USER',
    content: 'Please remember I prefer evenings.',
    message: null,
    sequence: 1,
    createdAt: at,
  };
  const updateMany = jest.fn(async () => ({ count: 1 }));
  const prisma = {
    aiCoachMessage: {
      findFirst: async () => message,
      findMany: async () => [message],
    },
    aiCoachMemoryExtractionJob: { updateMany },
  };
  const documents = {
    read: jest.fn(async () => ({
      markdown: '- Prefers mornings',
      timing: [],
      version: 2,
      userEditedAt: null as Date | null,
    })),
    apply: jest.fn(async () => ({ applied: true })),
  };
  const judge = {
    reviseDocument: jest.fn(async (_input: unknown) => ({
      decision: {
        operation: 'UPDATE',
        markdown: '- Prefers evenings',
        timing: [],
      },
      model: 'fixture-model',
    })),
  };
  const preferences = { get: jest.fn(async () => ({ enabled: true })) };
  const worker = new AiCoachMemoryExtractionWorker(
    prisma as never,
    { getPreferredTimezone: async () => 'Asia/Shanghai' } as never,
    documents as never,
    preferences as never,
    judge as never,
    { isGranted: async () => true } as never,
  );
  const run = () =>
    (worker as unknown as { process(job: unknown): Promise<void> }).process(
      job,
    );
  return { run, documents, judge, preferences, updateMany, at };
}

describe('Current memory document extraction', () => {
  it('merges new evidence into the current document with its optimistic version', async () => {
    const f = fixture();
    await f.run();
    expect(f.judge.reviseDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        document: { markdown: '- Prefers mornings', timing: [] },
      }),
    );
    expect(f.documents.apply).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedVersion: 2,
        markdown: '- Prefers evenings',
        sourceMessageId: 'source',
      }),
    );
  });
  it('re-reads and re-merges after a concurrent document edit', async () => {
    const f = fixture();
    f.documents.apply.mockRejectedValueOnce(
      new MemoryValidationError('Memory document version conflict'),
    );
    f.documents.read
      .mockResolvedValueOnce({
        markdown: '- Prefers mornings',
        timing: [],
        version: 2,
        userEditedAt: null,
      })
      .mockResolvedValueOnce({
        markdown: '- User added a constraint',
        timing: [],
        version: 3,
        userEditedAt: null,
      });
    await f.run();
    expect(f.judge.reviseDocument).toHaveBeenCalledTimes(2);
    expect(f.documents.apply).toHaveBeenLastCalledWith(
      expect.objectContaining({ expectedVersion: 3 }),
    );
  });
  it('does not recreate content from a message older than an explicit user save', async () => {
    const f = fixture();
    f.documents.read.mockResolvedValue({
      markdown: '',
      timing: [],
      version: 3,
      userEditedAt: new Date(f.at.getTime() + 1),
    });
    await f.run();
    expect(f.judge.reviseDocument).not.toHaveBeenCalled();
    expect(f.documents.apply).not.toHaveBeenCalled();
  });
  it('does not send disabled memory to the judge', async () => {
    const f = fixture();
    f.preferences.get.mockResolvedValue({ enabled: false });
    await f.run();
    expect(f.documents.read).not.toHaveBeenCalled();
    expect(f.judge.reviseDocument).not.toHaveBeenCalled();
  });
  it('renews the same owned lease after a slow model call before applying output', async () => {
    const f = fixture();
    const order: string[] = [];
    f.updateMany.mockImplementation(async (input: any) => {
      if (input.data.leaseExpiresAt) order.push('lease');
      return { count: 1 };
    });
    f.judge.reviseDocument.mockImplementation(async () => {
      order.push('judge');
      return {
        decision: {
          operation: 'UPDATE',
          markdown: '- Prefers evenings',
          timing: [],
        },
        model: 'fixture-model',
      };
    });
    f.documents.apply.mockImplementation(async () => {
      order.push('apply');
      return { applied: true };
    });
    await f.run();
    expect(order).toEqual(['lease', 'judge', 'lease', 'apply']);
  });

  it('S13: defers extraction while a coach run for the session is still active', async () => {
    const f = fixture();
    const updateMany = jest.fn(async () => ({ count: 1 }));
    const findFirstRun = jest.fn(async () => ({ id: 'run-active-1' }));
    const worker = new AiCoachMemoryExtractionWorker(
      {
        aiCoachMessage: {
          findFirst: async () => ({
            id: 'source',
            role: 'USER',
            content: 'Remember no Wednesday workouts',
            message: null,
            sequence: 1,
            createdAt: f.at,
          }),
          findMany: async () => [],
        },
        aiCoachMemoryExtractionJob: { updateMany },
        coachRun: {
          findFirst: findFirstRun,
        },
      } as never,
      { getPreferredTimezone: async () => 'Asia/Shanghai' } as never,
      f.documents as never,
      f.preferences as never,
      f.judge as never,
      { isGranted: async () => true } as never,
    );
    await (
      worker as unknown as { process(job: unknown): Promise<void> }
    ).process({
      id: 'job',
      userId: 'athlete',
      sessionId: 'session',
      sourceMessageId: 'source',
      attempts: 1,
    });
    expect(findFirstRun).toHaveBeenCalledTimes(1);
    const runQuery = (findFirstRun.mock.calls as unknown[][])[0]?.[0] as {
      where?: Record<string, unknown>;
      select?: Record<string, unknown>;
    };
    expect(runQuery).toEqual({
      where: {
        userId: 'athlete',
        sessionId: 'session',
        status: 'running',
        startedAt: { gte: new Date(f.at.getTime() - 60_000) },
      },
      select: { id: true },
    });
    expect(runQuery.where).not.toHaveProperty('createdAt');
    expect(f.judge.reviseDocument).not.toHaveBeenCalled();
    expect(f.documents.apply).not.toHaveBeenCalled();
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'PENDING' }),
      }),
    );
  });

  it('S13: skips judge and write when an explicit memory proposal exists for sourceMessageId in any state', async () => {
    for (const state of ['PROPOSED', 'APPLIED', 'REJECTED'] as const) {
      const f = fixture();
      const updateMany = jest.fn(async () => ({ count: 1 }));
      const worker = new AiCoachMemoryExtractionWorker(
        {
          aiCoachMessage: {
            findFirst: async () => ({
              id: 'source',
              role: 'USER',
              content: 'Remember no Wednesday workouts',
              message: null,
              sequence: 1,
              createdAt: f.at,
            }),
            findMany: async () => [],
          },
          aiCoachMemoryExtractionJob: { updateMany },
          coachDecision: {
            findMany: jest.fn(async () => [
              {
                state,
                payload: {
                  payload: {
                    kind: 'athlete_memory_update',
                    sourceMessageId: 'source',
                  },
                },
              },
            ]),
          },
        } as never,
        { getPreferredTimezone: async () => 'Asia/Shanghai' } as never,
        f.documents as never,
        f.preferences as never,
        f.judge as never,
        { isGranted: async () => true } as never,
      );
      await (
        worker as unknown as { process(job: unknown): Promise<void> }
      ).process({
        id: 'job',
        userId: 'athlete',
        sessionId: 'session',
        sourceMessageId: 'source',
        attempts: 1,
      });
      expect(f.judge.reviseDocument).not.toHaveBeenCalled();
      expect(f.documents.apply).not.toHaveBeenCalled();
      expect(updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'SUCCEEDED',
            decisionJson: expect.objectContaining({
              operation: 'SKIPPED_EXPLICIT_PROPOSAL',
              sourceMessageId: 'source',
            }),
          }),
        }),
      );
    }
  });
});

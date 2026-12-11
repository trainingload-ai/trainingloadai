import { AiCoachMessageRole } from '@prisma/client';
import { AiService } from '../ai.service';
import { CoachRunStore } from '../coach-run-store.service';
import {
  TodaySuggestionGuidanceLifecycle,
  TodaySuggestionGuidanceService,
} from '../today-suggestion/today-suggestion-guidance.service';
import { todayCoachingFactScopes } from '../today-suggestion/today-suggestion-fact-scopes';

type SessionRecord = {
  userId: string;
  id: string;
  lang: string | null;
  title: string | null;
  nextSequence: number;
};

type MessageRecord = {
  id: string;
  userId: string;
  sessionId: string;
  role: AiCoachMessageRole;
  content: string;
  message: unknown;
  sequence: number;
};

type RunRecord = {
  id: string;
  userId: string;
  sessionId: string;
  branchId: string | null;
  originMessageId: string;
  taskKind: string;
  triggerType: string | null;
  triggerRef: string | null;
  dedupeKey: string | null;
  inputHash: string | null;
  status: string;
  activeAttemptId: string | null;
  revision: number;
  factScope: unknown;
  startedAt: Date;
};

type AttemptRecord = {
  id: string;
  runId: string;
  userId: string;
  requestId: string;
  requestHash: string;
  messageId: string;
  inputMessageId: string;
  trigger: string;
  status: string;
  operationId: string;
  ownerId: string;
  cancelRequestedAt: Date | null;
  startedAt: Date;
};

function createInMemoryCoachDb() {
  const sessions = new Map<string, SessionRecord>();
  const messages = new Map<string, MessageRecord>();
  const runs = new Map<string, RunRecord>();
  const attempts = new Map<string, AttemptRecord>();

  const sessionKey = (userId: string, id: string) => `${userId}:${id}`;
  const storedSuggestion = {
    userId: 'user-1',
    generationToken: 'tok-today-1',
    locale: 'zh',
    date: '2026-12-11',
    summary: '今天计划里没有安排训练，明天也没有，',
    keyContext: { timezone: 'Asia/Shanghai' },
    signatureHash: 'fact-rev-1',
    constraintHash: 'constraint-1',
    validUntil: new Date(Date.now() + 60 * 60 * 1000),
    structuredResult: { headline: '今日恢复建议' },
  };

  const prisma: Record<string, unknown> = {
    $executeRaw: jest.fn(async () => 0),
    aiTodaySuggestion: {
      findUnique: jest.fn(
        async ({ where }: { where: { generationToken: string } }) =>
          where.generationToken === storedSuggestion.generationToken
            ? storedSuggestion
            : null,
      ),
    },
    todaySuggestionContextReference: {
      findFirst: jest.fn(async () => null),
    },
    todaySuggestionGeneration: {
      findFirst: jest.fn(async () => null),
    },
    aiCoachSession: {
      upsert: jest.fn(
        async ({
          where,
          create,
        }: {
          where: { userId_id: { userId: string; id: string } };
          create: {
            userId: string;
            id: string;
            lang?: string | null;
            title?: string | null;
          };
        }) => {
          const key = sessionKey(where.userId_id.userId, where.userId_id.id);
          const existing = sessions.get(key);
          if (existing) return existing;
          const record: SessionRecord = {
            userId: create.userId,
            id: create.id,
            lang: create.lang ?? null,
            title: create.title ?? null,
            nextSequence: 1,
          };
          sessions.set(key, record);
          return record;
        },
      ),
      update: jest.fn(
        async ({
          where,
          data,
        }: {
          where: { userId_id: { userId: string; id: string } };
          data: { nextSequence?: { increment: number }; title?: string | null };
        }) => {
          const key = sessionKey(where.userId_id.userId, where.userId_id.id);
          const record = sessions.get(key)!;
          if (data.nextSequence?.increment) {
            record.nextSequence += data.nextSequence.increment;
          }
          if (data.title !== undefined) {
            record.title = data.title;
          }
          return record;
        },
      ),
      deleteMany: jest.fn(
        async ({ where }: { where: { userId: string; id: string } }) => {
          const key = sessionKey(where.userId, where.id);
          if (!sessions.has(key)) return { count: 0 };
          sessions.delete(key);
          for (const [id, msg] of messages.entries()) {
            if (msg.userId === where.userId && msg.sessionId === where.id) {
              messages.delete(id);
            }
          }
          for (const [id, run] of runs.entries()) {
            if (run.userId === where.userId && run.sessionId === where.id) {
              runs.delete(id);
              for (const [attemptId, attempt] of attempts.entries()) {
                if (attempt.runId === id) attempts.delete(attemptId);
              }
            }
          }
          return { count: 1 };
        },
      ),
    },
    aiCoachMessage: {
      findMany: jest.fn(
        async ({
          where,
        }: {
          where: {
            userId: string;
            sessionId: string;
            role?: AiCoachMessageRole;
          };
        }) =>
          [...messages.values()].filter(
            (m) =>
              m.userId === where.userId &&
              m.sessionId === where.sessionId &&
              (!where.role || m.role === where.role),
          ),
      ),
      create: jest.fn(async ({ data }: { data: MessageRecord }) => {
        messages.set(data.id, data);
        return data;
      }),
    },
    coachRun: {
      findFirst: jest.fn(
        async ({
          where,
          include,
        }: {
          where: {
            id?: string;
            userId?: string;
            sessionId?: string;
            taskKind?: string;
            triggerType?: string;
            triggerRef?: string;
            inputHash?: string;
            status?: string | { not?: string };
          };
          include?: { attempts?: unknown };
        }) => {
          const match = [...runs.values()].find((run) => {
            if (where.id && run.id !== where.id) return false;
            if (where.userId && run.userId !== where.userId) return false;
            if (where.sessionId && run.sessionId !== where.sessionId)
              return false;
            if (where.taskKind && run.taskKind !== where.taskKind) return false;
            if (where.triggerType && run.triggerType !== where.triggerType)
              return false;
            if (where.triggerRef && run.triggerRef !== where.triggerRef)
              return false;
            if (where.inputHash && run.inputHash !== where.inputHash)
              return false;
            if (
              typeof where.status === 'string' &&
              run.status !== where.status
            ) {
              return false;
            }
            if (
              where.status &&
              typeof where.status === 'object' &&
              where.status.not &&
              run.status === where.status.not
            ) {
              return false;
            }
            return true;
          });
          if (!match) return null;
          if (include?.attempts) {
            const runAttempts = [...attempts.values()]
              .filter((attempt) => attempt.runId === match.id)
              .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
              .map((attempt) => ({
                ...attempt,
                message: messages.get(attempt.messageId),
              }));
            return { ...match, attempts: runAttempts };
          }
          return match;
        },
      ),
      findMany: jest.fn(async () => []),
      create: jest.fn(
        async ({
          data,
        }: {
          data: Partial<RunRecord> & {
            id: string;
            userId: string;
            sessionId: string;
            originMessageId: string;
          };
        }) => {
          const taskKind = data.taskKind ?? 'CONVERSATION';
          if (data.dedupeKey) {
            const duplicate = [...runs.values()].find(
              (run) =>
                run.userId === data.userId &&
                run.taskKind === taskKind &&
                run.dedupeKey === data.dedupeKey,
            );
            if (duplicate) {
              const err = new Error('Unique constraint failed') as Error & {
                code?: string;
              };
              err.code = 'P2002';
              throw err;
            }
          }
          const record: RunRecord = {
            id: data.id,
            userId: data.userId,
            sessionId: data.sessionId,
            branchId: data.branchId ?? null,
            originMessageId: data.originMessageId,
            taskKind,
            triggerType: data.triggerType ?? null,
            triggerRef: data.triggerRef ?? null,
            dedupeKey: data.dedupeKey ?? null,
            inputHash: data.inputHash ?? null,
            status: data.status ?? 'running',
            activeAttemptId: data.activeAttemptId ?? null,
            revision: data.revision ?? 0,
            factScope: data.factScope ?? null,
            startedAt: data.startedAt ?? new Date(),
          };
          runs.set(record.id, record);
          return record;
        },
      ),
      deleteMany: jest.fn(
        async ({ where }: { where: { userId: string; sessionId: string } }) => {
          let count = 0;
          for (const [id, run] of runs.entries()) {
            if (
              run.userId === where.userId &&
              run.sessionId === where.sessionId
            ) {
              runs.delete(id);
              count += 1;
              for (const [attemptId, attempt] of attempts.entries()) {
                if (attempt.runId === id) attempts.delete(attemptId);
              }
            }
          }
          return { count };
        },
      ),
    },
    coachRunAttempt: {
      findFirst: jest.fn(
        async ({
          where,
        }: {
          where: {
            userId?: string;
            OR?: Array<{ requestId?: string; submissionId?: string }>;
          };
        }) => {
          const requestIds = (where.OR ?? [])
            .map((entry) => entry.requestId)
            .filter((value): value is string => Boolean(value));
          const attempt = [...attempts.values()].find(
            (item) =>
              (!where.userId || item.userId === where.userId) &&
              requestIds.includes(item.requestId),
          );
          if (!attempt) return null;
          return {
            ...attempt,
            run: runs.get(attempt.runId)!,
            message: messages.get(attempt.messageId)!,
          };
        },
      ),
      create: jest.fn(
        async ({
          data,
        }: {
          data: Partial<AttemptRecord> & {
            id: string;
            runId: string;
            userId: string;
            requestId: string;
            requestHash: string;
            messageId: string;
            inputMessageId: string;
            trigger: string;
            operationId: string;
            ownerId: string;
          };
        }) => {
          const record: AttemptRecord = {
            id: data.id,
            runId: data.runId,
            userId: data.userId,
            requestId: data.requestId,
            requestHash: data.requestHash,
            messageId: data.messageId,
            inputMessageId: data.inputMessageId,
            trigger: data.trigger,
            status: data.status ?? 'running',
            operationId: data.operationId,
            ownerId: data.ownerId,
            cancelRequestedAt: data.cancelRequestedAt ?? null,
            startedAt: data.startedAt ?? new Date(),
          };
          attempts.set(record.id, record);
          return record;
        },
      ),
      updateMany: jest.fn(
        async ({
          where,
          data,
        }: {
          where: {
            userId?: string;
            status?: string;
            cancelRequestedAt?: null;
            run?: { sessionId?: string };
          };
          data: { cancelRequestedAt?: Date };
        }) => {
          let count = 0;
          for (const attempt of attempts.values()) {
            const run = runs.get(attempt.runId);
            if (where.userId && attempt.userId !== where.userId) continue;
            if (where.status && attempt.status !== where.status) continue;
            if (
              where.cancelRequestedAt === null &&
              attempt.cancelRequestedAt !== null
            ) {
              continue;
            }
            if (
              where.run?.sessionId &&
              run?.sessionId !== where.run.sessionId
            ) {
              continue;
            }
            if (data.cancelRequestedAt) {
              attempt.cancelRequestedAt = data.cancelRequestedAt;
            }
            count += 1;
          }
          return { count };
        },
      ),
    },
  };

  prisma.$transaction = jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
    fn(prisma),
  );

  return {
    prisma,
    sessions,
    messages,
    runs,
    attempts,
  };
}

function createGuidanceService(
  prisma: Record<string, unknown>,
  runs: CoachRunStore,
) {
  const projector = {
    project: jest.fn(async () => ({
      userId: 'user-1',
      locale: 'zh',
      date: '2026-12-11',
      timezone: 'Asia/Shanghai',
      factHash: 'fact-rev-1',
      constraintHash: 'constraint-1',
      allowAi: true,
      featureAllowed: true,
      latestActivityId: null,
      pendingInquiry: null,
      lightContext: {
        sharedFacts: { revision: 'fact-rev-1', status: 'AVAILABLE' },
      },
      todayWorkouts: [],
      tomorrowWorkouts: [],
    })),
  };
  const lifecycle = new TodaySuggestionGuidanceLifecycle(runs);
  jest.spyOn(lifecycle, 'reconcile').mockResolvedValue({
    topics: todayCoachingFactScopes({
      userId: 'user-1',
      date: '2026-12-11',
      timezone: 'Asia/Shanghai',
      factHash: 'fact-rev-1',
      lightContext: { sharedFacts: { revision: 'fact-rev-1' } },
      todayWorkouts: [],
      tomorrowWorkouts: [],
    } as never),
    changed: 0,
  });

  return new TodaySuggestionGuidanceService(
    prisma as never,
    projector as never,
    lifecycle,
  );
}

describe('Coach session deletion and FACT_GUIDANCE lifecycle', () => {
  it('cancels active runs, deletes FACT_GUIDANCE runs/messages, and resets resolveContext to resumeExisting: false', async () => {
    const db = createInMemoryCoachDb();
    const coachRuns = new CoachRunStore(db.prisma as never);
    const guidanceService = createGuidanceService(db.prisma, coachRuns);
    const retractSources = jest.fn(async () => undefined);
    const aiService = Object.assign(Object.create(AiService.prototype), {
      prisma: db.prisma,
      coachRuns,
      memoryCommands: { retractSources },
      i18n: { t: (key: string) => key },
    }) as AiService;

    // 1. Initial resolve creates the deterministic fact-guidance-* session with resumeExisting: false.
    const firstResolve = await guidanceService.resolve(
      'user-1',
      'tok-today-1',
      'zh',
    );
    expect(firstResolve.status).toBe('CURRENT');
    expect(firstResolve.sessionId).toMatch(/^fact-guidance-/);
    expect(firstResolve.resumeExisting).toBe(false);

    // 2. Starting the guidance run persists a FACT_GUIDANCE CoachRun, attempt, and messages.
    const firstRun = await coachRuns.begin({
      userId: 'user-1',
      sid: firstResolve.sessionId!,
      branchId: null,
      lang: 'zh',
      prompt: '围绕今天的建议聊聊',
      message: { content: [{ type: 'text', text: '围绕今天的建议聊聊' }] },
      operationId: 'op-guidance-1',
      command: { kind: 'start', requestId: 'req-guidance-1' },
      guidance: firstResolve.scope,
    });
    expect(firstRun.handle).toBeDefined();
    expect(firstRun.replay).toBeUndefined();
    expect(db.runs.size).toBe(1);
    expect(db.attempts.size).toBe(1);
    expect(db.messages.size).toBe(2);

    // Before deletion, resolving again reports resumeExisting: true.
    const whileActiveResolve = await guidanceService.resolve(
      'user-1',
      'tok-today-1',
      'zh',
    );
    expect(whileActiveResolve.resumeExisting).toBe(true);

    // 3. Delete the session while its run is still running.
    const cancelSpy = jest.spyOn(coachRuns, 'cancelSessionRuns');
    const deleteResult = await aiService.deleteCoachSession({
      session: { user: { id: 'user-1' } } as never,
      sid: firstResolve.sessionId!,
    });
    expect(deleteResult).toEqual({ ok: true });
    expect(cancelSpy).toHaveBeenCalledWith('user-1', firstResolve.sessionId);
    expect(await cancelSpy.mock.results[0].value).toBe(1);
    expect(retractSources).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        sourceMessageIds: expect.arrayContaining([expect.any(String)]),
      }),
      db.prisma,
    );
    expect(db.sessions.size).toBe(0);
    expect(db.runs.size).toBe(0);
    expect(db.attempts.size).toBe(0);
    expect(db.messages.size).toBe(0);

    // 4. Resolving again after deletion must NOT return resumeExisting: true.
    const afterDeleteResolve = await guidanceService.resolve(
      'user-1',
      'tok-today-1',
      'zh',
    );
    expect(afterDeleteResolve.sessionId).toBe(firstResolve.sessionId);
    expect(afterDeleteResolve.resumeExisting).toBe(false);

    // 5. Starting a new guidance turn on the recreated deterministic sid creates a
    //    fresh run instead of replaying the deleted session's old message.
    const secondRun = await coachRuns.begin({
      userId: 'user-1',
      sid: afterDeleteResolve.sessionId!,
      branchId: null,
      lang: 'zh',
      prompt: '围绕今天的建议聊聊',
      message: { content: [{ type: 'text', text: '围绕今天的建议聊聊' }] },
      operationId: 'op-guidance-2',
      command: { kind: 'start', requestId: 'req-guidance-2' },
      guidance: afterDeleteResolve.scope,
    });
    expect(secondRun.replay).toBeUndefined();
    expect(secondRun.handle).toBeDefined();
    expect(secondRun.handle!.projector.run.runId).not.toBe(
      firstRun.handle!.projector.run.runId,
    );
    expect(db.runs.size).toBe(1);
    expect(db.messages.size).toBe(2);
  });

  it('keeps the FACT_GUIDANCE sessionId stable across same-day revision changes instead of fragmenting sessions', async () => {
    const db = createInMemoryCoachDb();
    const coachRuns = new CoachRunStore(db.prisma as never);
    let currentRevision = 'fact-rev-morning';
    const projector = {
      project: jest.fn(async () => ({
        userId: 'user-1',
        date: '2026-12-11',
        timezone: 'Asia/Shanghai',
        factHash: currentRevision,
        constraintHash: 'constraint-1',
        latestActivityId: null,
        pendingInquiry: null,
        lightContext: {
          sharedFacts: { revision: currentRevision, status: 'AVAILABLE' },
        },
        todayWorkouts: [],
        tomorrowWorkouts: [],
      })),
    };
    const lifecycle = new TodaySuggestionGuidanceLifecycle(coachRuns);
    jest.spyOn(lifecycle, 'reconcile').mockImplementation(async (projection) => ({
      topics: todayCoachingFactScopes(projection as never),
      changed: 0,
    }));
    const guidanceService = new TodaySuggestionGuidanceService(
      db.prisma as never,
      projector as never,
      lifecycle,
    );

    const morning = await guidanceService.resolve('user-1', 'tok-today-1', 'zh');
    expect(morning.sessionId).toMatch(/^fact-guidance-/);
    expect(morning.resumeExisting).toBe(false);

    await coachRuns.begin({
      userId: 'user-1',
      sid: morning.sessionId!,
      branchId: null,
      lang: 'zh',
      prompt: '围绕今天的建议聊聊',
      message: { content: [{ type: 'text', text: '围绕今天的建议聊聊' }] },
      operationId: 'op-morning',
      command: { kind: 'start', requestId: 'req-morning' },
      guidance: morning.scope,
    });

    // Later the same day, underlying facts/revision change.
    currentRevision = 'fact-rev-afternoon';
    const afternoon = await guidanceService.resolve('user-1', 'tok-today-1', 'zh');
    expect(afternoon.sessionId).toBe(morning.sessionId);
    expect(afternoon.resumeExisting).toBe(true);
    expect(db.sessions.size).toBe(1);
  });
});

import { ConflictException } from '@nestjs/common';
import { CoachRunStore } from '../coach-run-store.service';
import type { CoachFactScopeValidator } from '../core/coach-fact-scope.port';

function createRetryAndReconcileHarness() {
  const runs = new Map<string, Record<string, any>>();
  const attempts = new Map<string, Record<string, any>>();
  const messages = new Map<string, Record<string, any>>();
  const sessions = new Map<string, Record<string, any>>();

  const tables = {
    $executeRaw: jest.fn(async () => 0),
    aiCoachSession: {
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const key = `${where.userId_id.userId}:${where.userId_id.id}`;
        const existing = sessions.get(key);
        const next = existing
          ? { ...existing, ...update }
          : { nextSequence: 0, ...create };
        sessions.set(key, next);
        return next;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const key = `${where.userId_id.userId}:${where.userId_id.id}`;
        const existing = sessions.get(key) ?? { nextSequence: 0 };
        const next = {
          ...existing,
          nextSequence:
            existing.nextSequence + (data.nextSequence?.increment ?? 0),
        };
        sessions.set(key, next);
        return next;
      }),
    },
    aiCoachMessage: {
      create: jest.fn(async ({ data }: any) => {
        messages.set(data.id, { ...data });
        return data;
      }),
      findFirst: jest.fn(async ({ where }: any) => {
        for (const row of messages.values()) {
          if (
            (!where.id || row.id === where.id) &&
            (!where.userId || row.userId === where.userId) &&
            (!where.sessionId || row.sessionId === where.sessionId)
          ) {
            return row;
          }
        }
        return null;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const row = messages.get(where.id)!;
        const next = { ...row, ...data };
        messages.set(where.id, next);
        return next;
      }),
    },
    coachRun: {
      findFirst: jest.fn(async ({ where }: any) => {
        for (const run of runs.values()) {
          if (
            (!where.id || run.id === where.id) &&
            (!where.userId || run.userId === where.userId) &&
            (!where.sessionId || run.sessionId === where.sessionId)
          ) {
            return run;
          }
        }
        return null;
      }),
      findMany: jest.fn(async ({ where }: any) => {
        return [...runs.values()].filter((run) => {
          if (where.userId && run.userId !== where.userId) return false;
          if (where.sessionId && run.sessionId !== where.sessionId) return false;
          if (where.status && run.status !== where.status) return false;
          return true;
        });
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const run of runs.values()) {
          if (where.id && run.id !== where.id) continue;
          if (where.userId && run.userId !== where.userId) continue;
          if (
            where.revision !== undefined &&
            run.revision !== where.revision
          )
            continue;
          if (where.status && run.status !== where.status) continue;
          if (
            where.activeAttemptId !== undefined &&
            run.activeAttemptId !== where.activeAttemptId
          )
            continue;
          Object.assign(run, {
            ...data,
            revision:
              typeof data.revision === 'object' && data.revision?.increment
                ? run.revision + data.revision.increment
                : (data.revision ?? run.revision),
          });
          count++;
        }
        return { count };
      }),
    },
    coachRunAttempt: {
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.operationId) {
          return (
            [...attempts.values()].find(
              (a) => a.operationId === where.operationId,
            ) ?? null
          );
        }
        return attempts.get(where.id) ?? null;
      }),
      findFirst: jest.fn(async ({ where }: any) => {
        const list = [...attempts.values()].filter((a) => {
          if (where.id !== undefined && a.id !== where.id) return false;
          if (where.runId !== undefined && a.runId !== where.runId) return false;
          if (where.userId !== undefined && a.userId !== where.userId)
            return false;
          if (where.requestId !== undefined && a.requestId !== where.requestId)
            return false;
          if (
            where.submissionId !== undefined &&
            a.submissionId !== where.submissionId
          )
            return false;
          if (Array.isArray(where.OR)) {
            const matchedOr = where.OR.some((clause: Record<string, unknown>) =>
              Object.entries(clause).every(([k, v]) => a[k] === v),
            );
            if (!matchedOr) return false;
          }
          return true;
        });
        const match = list.at(-1) ?? null;
        if (!match) return null;
        return {
          ...match,
          run: runs.get(match.runId) ?? null,
          message: messages.get(match.messageId) ?? null,
        };
      }),
      create: jest.fn(async ({ data }: any) => {
        const row = {
          startedAt: new Date(),
          unresolvedTools: [],
          mutationStarted: false,
          status: 'running',
          ...data,
        };
        attempts.set(row.id, row);
        return row;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const attempt of attempts.values()) {
          if (where.runId && attempt.runId !== where.runId) continue;
          if (where.messageId && attempt.messageId !== where.messageId)
            continue;
          if (where.userId && attempt.userId !== where.userId) continue;
          if (where.status && attempt.status !== where.status) continue;
          Object.assign(attempt, data);
          count++;
        }
        return { count };
      }),
    },
  };

  const prisma = {
    ...tables,
    $transaction: jest.fn(async (fn: (tx: typeof tables) => Promise<unknown>) => fn(tables)),
  };
  const factScopes: jest.Mocked<CoachFactScopeValidator> = {
    current: jest.fn(async (_userId: string, _timezone?: string, _excludeMemorySourceMessageId?: string) => []),
  };
  const store = new CoachRunStore(
    prisma as never,
    undefined,
    undefined,
    factScopes,
  );

  return { store, prisma, factScopes, runs, attempts, messages, sessions };
}

describe('P1-3 cancelled retry and P1-7 session-scoped fact reconciliation', () => {
  it('allows retrying a cancelled conversation run when retryBlocked is false and rejects when mutationStarted is true', async () => {
    const h = createRetryAndReconcileHarness();
    h.runs.set('run-1', {
      id: 'run-1',
      userId: 'user-1',
      sessionId: 'sid-1',
      branchId: null,
      status: 'cancelled',
      taskKind: 'CONVERSATION',
      revision: 2,
      activeAttemptId: null,
      executionMs: 500,
    });
    h.attempts.set('attempt-1', {
      id: 'attempt-1',
      runId: 'run-1',
      userId: 'user-1',
      status: 'cancelled',
      inputMessageId: 'user-msg-1',
      mutationStarted: false,
      unresolvedTools: [],
      startedAt: new Date('2026-12-11T10:00:00Z'),
    });

    const retried = await h.store.begin({
      userId: 'user-1',
      sid: 'sid-1',
      branchId: null,
      lang: 'zh',
      prompt: '重新生成',
      message: { content: [{ type: 'text', text: '重新生成' }] },
      operationId: 'op-retry-1',
      command: {
        kind: 'retry',
        requestId: 'req-retry-1',
        runId: 'run-1',
        attemptId: 'attempt-1',
      },
    });
    expect(retried.handle).toBeDefined();
    expect(h.runs.get('run-1')?.status).toBe('running');

    // A cancelled attempt that already started a mutation stays retryBlocked.
    h.runs.set('run-2', {
      id: 'run-2',
      userId: 'user-1',
      sessionId: 'sid-2',
      branchId: null,
      status: 'cancelled',
      taskKind: 'CONVERSATION',
      revision: 2,
      activeAttemptId: null,
      executionMs: 500,
    });
    h.attempts.set('attempt-2', {
      id: 'attempt-2',
      runId: 'run-2',
      userId: 'user-1',
      status: 'cancelled',
      inputMessageId: 'user-msg-2',
      mutationStarted: true,
      unresolvedTools: [],
      startedAt: new Date('2026-12-11T10:00:00Z'),
    });

    await expect(
      h.store.begin({
        userId: 'user-1',
        sid: 'sid-2',
        branchId: null,
        lang: 'zh',
        prompt: '重新生成',
        message: { content: [{ type: 'text', text: '重新生成' }] },
        operationId: 'op-retry-2',
        command: {
          kind: 'retry',
          requestId: 'req-retry-2',
          runId: 'run-2',
          attemptId: 'attempt-2',
        },
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('allows regenerating a completed conversation run without mutations and rejects completed runs with started mutations', async () => {
    const h = createRetryAndReconcileHarness();
    h.runs.set('run-completed-safe', {
      id: 'run-completed-safe',
      userId: 'user-1',
      sessionId: 'sid-c1',
      branchId: null,
      status: 'completed',
      taskKind: 'CONVERSATION',
      revision: 3,
      activeAttemptId: null,
      executionMs: 900,
    });
    h.attempts.set('attempt-c1', {
      id: 'attempt-c1',
      runId: 'run-completed-safe',
      userId: 'user-1',
      status: 'completed',
      inputMessageId: 'user-msg-c1',
      mutationStarted: false,
      unresolvedTools: [],
      startedAt: new Date('2026-12-11T10:00:00Z'),
    });

    const regenerated = await h.store.begin({
      userId: 'user-1',
      sid: 'sid-c1',
      branchId: null,
      lang: 'zh',
      prompt: '重新分析上周训练',
      message: { content: [{ type: 'text', text: '重新分析上周训练' }] },
      operationId: 'op-regen-1',
      command: {
        kind: 'retry',
        requestId: 'req-regen-1',
        runId: 'run-completed-safe',
        attemptId: 'attempt-c1',
      },
    });
    expect(regenerated.handle).toBeDefined();
    expect(h.runs.get('run-completed-safe')?.status).toBe('running');

    h.runs.set('run-completed-mutated', {
      id: 'run-completed-mutated',
      userId: 'user-1',
      sessionId: 'sid-c2',
      branchId: null,
      status: 'completed',
      taskKind: 'CONVERSATION',
      revision: 3,
      activeAttemptId: null,
      executionMs: 900,
    });
    h.attempts.set('attempt-c2', {
      id: 'attempt-c2',
      runId: 'run-completed-mutated',
      userId: 'user-1',
      status: 'completed',
      inputMessageId: 'user-msg-c2',
      mutationStarted: true,
      unresolvedTools: [],
      startedAt: new Date('2026-12-11T10:00:00Z'),
    });

    await expect(
      h.store.begin({
        userId: 'user-1',
        sid: 'sid-c2',
        branchId: null,
        lang: 'zh',
        prompt: '记录体重',
        message: { content: [{ type: 'text', text: '记录体重' }] },
        operationId: 'op-regen-2',
        command: {
          kind: 'retry',
          requestId: 'req-regen-2',
          runId: 'run-completed-mutated',
          attemptId: 'attempt-c2',
        },
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('skips fact projection completely for ordinary sessions and isolates hard-invalidation checks to the requested sessionId', async () => {
    const h = createRetryAndReconcileHarness();
    // Session A has an ordinary conversation awaiting_input run (not hard-invalidation).
    h.runs.set('run-ordinary', {
      id: 'run-ordinary',
      userId: 'user-1',
      sessionId: 'sid-ordinary',
      status: 'awaiting_input',
      taskKind: 'CONVERSATION',
      triggerType: 'USER',
      revision: 1,
      factScope: {
        topic: 'coach-context:2026-12-11',
        revision: 'old-rev',
        timezone: 'Asia/Shanghai',
      },
      pendingInteraction: {
        interactionId: 'int-ordinary',
        runId: 'run-ordinary',
        questionMessageId: 'msg-ordinary',
        questionToolCallId: 'tool-ordinary',
        status: 'pending',
        revision: 1,
      },
    });
    // Session B has a workout-match hard-invalidation awaiting_input run.
    h.runs.set('run-match-b', {
      id: 'run-match-b',
      userId: 'user-1',
      sessionId: 'sid-match-b',
      status: 'awaiting_input',
      taskKind: 'CONVERSATION',
      triggerType: 'FACT_GUIDANCE',
      revision: 1,
      factScope: {
        topic: 'workout-match:act-1',
        revision: 'old-match-rev',
        timezone: 'Asia/Shanghai',
      },
      pendingInteraction: {
        interactionId: 'int-match-b',
        runId: 'run-match-b',
        questionMessageId: 'msg-match-b',
        questionToolCallId: 'tool-match-b',
        status: 'pending',
        revision: 1,
      },
    });
    // Session C also has a workout-match awaiting_input run in another tab.
    h.runs.set('run-match-c', {
      id: 'run-match-c',
      userId: 'user-1',
      sessionId: 'sid-match-c',
      status: 'awaiting_input',
      taskKind: 'CONVERSATION',
      triggerType: 'FACT_GUIDANCE',
      revision: 1,
      factScope: {
        topic: 'workout-match:act-2',
        revision: 'old-match-rev-2',
        timezone: 'Asia/Shanghai',
      },
      pendingInteraction: {
        interactionId: 'int-match-c',
        runId: 'run-match-c',
        questionMessageId: 'msg-match-c',
        questionToolCallId: 'tool-match-c',
        status: 'pending',
        revision: 1,
      },
    });
    h.messages.set('msg-match-b', {
      id: 'msg-match-b',
      userId: 'user-1',
      sessionId: 'sid-match-b',
      message: {
        parts: [
          {
            type: 'data-coach-run',
            data: { runId: 'run-match-b', status: 'awaiting_input', retryBlocked: false },
          },
          {
            type: 'data-coach-interaction',
            data: { interactionId: 'int-match-b', status: 'pending', revision: 1 },
          },
        ],
      },
    });

    // 1. Reading the ordinary session incurs ZERO factScopes.current() calls and leaves other tabs untouched.
    const ordinaryChanged = await h.store.reconcileSessionFacts(
      'user-1',
      'sid-ordinary',
    );
    expect(ordinaryChanged).toBe(0);
    expect(h.factScopes.current).not.toHaveBeenCalled();
    expect(h.runs.get('run-match-b')?.status).toBe('awaiting_input');
    expect(h.runs.get('run-match-c')?.status).toBe('awaiting_input');

    // 2. Reading session B checks only session B and NEVER cancels session C.
    h.factScopes.current.mockResolvedValueOnce([
      {
        topic: 'workout-match:act-1',
        revision: 'new-match-rev',
        timezone: 'Asia/Shanghai',
      },
      {
        topic: 'workout-match:act-2',
        revision: 'new-match-rev-2',
        timezone: 'Asia/Shanghai',
      },
    ]);
    const matchBChanged = await h.store.reconcileSessionFacts(
      'user-1',
      'sid-match-b',
    );
    expect(matchBChanged).toBe(1);
    expect(h.factScopes.current).toHaveBeenCalledTimes(1);
    expect(h.runs.get('run-match-b')?.status).toBe('cancelled');
    expect(h.runs.get('run-match-c')?.status).toBe('awaiting_input');
    const updatedRunPart = (
      h.messages.get('msg-match-b')!.message.parts as Array<{
        type: string;
        data: Record<string, unknown>;
      }>
    ).find((p) => p.type === 'data-coach-run');
    expect(updatedRunPart?.data).toMatchObject({
      status: 'cancelled',
      cancelReason: 'facts_changed',
      retryBlocked: false,
    });
  });
});

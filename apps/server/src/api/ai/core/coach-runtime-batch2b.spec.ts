import { CoachActionRiskTier, CoachActionType } from '@prisma/client';
import {
  CoachActionService,
  CoachActionUndoError,
} from './coach-action.service';
import { activityDescriptionMutationBundle } from './tools/mutationActivityDescription.tool';
import { activitySessionRpeMutationBundle } from './tools/mutationActivitySessionRpe.tool';
import {
  buildHistoryMessages,
  mutationAppliedActionIds,
  projectMutationAppliedUndoStates,
  selectEffectiveHistoryRowsForProvider,
  type StoredCoachMessageRow,
} from './coach-history-messages';
import {
  readCoachMutationReceipt,
  toCoachMutationReceipt,
} from './coach-mutation-receipt';

function buildEnvelopeRow(args: {
  id: string;
  role: 'USER' | 'ASSISTANT';
  text: string;
  runId?: string;
  attemptId?: string;
  status?: 'running' | 'completed' | 'failed' | 'cancelled' | 'awaiting_input';
  providerReplay?: boolean;
  askQuestion?: boolean;
}): StoredCoachMessageRow {
  const parts: Record<string, unknown>[] = [];
  if (args.runId && args.attemptId && args.status) {
    parts.push({
      type: 'data-coach-run',
      id: `${args.runId}:${args.attemptId}`,
      data: {
        runId: args.runId,
        attemptId: args.attemptId,
        messageId: args.id,
        revision: 2,
        status: args.status,
        startedAt: '2026-12-13T00:00:00.000Z',
        previousExecutionMs: 0,
        executionMs: 500,
      },
    });
  }
  if (args.askQuestion) {
    parts.push({
      type: 'data-coach-tool',
      id: 'q-1',
      data: {
        name: 'AskUserQuestion',
        toolCallId: 'q-1',
        input: { questions: [] },
      },
    });
  }
  parts.push({ type: 'text', text: args.text });
  return {
    role: args.role,
    content: args.text,
    message: {
      kind: 'ui_message',
      version: 2,
      id: args.id,
      role: args.role === 'USER' ? 'user' : 'assistant',
      ...(args.runId && args.attemptId
        ? { metadata: { runId: args.runId, attemptId: args.attemptId } }
        : {}),
      ...(args.providerReplay !== undefined
        ? { providerReplay: args.providerReplay }
        : {}),
      parts,
      legacyMessage: {
        role: args.role === 'USER' ? 'user' : 'assistant',
        content: [{ type: 'text', text: args.text }],
      },
    },
  };
}

describe('Coach runtime batch 2B (CR03, CR07, CR08)', () => {
  describe('CR03: activity description & RPE undo CAS version guard', () => {
    function createInMemoryHarness(initial: {
      description: string | null;
      sessionRpe: number | null;
    }) {
      let tick = 1000;
      const activity = {
        id: 42,
        hashId: 'act-hash-42',
        userId: 'user-1',
        activityName: 'Morning Run',
        startTime: new Date('2026-12-12T06:00:00.000Z'),
        description: initial.description,
        sessionRpe: initial.sessionRpe,
        processingStatus: 'READY',
        processingUpdatedAt: new Date(tick),
        readyAt: new Date(tick) as Date | null,
        updatedAt: new Date(tick),
      };
      const actions = new Map<string, any>();
      const replayJobs: any[] = [];
      let actionSeq = 1;

      const makeTx = () => {
        const snapshotActivity = { ...activity };
        const snapshotActions = new Map(
          [...actions.entries()].map(([k, v]) => [k, { ...v }]),
        );
        const snapshotJobsLen = replayJobs.length;
        const tx: any = {
          activity: {
            findFirst: async ({ where }: any) => {
              if (where.id !== undefined && where.id !== activity.id) return null;
              if (where.hashId !== undefined && where.hashId !== activity.hashId) return null;
              if (where.userId !== undefined && where.userId !== activity.userId) return null;
              return { ...activity };
            },
            update: async ({ where, data }: any) => {
              if (where.id !== activity.id) throw new Error('Not found');
              tick += 1000;
              Object.assign(activity, data, { updatedAt: new Date(tick) });
              return { ...activity };
            },
            updateMany: async ({ where, data }: any) => {
              if (where.id !== activity.id || where.userId !== activity.userId) {
                return { count: 0 };
              }
              if (
                'description' in where &&
                where.description !== activity.description
              ) {
                return { count: 0 };
              }
              if (
                'sessionRpe' in where &&
                where.sessionRpe !== activity.sessionRpe
              ) {
                return { count: 0 };
              }
              if (
                where.updatedAt instanceof Date &&
                where.updatedAt.getTime() !== activity.updatedAt.getTime()
              ) {
                return { count: 0 };
              }
              tick += 1000;
              Object.assign(activity, data, { updatedAt: new Date(tick) });
              return { count: 1 };
            },
          },
          coachAction: {
            create: async ({ data }: any) => {
              const id = `action-${actionSeq++}`;
              const row = {
                id,
                ...data,
                createdAt: new Date(),
                undoneAt: null,
              };
              actions.set(id, row);
              return { ...row };
            },
            findUnique: async ({ where }: any) => {
              const row = actions.get(where.id);
              return row ? { ...row } : null;
            },
            updateMany: async ({ where, data }: any) => {
              const row = actions.get(where.id);
              if (
                !row ||
                row.userId !== where.userId ||
                row.undoneAt !== null ||
                !row.undoUntil ||
                row.undoUntil <= where.undoUntil.gt
              ) {
                return { count: 0 };
              }
              Object.assign(row, data);
              return { count: 1 };
            },
          },
          activityRecomputeJob: {
            create: async ({ data }: any) => {
              replayJobs.push(data);
              return { id: `job-${replayJobs.length}`, ...data };
            },
          },
        };
        return {
          tx,
          rollback: () => {
            Object.assign(activity, snapshotActivity);
            actions.clear();
            for (const [k, v] of snapshotActions) actions.set(k, v);
            replayJobs.length = snapshotJobsLen;
          },
        };
      };

      const prisma: any = {
        $transaction: async (fn: (tx: any) => Promise<any>) => {
          const { tx, rollback } = makeTx();
          try {
            return await fn(tx);
          } catch (error) {
            rollback();
            throw error;
          }
        },
      };

      const service = new CoachActionService(prisma, {} as any);
      service.registerUndoHandler(
        activityDescriptionMutationBundle.type,
        activityDescriptionMutationBundle.undoHandler,
      );
      service.registerUndoHandler(
        activitySessionRpeMutationBundle.type,
        activitySessionRpeMutationBundle.undoHandler,
      );

      const ctx: any = {
        session: { user: { id: 'user-1' } },
        i18n: { t: () => '' },
        coachActions: service,
        sid: 'sid-1',
      };

      return { activity, actions, replayJobs, service, ctx };
    }

    it('rejects stale description undo (A -> B -> undo A) and rolls back action claim', async () => {
      const h = createInMemoryHarness({ description: 'Original', sessionRpe: 5 });
      const resA = await activityDescriptionMutationBundle.tool.execute(h.ctx, {
        hashId: 'act-hash-42',
        description: 'Note A',
      });
      expect(resA.undoUntil).not.toBeNull();
      expect(h.activity.description).toBe('Note A');

      await activityDescriptionMutationBundle.tool.execute(h.ctx, {
        hashId: 'act-hash-42',
        description: 'Note B',
      });
      expect(h.activity.description).toBe('Note B');

      await expect(
        h.service.undo({ userId: 'user-1', id: resA.actionId }),
      ).rejects.toMatchObject({
        name: 'CoachActionUndoError',
        code: 'CONFLICT',
      });
      expect(h.activity.description).toBe('Note B');
      expect(h.actions.get(resA.actionId)?.undoneAt).toBeNull();
    });

    it('allows clean description undo (A -> undo A) and rejects second undo', async () => {
      const h = createInMemoryHarness({ description: 'Original', sessionRpe: 5 });
      const resA = await activityDescriptionMutationBundle.tool.execute(h.ctx, {
        hashId: 'act-hash-42',
        description: 'Note A',
      });
      await h.service.undo({ userId: 'user-1', id: resA.actionId });
      expect(h.activity.description).toBe('Original');
      await expect(
        h.service.undo({ userId: 'user-1', id: resA.actionId }),
      ).rejects.toMatchObject({ code: 'ALREADY_UNDONE' });
    });

    it('does not open undo window when session RPE is unchanged (5 -> 5 -> 7)', async () => {
      const h = createInMemoryHarness({ description: null, sessionRpe: 5 });
      const resUnchanged = await activitySessionRpeMutationBundle.tool.execute(
        h.ctx,
        { hashId: 'act-hash-42', sessionRpe: 5 },
      );
      expect(resUnchanged.undoUntil).toBeNull();
      expect(h.replayJobs).toHaveLength(0);

      await activitySessionRpeMutationBundle.tool.execute(h.ctx, {
        hashId: 'act-hash-42',
        sessionRpe: 7,
      });
      expect(h.activity.sessionRpe).toBe(7);
      expect(h.replayJobs).toHaveLength(1);

      await expect(
        h.service.undo({ userId: 'user-1', id: resUnchanged.actionId }),
      ).rejects.toBeInstanceOf(CoachActionUndoError);
      expect(h.activity.sessionRpe).toBe(7);
      expect(h.replayJobs).toHaveLength(1);
    });

    it('rejects stale session RPE undo on later edit without enqueueing recompute job', async () => {
      const h = createInMemoryHarness({ description: null, sessionRpe: 5 });
      const res6 = await activitySessionRpeMutationBundle.tool.execute(h.ctx, {
        hashId: 'act-hash-42',
        sessionRpe: 6,
      });
      await activitySessionRpeMutationBundle.tool.execute(h.ctx, {
        hashId: 'act-hash-42',
        sessionRpe: 8,
      });
      const jobsBeforeUndo = h.replayJobs.length;

      await expect(
        h.service.undo({ userId: 'user-1', id: res6.actionId }),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
      expect(h.activity.sessionRpe).toBe(8);
      expect(h.replayJobs).toHaveLength(jobsBeforeUndo);
      expect(h.actions.get(res6.actionId)?.undoneAt).toBeNull();
    });

    it('localizes session RPE and activity notes summaries using ctx.lang and returns structured payload fields', async () => {
      const h = createInMemoryHarness({ description: null, sessionRpe: null });
      h.activity.activityName = 'Evening Run';
      (h.activity as any).sportType = 'RUN';
      h.ctx.lang = 'zh';
      h.ctx.i18n = {
        t: jest.fn(
          (
            key: string,
            options?: { lang?: string; args?: Record<string, unknown> },
          ) => {
            if (key === 'common.aiCoach.mutation.activitySessionRpe.saved') {
              return `已为「${options?.args?.title}」记录主观疲劳 RPE ${options?.args?.rpe}。`;
            }
            if (key === 'common.aiCoach.mutation.activitySessionRpe.cleared') {
              return `已清除「${options?.args?.title}」的主观疲劳记录。`;
            }
            if (key === 'common.aiCoach.mutation.activityDescription.updated') {
              return `已更新「${options?.args?.title}」的活动备注。`;
            }
            return key;
          },
        ),
      };

      const rpeSaved = await activitySessionRpeMutationBundle.tool.execute(
        h.ctx,
        { hashId: 'act-hash-42', sessionRpe: 1 },
      );
      expect(rpeSaved.summary).toBe('已为「Evening Run」记录主观疲劳 RPE 1。');
      expect(rpeSaved.summary).not.toContain('Saved session RPE');
      expect(rpeSaved.payload).toMatchObject({
        hashId: 'act-hash-42',
        sessionRpe: 1,
        activityName: 'Evening Run',
        sportType: 'RUN',
        unchanged: false,
      });

      const rpeCleared = await activitySessionRpeMutationBundle.tool.execute(
        h.ctx,
        { hashId: 'act-hash-42', sessionRpe: null },
      );
      expect(rpeCleared.summary).toBe('已清除「Evening Run」的主观疲劳记录。');
      expect(rpeCleared.payload).toMatchObject({
        sessionRpe: null,
        activityName: 'Evening Run',
        unchanged: false,
      });

      const notesUpdated = await activityDescriptionMutationBundle.tool.execute(
        h.ctx,
        { hashId: 'act-hash-42', description: '腿部轻松' },
      );
      expect(notesUpdated.summary).toBe('已更新「Evening Run」的活动备注。');
      expect(notesUpdated.summary).not.toContain('Updated notes');
      expect(notesUpdated.payload).toMatchObject({
        hashId: 'act-hash-42',
        description: '腿部轻松',
        activityName: 'Evening Run',
        sportType: 'RUN',
        unchanged: false,
      });
    });
  });

  describe('CR07: consistent effective attempt selection in provider history', () => {
    it('replays only the latest completed delivery attempt per runId while preserving Q&A rows', () => {
      const rows: StoredCoachMessageRow[] = [
        buildEnvelopeRow({ id: 'u1', role: 'USER', text: 'What should I do tomorrow?' }),
        buildEnvelopeRow({
          id: 'a-q',
          role: 'ASSISTANT',
          text: 'Do you have pool access?',
          runId: 'run-1',
          attemptId: 'att-q',
          status: 'awaiting_input',
          providerReplay: true,
          askQuestion: true,
        }),
        buildEnvelopeRow({ id: 'u-q', role: 'USER', text: 'Yes' }),
        buildEnvelopeRow({
          id: 'a1',
          role: 'ASSISTANT',
          text: 'Swim 2000m easy',
          runId: 'run-1',
          attemptId: 'att-1',
          status: 'completed',
          providerReplay: true,
        }),
        buildEnvelopeRow({
          id: 'a2',
          role: 'ASSISTANT',
          text: 'Bike 60m endurance',
          runId: 'run-1',
          attemptId: 'att-2',
          status: 'completed',
          providerReplay: true,
        }),
      ];

      const effective = selectEffectiveHistoryRowsForProvider(rows);
      expect(effective.map((r) => r.content)).toEqual([
        'What should I do tomorrow?',
        'Do you have pool access?',
        'Yes',
        'Bike 60m endurance',
      ]);

      const history = buildHistoryMessages({
        provider: 'openai',
        rows,
        currentUserMessage: {
          role: 'user',
          content: [{ type: 'text', text: 'Sounds good, how hard?' }],
        },
        thinking: false,
      });
      const assistantTexts = history
        .filter((m) => m.role === 'assistant')
        .map((m) => m.content);
      expect(assistantTexts).not.toContain('Swim 2000m easy');
      expect(assistantTexts).toContain('Bike 60m endurance');
    });

    it('keeps previous completed attempt in provider history when regeneration failed', () => {
      const rows: StoredCoachMessageRow[] = [
        buildEnvelopeRow({ id: 'u1', role: 'USER', text: 'Plan tomorrow' }),
        buildEnvelopeRow({
          id: 'a1',
          role: 'ASSISTANT',
          text: 'Swim 2000m easy',
          runId: 'run-2',
          attemptId: 'att-1',
          status: 'completed',
          providerReplay: true,
        }),
        buildEnvelopeRow({
          id: 'a2',
          role: 'ASSISTANT',
          text: '',
          runId: 'run-2',
          attemptId: 'att-2',
          status: 'failed',
          providerReplay: false,
        }),
      ];
      const history = buildHistoryMessages({
        provider: 'openai',
        rows,
        currentUserMessage: {
          role: 'user',
          content: [{ type: 'text', text: 'Next question' }],
        },
        thinking: false,
      });
      const assistantTexts = history
        .filter((m) => m.role === 'assistant')
        .map((m) => m.content);
      expect(assistantTexts).toEqual(['Swim 2000m easy']);
    });
  });

  describe('CR08: hydrate persisted undoneAt onto MutationApplied history cards', () => {
    it('extracts actionIds and projects undoneAt after undo window expires', () => {
      const message = {
        kind: 'ui_message',
        version: 2,
        id: 'a-mut-1',
        role: 'assistant',
        parts: [
          {
            type: 'data-coach-tool',
            id: 'tool-1',
            data: {
              name: 'MutationApplied',
              toolCallId: 'tool-1',
              input: {
                kind: 'mutation_applied',
                ok: true,
                actionId: 'act-99',
                type: CoachActionType.ACTIVITY_META_UPDATE,
                riskTier: CoachActionRiskTier.LOW,
                summary: 'Updated notes',
                undoUntil: '2026-12-13T00:00:30.000Z',
                payload: { hashId: 'h1' },
              },
            },
          },
        ],
      };

      expect(mutationAppliedActionIds(message)).toEqual(['act-99']);
      const projected = projectMutationAppliedUndoStates(
        message,
        new Map([['act-99', '2026-12-13T00:00:15.000Z']]),
      ) as any;
      expect(projected.parts[0].data.input.undoneAt).toBe(
        '2026-12-13T00:00:15.000Z',
      );
      expect(projected.parts[0].data.input.undoUntil).toBeNull();
    });

    it('preserves undoneAt when reconstructing receipt from CoachAction row', () => {
      const undoneAt = new Date('2026-12-13T00:00:20.000Z');
      const result = readCoachMutationReceipt({
        id: 'act-100',
        type: CoachActionType.ACTIVITY_META_UPDATE,
        riskTier: CoachActionRiskTier.LOW,
        summary: 'Updated notes',
        undoUntil: new Date('2026-12-13T00:00:30.000Z'),
        undoneAt,
        createdAt: new Date('2026-12-13T00:00:00.000Z'),
        invocationPayload: { value: { hashId: 'h1' } },
      } as any);
      const receipt = toCoachMutationReceipt(result);
      expect(receipt.undoneAt).toBe(undoneAt.toISOString());
      expect(receipt.undoUntil).toBeNull();
    });
  });
});

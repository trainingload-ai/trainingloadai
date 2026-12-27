import { describe, expect, it, jest } from '@jest/globals';
import { CoachDecisionState } from '@prisma/client';
import { memoryProposeUpdateTool } from '../tools/memoryProposeUpdate.tool';
import {
  currentCourseChangesPrompt,
  readCurrentCourseChanges,
} from '../coach-course-change-context';
import { CoachPendingProposalService } from '../../coach-pending-proposal.service';
import { MemoryDocumentConflictError } from '@/athlete-memory/domain/memory-document';

describe('M01/M03/S13 Memory privacy, direct auto-maintenance, and legacy proposal compatibility', () => {
  it('M01: blocks memory.propose_update admission, permissions, and execution when memory is disabled or account deletion is pending', async () => {
    const applyDirectUpdate = jest.fn();
    const read = jest.fn(async () => ({
      markdown: '- Secret A',
      version: 2,
      timing: [],
    }));
    const disabledCtx = {
      session: { user: { id: 'u-1' } },
      athleteMemoryPreferences: {
        isEnabled: jest.fn(async () => false),
      },
      athleteMemoryDocuments: {
        read,
        applyDirectUpdate,
        isEnabled: jest.fn(async () => false),
      },
    } as never;

    await expect(memoryProposeUpdateTool.isEnabled!(disabledCtx)).resolves.toBe(
      false,
    );
    await expect(
      memoryProposeUpdateTool.checkPermissions!(disabledCtx, {
        operation: 'UPDATE',
        summary: 'Add B',
        addLines: ['- Secret B'],
      }),
    ).resolves.toMatchObject({ ok: false, code: 'MEMORY_DISABLED' });
    await expect(
      memoryProposeUpdateTool.execute(disabledCtx, {
        operation: 'UPDATE',
        summary: 'Add B',
        addLines: ['- Secret B'],
      }),
    ).rejects.toThrow('disabled');
    expect(read).not.toHaveBeenCalled();
    expect(applyDirectUpdate).not.toHaveBeenCalled();

    const deletingCtx = {
      session: { user: { id: 'u-del' } },
      users: {
        users: () => ({
          findUnique: jest.fn(async () => ({
            accountDeletionRequestedAt: new Date('2026-12-20T00:00:00.000Z'),
          })),
        }),
      },
      athleteMemoryPreferences: {
        isEnabled: jest.fn(async () => true),
      },
      athleteMemoryDocuments: {
        read,
        applyDirectUpdate,
        isEnabled: jest.fn(async () => true),
      },
    } as never;

    await expect(memoryProposeUpdateTool.isEnabled!(deletingCtx)).resolves.toBe(
      false,
    );
    await expect(
      memoryProposeUpdateTool.checkPermissions!(deletingCtx, {
        operation: 'UPDATE',
        summary: 'Add B',
        addLines: ['- Secret B'],
      }),
    ).resolves.toMatchObject({ ok: false, code: 'ACCOUNT_DELETION_PENDING' });
    await expect(
      memoryProposeUpdateTool.execute(deletingCtx, {
        operation: 'UPDATE',
        summary: 'Add B',
        addLines: ['- Secret B'],
      }),
    ).rejects.toThrow('Account deletion is pending');
    expect(applyDirectUpdate).not.toHaveBeenCalled();
  });

  it('M01: always excludes legacy memory proposals from currentCourseChanges regardless of preference state', async () => {
    const memoryProposal = {
      id: 'prop-mem-1',
      category: 'memory' as const,
      decisionType: 'ENTITY_ATHLETE_MEMORY_UPDATE',
      state: 'PROPOSED' as const,
      summary: 'Add Sunday long run',
      payload: {
        kind: 'athlete_memory_update' as const,
        operation: 'UPDATE' as const,
        summary: 'Add Sunday long run',
        section: 'Preferences and regular constraints',
        expectedDocumentVersion: 2,
        beforeMarkdown: '# Athlete memory\n- CONFIDENTIAL_BEFORE_A',
        afterMarkdown:
          '# Athlete memory\n- CONFIDENTIAL_BEFORE_A\n- Sunday long run',
        addedLines: ['- Sunday long run'],
        removedLines: [],
      },
      createdAt: '2026-12-13T00:00:00.000Z',
    };
    const markerProposal = {
      id: 'prop-dm-1',
      category: 'dayMarkers' as const,
      decisionType: 'ENTITY_DAY_MARKER_UPDATE',
      state: 'PROPOSED' as const,
      summary: 'Mark Dec 14 REST',
      payload: {
        kind: 'day_marker_update' as const,
        dates: ['2026-12-14'],
        type: 'REST' as const,
        note: null,
      },
      createdAt: '2026-12-13T00:00:00.000Z',
    };

    const baseCtx = {
      session: { user: { id: 'u-1' } },
      planService: { getPrimaryPlanId: jest.fn(async () => 'plan-1') },
      calendarDrafts: { current: jest.fn(async () => null) },
      pendingProposals: {
        listPending: jest.fn(async () => [memoryProposal, markerProposal]),
      },
    };

    for (const memoryEnabled of [false, true]) {
      const snapshot = await readCurrentCourseChanges({
        ...baseCtx,
        athleteMemoryPreferences: {
          isEnabled: jest.fn(async () => memoryEnabled),
        },
      } as never);
      const prompt = currentCourseChangesPrompt(snapshot);
      expect(snapshot?.pendingEntityProposals).toHaveLength(1);
      expect(snapshot?.pendingEntityProposals[0]?.id).toBe('prop-dm-1');
      expect(prompt).not.toContain('CONFIDENTIAL_BEFORE_A');
      expect(prompt).not.toContain('Sunday long run');
    }
  });

  it('retires legacy PROPOSED memory proposals gracefully on confirmProposals without touching athlete.md or throwing VERSION_CONFLICT', async () => {
    const stored = [
      {
        id: 'prop-mem-1',
        branchId: 'b-1',
        contextId: 'c-1',
        state: CoachDecisionState.PROPOSED,
        riskTier: 'HIGH',
        decisionType: 'ENTITY_ATHLETE_MEMORY_UPDATE',
        payload: {
          summary: 'Add Sunday long run',
          payload: {
            kind: 'athlete_memory_update',
            operation: 'UPDATE',
            summary: 'Add Sunday long run',
            expectedDocumentVersion: 4,
            beforeMarkdown: '- Temp line',
            afterMarkdown: '- Temp line\n- Sunday long run',
            addedLines: ['- Sunday long run'],
            removedLines: [],
          },
        },
        rationale: null,
        createdAt: new Date('2026-12-13T00:00:00.000Z'),
        userId: 'u-1',
      },
    ];
    const tx: any = {
      $executeRaw: jest.fn(async () => 1),
      coachDecision: {
        findMany: jest.fn(async () => []),
        findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
          const found = stored.find((row) => row.id === where.id);
          return found ? { ...found, context: { userId: found.userId } } : null;
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          let count = 0;
          for (const row of stored) {
            if (row.id === where.id && row.state === where.state) {
              row.state = data.state;
              count += 1;
            }
          }
          return { count };
        }),
      },
    };
    const prisma: any = {
      ...tx,
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    };
    const applyExplicitProposal = jest.fn();
    const save = jest.fn();
    const service = new CoachPendingProposalService(
      prisma,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {
        isEnabled: jest.fn(async () => false),
        applyExplicitProposal,
        save,
      } as never,
      {} as never,
    );

    const res = await service.confirmProposals('u-1', ['prop-mem-1']);
    expect(res.appliedIds).toEqual(['prop-mem-1']);
    expect(res.failed).toEqual([]);
    expect(res.results).toEqual([
      expect.objectContaining({
        id: 'prop-mem-1',
        category: 'memory',
        status: 'APPLIED',
        code: 'LEGACY_MEMORY_PROPOSAL_RETIRED',
      }),
    ]);
    expect(stored[0].state).toBe(CoachDecisionState.SUPERSEDED);
    expect(applyExplicitProposal).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('S13: memory.propose_update writes directly with sourceMessageId, retries on concurrent version conflict, and returns NO_OP idempotently when already present', async () => {
    const updateMany = jest.fn(async () => ({ count: 1 }));
    let version = 2;
    let markdown = '# Athlete memory\n\n## Preferences and regular constraints';
    const read = jest.fn(async () => ({ markdown, version, timing: [] }));
    let failFirstSave = true;
    const save = jest.fn(async ({ markdown: nextMd, expectedVersion }: any) => {
      if (failFirstSave) {
        failFirstSave = false;
        version = 3;
        markdown =
          '# Athlete memory\n\n## Preferences and regular constraints\n- Prefers morning runs';
        throw new MemoryDocumentConflictError(
          'Memory document version conflict',
        );
      }
      expect(expectedVersion).toBe(3);
      markdown = nextMd;
      version = expectedVersion + 1;
      return { markdown, version, timing: [] };
    });
    const createProposal = jest.fn();

    const ctx = {
      session: { user: { id: 'u-1' } },
      currentUserMessageId: 'msg-direct-1',
      athleteMemoryPreferences: { isEnabled: jest.fn(async () => true) },
      athleteMemoryDocuments: { read, save },
      pendingProposals: { createProposal },
      prisma: { aiCoachMemoryExtractionJob: { updateMany } },
    } as never;

    const res = await memoryProposeUpdateTool.execute(ctx, {
      operation: 'UPDATE',
      summary: 'No Wednesday training',
      addLines: ['- Cannot train on Wednesdays'],
    });

    expect(res).toMatchObject({
      kind: 'athlete_memory_updated',
      status: 'APPLIED',
      category: 'memory',
      documentVersion: 4,
      addedLines: ['- Cannot train on Wednesdays'],
    });
    expect(createProposal).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledTimes(2);
    expect(markdown).toContain('- Prefers morning runs');
    expect(markdown).toContain('- Cannot train on Wednesdays');
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'u-1',
          sourceMessageId: 'msg-direct-1',
        }),
        data: expect.objectContaining({
          status: 'SUCCEEDED',
          decisionJson: expect.objectContaining({
            operation: 'SKIPPED_EXPLICIT_PROPOSAL',
            reason: 'DIRECT_MEMORY_UPDATE',
          }),
        }),
      }),
    );

    // Repeating the same fact returns NO_OP without incrementing version or touching extraction jobs
    const repeat = await memoryProposeUpdateTool.execute(ctx, {
      operation: 'UPDATE',
      summary: 'No Wednesday training',
      addLines: ['- Cannot train on Wednesdays'],
    });
    expect(repeat).toMatchObject({
      kind: 'athlete_memory_updated',
      status: 'NO_OP',
      documentVersion: 4,
      addedLines: [],
      removedLines: [],
    });
    expect(save).toHaveBeenCalledTimes(2);
    expect(updateMany).toHaveBeenCalledTimes(1);
  });

  it('S14: memory.propose_update rejects FORGET with only addLines and accepts FORGET with removeLines or afterMarkdown', async () => {
    const ctx = {
      session: { user: { id: 'u-1' } },
    } as never;

    const badForget = await memoryProposeUpdateTool.validateInput!(ctx, {
      operation: 'FORGET',
      summary: 'Remove old preference',
      addLines: ['Should not be added'],
    });
    expect(badForget).toMatchObject({
      ok: false,
      code: 'INVALID_INPUT',
      message: expect.stringContaining('FORGET'),
    });

    const goodForgetRemove = await memoryProposeUpdateTool.validateInput!(ctx, {
      operation: 'FORGET',
      summary: 'Remove old preference',
      removeLines: ['Cannot train on Wednesdays'],
    });
    expect(goodForgetRemove).toEqual({ ok: true });

    const goodForgetReplace = await memoryProposeUpdateTool.validateInput!(
      ctx,
      {
        operation: 'FORGET',
        summary: 'Remove old preference',
        afterMarkdown: '# Athlete memory',
      },
    );
    expect(goodForgetReplace).toEqual({ ok: true });
  });

  it('S15: memory.propose_update delegates to applyDirectUpdate and returns accurate FORGET APPLIED/NO_OP instructions without adding lines', async () => {
    const applyDirectUpdate = jest
      .fn<(...args: any[]) => Promise<any>>()
      .mockResolvedValueOnce({
        document: {
          userId: 'u-1',
          markdown: '# Athlete memory',
          timing: [],
          provenance: [],
          version: 5,
          updatedAt: new Date(),
          userEditedAt: null,
        },
        applied: true,
        noOp: false,
        addedLines: [],
        removedLines: ['- Cannot train on Wednesdays'],
        attempts: 1,
      })
      .mockResolvedValueOnce({
        document: {
          userId: 'u-1',
          markdown: '# Athlete memory',
          timing: [],
          provenance: [],
          version: 5,
          updatedAt: new Date(),
          userEditedAt: null,
        },
        applied: false,
        noOp: true,
        addedLines: [],
        removedLines: [],
        attempts: 1,
      });

    const ctx = {
      session: { user: { id: 'u-1' } },
      sid: 'sid-forget-1',
      currentUserMessageId: 'msg-forget-1',
      athleteMemoryPreferences: { isEnabled: jest.fn(async () => true) },
      athleteMemoryDocuments: { applyDirectUpdate },
    } as never;

    const removed = await memoryProposeUpdateTool.execute(ctx, {
      operation: 'FORGET',
      summary: 'Remove Wednesday constraint',
      addLines: ['Sneaky line that must be ignored on FORGET'],
      removeLines: ['Cannot train on Wednesdays'],
    });
    expect(applyDirectUpdate).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        userId: 'u-1',
        operation: 'FORGET',
        addedLines: [],
        removedLines: ['Cannot train on Wednesdays'],
        sourceMessageId: 'msg-forget-1',
        sessionId: 'sid-forget-1',
      }),
    );
    expect(removed).toMatchObject({
      kind: 'athlete_memory_updated',
      status: 'APPLIED',
      operation: 'FORGET',
      documentVersion: 5,
      removedLines: ['- Cannot train on Wednesdays'],
    });
    expect(removed.instruction).toContain('Removed the requested entry');
    expect(removed.instruction).not.toContain('saved to their athlete memory');

    const missed = await memoryProposeUpdateTool.execute(ctx, {
      operation: 'FORGET',
      summary: 'Remove nonexistent constraint',
      removeLines: ['Line not in athlete.md'],
    });
    expect(missed).toMatchObject({
      kind: 'athlete_memory_updated',
      status: 'NO_OP',
      operation: 'FORGET',
      documentVersion: 5,
      removedLines: [],
    });
    expect(missed.instruction).toContain('No matching line was found');
    expect(missed.instruction).not.toContain('already includes this fact');
  });
});

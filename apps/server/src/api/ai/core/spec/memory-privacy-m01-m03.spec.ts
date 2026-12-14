import { describe, expect, it, jest } from '@jest/globals';
import { CoachDecisionState } from '@prisma/client';
import { memoryProposeUpdateTool } from '../tools/memoryProposeUpdate.tool';
import {
  currentCourseChangesPrompt,
  readCurrentCourseChanges,
} from '../coach-course-change-context';
import { CoachPendingProposalService } from '../../coach-pending-proposal.service';
import { MemoryDocumentConflictError } from '@/athlete-memory/domain/memory-document';

describe('M01/M03/S13 Memory privacy, prompt redaction, and explicit proposal guards', () => {
  it('M01: blocks memory.propose_update admission, permissions, and execution when memory is disabled', async () => {
    const read = jest.fn(async () => ({
      markdown: '- Secret A',
      version: 2,
      timing: [],
    }));
    const createProposal = jest.fn();
    const ctx = {
      session: { user: { id: 'u-1' } },
      athleteMemoryPreferences: {
        isEnabled: jest.fn(async () => false),
      },
      athleteMemoryDocuments: {
        read,
        isEnabled: jest.fn(async () => false),
      },
      pendingProposals: {
        createProposal,
      },
    } as never;

    await expect(memoryProposeUpdateTool.isEnabled!(ctx)).resolves.toBe(false);
    await expect(
      memoryProposeUpdateTool.checkPermissions!(ctx, {
        operation: 'UPDATE',
        summary: 'Add B',
        addLines: ['- Secret B'],
      }),
    ).resolves.toMatchObject({ ok: false, code: 'MEMORY_DISABLED' });
    await expect(
      memoryProposeUpdateTool.execute(ctx, {
        operation: 'UPDATE',
        summary: 'Add B',
        addLines: ['- Secret B'],
      }),
    ).rejects.toThrow('disabled');
    expect(read).not.toHaveBeenCalled();
    expect(createProposal).not.toHaveBeenCalled();
  });

  it('M01: filters memory proposals out of currentCourseChanges when disabled and strips full before/after markdown when enabled', async () => {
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

    // When memory is disabled: memory proposal is completely excluded from prompt
    const disabledSnapshot = await readCurrentCourseChanges({
      ...baseCtx,
      athleteMemoryPreferences: { isEnabled: jest.fn(async () => false) },
    } as never);
    const disabledPrompt = currentCourseChangesPrompt(disabledSnapshot);
    expect(disabledSnapshot?.pendingEntityProposals).toHaveLength(1);
    expect(disabledSnapshot?.pendingEntityProposals[0]?.id).toBe('prop-dm-1');
    expect(disabledPrompt).not.toContain('CONFIDENTIAL_BEFORE_A');
    expect(disabledPrompt).not.toContain('Sunday long run');

    // When memory is enabled: full beforeMarkdown/afterMarkdown are stripped, only summary & diff remain
    const enabledSnapshot = await readCurrentCourseChanges({
      ...baseCtx,
      athleteMemoryPreferences: { isEnabled: jest.fn(async () => true) },
    } as never);
    const enabledPrompt = currentCourseChangesPrompt(enabledSnapshot);
    expect(enabledSnapshot?.pendingEntityProposals).toHaveLength(2);
    expect(enabledPrompt).not.toContain('CONFIDENTIAL_BEFORE_A');
    expect(enabledPrompt).not.toContain('beforeMarkdown');
    expect(enabledPrompt).not.toContain('afterMarkdown');
    expect(enabledPrompt).toContain('- Sunday long run');
  });

  it('M01/M03: confirmProposals blocks memory write when disabled and returns VERSION_CONFLICT when applyExplicitProposal detects expired baseline drift', async () => {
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
        findMany: jest.fn(async () => stored),
        findFirst: jest.fn(async () => ({ id: 'prop-mem-1' })),
        findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
          const found = stored.find((row) => row.id === where.id);
          return found ? { ...found, context: { userId: found.userId } } : null;
        }),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
    };
    const prisma: any = { ...tx, $transaction: jest.fn(async (cb: any) => cb(tx)) };
    const isEnabled = jest.fn(async () => false);
    const applyExplicitProposal = jest.fn();
    const service = new CoachPendingProposalService(
      prisma,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { isEnabled, applyExplicitProposal, save: jest.fn() } as never,
      {} as never,
    );

    const disabledRes = await service.confirmProposals('u-1', ['prop-mem-1']);
    expect(disabledRes.appliedIds).toEqual([]);
    expect(disabledRes.failed).toEqual([
      expect.objectContaining({
        id: 'prop-mem-1',
        category: 'memory',
        message: expect.stringContaining('disabled'),
      }),
    ]);
    expect(applyExplicitProposal).not.toHaveBeenCalled();

    // Now memory is enabled, but M03 detects expired temporary entry drift
    isEnabled.mockResolvedValueOnce(true);
    applyExplicitProposal.mockRejectedValueOnce(
      new MemoryDocumentConflictError(
        'Memory document baseline or timing conflict; review refreshed diff (+1/-0)',
        {
          currentVersion: 4,
          beforeMarkdown: '',
          afterMarkdown: '- Sunday long run',
          addedLines: ['- Sunday long run'],
          removedLines: [],
        },
      ),
    );
    const conflictRes = await service.confirmProposals('u-1', ['prop-mem-1']);
    expect(conflictRes.appliedIds).toEqual([]);
    expect(conflictRes.failed).toEqual([
      expect.objectContaining({
        id: 'prop-mem-1',
        category: 'memory',
        code: 'VERSION_CONFLICT',
      }),
    ]);
  });

  it('S13: memory.propose_update attaches sourceMessageId and marks pending extraction job skipped', async () => {
    const updateMany = jest.fn(async () => ({ count: 1 }));
    const createProposal = jest.fn(async (args: any) => ({
      id: 'prop-s13-1',
      category: 'memory',
      decisionType: 'ENTITY_ATHLETE_MEMORY_UPDATE',
      state: 'PROPOSED',
      summary: args.summary,
      payload: args.payload,
      createdAt: '2026-12-13T00:00:00.000Z',
    }));
    const res = await memoryProposeUpdateTool.execute(
      {
        session: { user: { id: 'u-1' } },
        currentUserMessageId: 'msg-explicit-1',
        athleteMemoryPreferences: { isEnabled: jest.fn(async () => true) },
        athleteMemoryDocuments: {
          read: jest.fn(async () => ({
            markdown: '# Athlete memory',
            version: 2,
            timing: [],
          })),
        },
        pendingProposals: { createProposal },
        prisma: { aiCoachMemoryExtractionJob: { updateMany } },
      } as never,
      {
        operation: 'UPDATE',
        summary: 'No Wednesday training',
        addLines: ['- Cannot train on Wednesdays'],
      },
    );

    expect(res.proposal.payload).toMatchObject({
      sourceMessageId: 'msg-explicit-1',
      baseTiming: [],
    });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'u-1',
          sourceMessageId: 'msg-explicit-1',
        }),
        data: expect.objectContaining({
          status: 'SUCCEEDED',
          decisionJson: expect.objectContaining({
            operation: 'SKIPPED_EXPLICIT_PROPOSAL',
          }),
        }),
      }),
    );
  });
});

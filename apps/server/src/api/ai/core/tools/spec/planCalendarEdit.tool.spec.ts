import { planCalendarEditTool } from '../planCalendarEdit.tool';
import type { AiToolContext } from '../../tool.types';
import type { CalendarWorkingDraft } from '@shared/plan-calendar-draft';

const ready: CalendarWorkingDraft = {
  id: 'draft',
  planId: 'plan',
  title: 'Plan',
  revision: 5,
  stage: 'READY',
  updatedAt: '2026-12-09T00:00:00Z',
  edits: [{ kind: 'DELETE', workoutId: 'course', expectedRevision: 1 }],
  progress: { completed: 1, total: 1 },
  workouts: {
    course: {
      id: 'course',
      name: 'Tempo Run',
      sportType: 'RUN',
      scheduledDate: '2026-12-10',
      summary: { durationSeconds: 2700 },
    },
  },
};

function setup(stage: CalendarWorkingDraft['stage'] = 'READY') {
  const drafts = {
    current: jest.fn().mockResolvedValue({ ...ready, stage }),
    begin: jest.fn().mockResolvedValue({ ...ready, stage: 'EDITING', edits: [] }),
    patch: jest.fn().mockResolvedValue({ ...ready, stage: 'EDITING', revision: 6 }),
    operate: jest.fn().mockResolvedValue({ ...ready, stage: 'EDITING', revision: 6 }),
    undo: jest.fn().mockResolvedValue({ ...ready, stage: 'EDITING', revision: 6, edits: [] }),
    review: jest.fn().mockResolvedValue({ ...ready, stage: 'READY', revision: 7 }),
    resume: jest.fn().mockResolvedValue({ ...ready, stage: 'EDITING', revision: 6 }),
    confirm: jest.fn().mockResolvedValue({ ...ready, stage: 'APPLIED' }),
  };
  const ctx = {
    session: { user: { id: 'athlete' } },
    calendarDrafts: drafts,
    planService: {
      getPrimaryPlanId: jest.fn().mockResolvedValue('plan'),
    },
    currentUserPrompt: '好的，帮我确认吧',
    currentTurnStartedAt: new Date('2026-12-09T01:00:00Z'),
  } as unknown as AiToolContext;
  return { ctx, drafts };
}

describe('plan.calendar_edit UI-only confirmation & draft primitives', () => {
  it('rejects the removed CONFIRM action in both validateInput and execute (E12)', async () => {
    const { ctx, drafts } = setup();
    const confirmInput = {
      action: 'CONFIRM',
      planId: 'plan',
      draftId: 'draft',
      revision: 5,
    } as never;

    expect(planCalendarEditTool.validateInput!(ctx, confirmInput)).toMatchObject({
      ok: false,
      code: 'UI_CONFIRMATION_ONLY',
    });
    await expect(
      planCalendarEditTool.execute(ctx, confirmInput),
    ).rejects.toMatchObject({
      response: { code: 'UI_CONFIRMATION_ONLY' },
    });
    expect(drafts.confirm).not.toHaveBeenCalled();
  });

  it('rejects the removed skipped-course operation before any draft write', () => {
    const { ctx } = setup();
    expect(
      planCalendarEditTool.validateInput!(ctx, {
        action: 'EDIT',
        planId: 'plan',
        draftId: 'draft',
        revision: 5,
        operation: { kind: 'SKIP', selection: { workoutIds: ['course'] } } as never,
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  });

  it('reads the current canonical coaching completion rather than a stored incomplete snapshot', async () => {
    const { ctx, drafts } = setup();
    drafts.current.mockResolvedValue({
      ...ready,
      review: { adjustmentId: 'a', versionId: 'v', revision: 5, coachAssessmentComplete: true },
    });
    const result = await planCalendarEditTool.execute(ctx, {
      action: 'READ',
      planId: 'plan',
    });
    expect(result.requestedAction).toBe('READ');
    expect(result.review?.coachAssessmentComplete).toBe(true);
  });

  it('auto-reviews after EDIT so the draft enters READY instead of lingering in EDITING', async () => {
    const { ctx, drafts } = setup();
    const definition = {
      kind: 'ENDURANCE' as const,
      version: 1 as const,
      source: 'TEXT' as const,
      text: 'work 15m',
    };
    const edits = [
      {
        kind: 'ADD' as const,
        candidateKey: 'a84c14f5-1098-49bf-afeb-15db12c175b3',
        targetDate: '2026-12-10',
        workout: { sportType: 'RUN', name: 'Recovery', definition },
      },
      {
        kind: 'MOVE' as const,
        workoutId: 'course',
        expectedRevision: 1,
        targetDate: '2026-12-11',
      },
      {
        kind: 'DELETE' as const,
        workoutId: 'other-course',
        expectedRevision: 2,
      },
    ];
    const result = await planCalendarEditTool.execute(ctx, {
      action: 'EDIT',
      planId: 'plan',
      draftId: 'draft',
      revision: 5,
      edits,
    });
    expect(drafts.patch).toHaveBeenCalledTimes(1);
    expect(drafts.review).toHaveBeenCalledWith('athlete', 'plan', 'draft', 6, undefined);
    expect(drafts.confirm).not.toHaveBeenCalled();
    expect(result.stage).toBe('READY');
  });

  it('supports CANCEL_DRAFT_ITEM by draftItemId and auto-reviews remaining pending items (E02)', async () => {
    const { ctx, drafts } = setup();
    const remainingEdit = {
      kind: 'ADD' as const,
      candidateKey: '11111111-1111-4111-8111-111111111111',
      targetDate: '2026-12-12',
      workout: {
        sportType: 'RUN',
        name: 'Long Run',
        definition: { kind: 'ENDURANCE' as const, version: 1 as const, source: 'TEXT' as const, text: 'work 60m' },
      },
    };
    drafts.undo.mockResolvedValue({
      ...ready,
      stage: 'EDITING',
      revision: 6,
      edits: [remainingEdit],
    });
    drafts.review.mockResolvedValue({
      ...ready,
      stage: 'READY',
      revision: 7,
      edits: [remainingEdit],
    });

    const result = await planCalendarEditTool.execute(ctx, {
      action: 'CANCEL_DRAFT_ITEM',
      planId: 'plan',
      draftId: 'draft',
      revision: 5,
      draftItemId: '22222222-2222-4222-8222-222222222222',
    });
    expect(drafts.undo).toHaveBeenCalledWith(
      'athlete',
      'plan',
      'draft',
      5,
      ['22222222-2222-4222-8222-222222222222'],
    );
    expect(drafts.review).toHaveBeenCalledWith('athlete', 'plan', 'draft', 6, undefined);
    expect(result.stage).toBe('READY');
    expect(result.edits).toHaveLength(1);
  });

  it('returns complete human-readable fields and UI-only conflict instructions in summarizeForModel', () => {
    const candidateKey = 'a84c14f5-1098-49bf-afeb-15db12c175b3';
    const draftWithConflict: CalendarWorkingDraft = {
      id: 'draft',
      planId: 'plan',
      title: 'Primary Plan',
      revision: 7,
      stage: 'READY',
      updatedAt: '2026-12-09T00:00:00Z',
      edits: [
        {
          kind: 'ADD',
          candidateKey,
          targetDate: '2026-12-12',
          workout: {
            sportType: 'STRETCHING',
            name: '足底恢复活动',
            definition: { kind: 'ENDURANCE', version: 1, source: 'TEXT', text: 'work 15m' },
          },
        },
      ],
      workouts: {},
      afterWorkouts: {
        [candidateKey]: {
          id: candidateKey,
          name: '足底恢复活动',
          sportType: 'STRETCHING',
          scheduledDate: '2026-12-12',
          summary: { durationSeconds: 900 },
        },
      },
      calendarContext: {
        markers: [{ id: 'm1', date: '2026-12-12', type: 'REST', note: null, updatedAt: '2026-12-01T00:00:00Z' }],
        competitions: [],
        conflicts: [{ date: '2026-12-12', kind: 'REST' }],
        confirmationToken: 'a'.repeat(64),
      },
      progress: { completed: 1, total: 1 },
    };

    const summary = planCalendarEditTool.summarizeForModel!({
      ctx: {} as AiToolContext,
      input: { action: 'READ', planId: 'plan' },
      output: draftWithConflict,
      maxChars: 10_000,
    }) as Record<string, unknown>;

    expect(summary.edits).toEqual([
      {
        draftItemId: candidateKey,
        kind: 'ADD',
        name: '足底恢复活动',
        sportType: 'STRETCHING',
        targetDate: '2026-12-12',
        targetDayOfWeek: 'Saturday',
        durationMinutes: 15,
        conflicts: [{ date: '2026-12-12', kind: 'REST' }],
      },
    ]);
    expect(summary.calendarContext).toEqual({
      conflicts: [{ date: '2026-12-12', kind: 'REST' }],
    });
    expect(String(summary.instruction)).toContain('confirmation bar below');
    expect(String(summary.instruction)).not.toContain('Confirm changes');
    expect(String(summary.instruction)).toContain('Never ask the athlete to reply with a text confirmation phrase');
    expect(String(summary.instruction)).not.toContain('separate explicit conflict approval');
  });

  it('rejects another plan and malformed edits before writing', async () => {
    const { ctx, drafts } = setup();
    const definition = {
      kind: 'ENDURANCE' as const,
      version: 1 as const,
      source: 'TEXT' as const,
      text: 'work 15m',
    };
    await expect(
      planCalendarEditTool.execute(ctx, {
        action: 'READ',
        planId: 'another-plan',
      }),
    ).rejects.toThrow('single current plan');
    await expect(
      planCalendarEditTool.execute(ctx, {
        action: 'EDIT',
        planId: 'plan',
        draftId: 'draft',
        revision: 5,
        edits: [
          {
            kind: 'ADD',
            candidateKey: 'invalid',
            targetDate: '2026-12-10',
            workout: { sportType: 'RUN', definition },
          },
        ],
      }),
    ).rejects.toThrow('valid course');
    expect(drafts.patch).not.toHaveBeenCalled();
  });

  it('offers only the shared plan workflow and schedule_view for course management', async () => {
    const { COACH_TOOL_DEFINITIONS } = await import('../../tool.registry');
    const { coachDecisionDraftTool } = await import('../coachDecisionDraft.tool');
    const names = COACH_TOOL_DEFINITIONS.map((tool) => tool.name);
    expect(names).toContain('plan.calendar_edit');
    expect(names).toContain('plan.schedule_view');
    expect(names).not.toContain('present_independent_workout_draft');
    expect(names).not.toContain('present_plan_workout_adjustment_draft');
    const { ctx } = setup();
    expect(
      await coachDecisionDraftTool.validateInput!(ctx, {
        decisionType: 'PLAN_WORKOUT_ADD',
        payload: { planId: 'plan' },
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  });

  it('keeps READ strictly read-only without calling begin() when no draft exists', async () => {
    const { ctx, drafts } = setup();
    drafts.current.mockResolvedValue(null);

    const read = await planCalendarEditTool.execute(ctx, { action: 'READ' });
    expect(drafts.begin).not.toHaveBeenCalled();
    expect(read.id).toBe('');
    expect(read.edits).toEqual([]);

    const summary = planCalendarEditTool.summarizeForModel!({
      ctx,
      input: { action: 'READ' },
      output: read,
      maxChars: 10_000,
    }) as Record<string, unknown>;
    expect(summary.stage).toBe('NONE');
    expect(summary.id).toBeNull();
  });

  it('auto-resolves active planId and atomically creates draft inside patch() when planId/draftId/revision are omitted', async () => {
    const { ctx, drafts } = setup();
    drafts.current.mockResolvedValue(null);
    drafts.patch.mockResolvedValue({
      ...ready,
      id: 'new-draft',
      revision: 2,
      stage: 'EDITING',
    });
    drafts.review.mockResolvedValue({
      ...ready,
      id: 'new-draft',
      revision: 3,
      stage: 'READY',
    });

    const result = await planCalendarEditTool.execute(ctx, {
      action: 'EDIT',
      edits: [
        {
          kind: 'MOVE',
          workoutId: 'course',
          expectedRevision: 1,
          targetDate: '2026-12-12',
        },
      ],
    });

    expect(drafts.begin).not.toHaveBeenCalled();
    expect(drafts.patch).toHaveBeenCalledWith(
      'athlete',
      'plan',
      null,
      null,
      expect.any(Array),
      { skipLoadPreview: true },
    );
    expect(drafts.review).toHaveBeenCalledWith(
      'athlete',
      'plan',
      'new-draft',
      2,
      undefined,
    );
    expect(result.stage).toBe('READY');
  });

  it('preserves strict optimistic revision conflict protection when caller supplies a stale revision', async () => {
    const { ctx, drafts } = setup();
    drafts.current.mockResolvedValue({ ...ready, id: 'draft', revision: 5 });
    drafts.patch.mockRejectedValue(new Error('DRAFT_REVISION_CONFLICT'));

    await expect(
      planCalendarEditTool.execute(ctx, {
        action: 'EDIT',
        revision: 3,
        edits: [
          {
            kind: 'MOVE',
            workoutId: 'course',
            expectedRevision: 1,
            targetDate: '2026-12-12',
          },
        ],
      }),
    ).rejects.toThrow('DRAFT_REVISION_CONFLICT');
    expect(drafts.patch).toHaveBeenCalledWith(
      'athlete',
      'plan',
      'draft',
      3,
      expect.any(Array),
      { skipLoadPreview: true },
    );
  });

  it('exposes a minimal model schema without UNDO, candidateKey, or fixedRestWeekdays while silently accepting legacy aliases', async () => {
    const { validateAiToolInput } = await import('../../tool.types');
    const props = planCalendarEditTool.parameters.properties as Record<string, any>;
    expect(planCalendarEditTool.parameters.required).toEqual(['action']);
    expect(props.action.enum).not.toContain('UNDO');
    expect(props.operation.properties).not.toHaveProperty('fixedRestWeekdays');
    expect(props.edits.items.properties).not.toHaveProperty('candidateKey');

    const { ctx } = setup();
    // Silent compatibility for legacy UNDO & candidateKey aliases
    expect(
      await validateAiToolInput(planCalendarEditTool, ctx, {
        action: 'UNDO',
        workoutId: 'course',
      }),
    ).toMatchObject({ ok: true });
    expect(
      await validateAiToolInput(planCalendarEditTool, ctx, {
        action: 'EDIT',
        edits: [
          {
            kind: 'MOVE',
            candidateKey: 'a84c14f5-1098-49bf-afeb-15db12c175b3',
            targetDate: '2026-12-12',
          },
        ],
      }),
    ).toMatchObject({ ok: true });
  });

  it('I-16: uses server-authoritative active draft id even when model supplies a corrupted/padded draftId, while marking READ mismatch', async () => {
    const { ctx, drafts } = setup();
    drafts.current.mockResolvedValue({ ...ready, id: 'draft-auth', revision: 4 });
    drafts.patch.mockResolvedValue({ ...ready, id: 'draft-auth', revision: 5 });

    await planCalendarEditTool.execute(ctx, {
      action: 'EDIT',
      draftId: '  draft-corrupted-uuid  ',
      revision: 4,
      edits: [
        {
          kind: 'MOVE',
          workoutId: 'course',
          expectedRevision: 1,
          targetDate: '2026-12-12',
        },
      ],
    });
    expect(drafts.patch).toHaveBeenCalledWith(
      'athlete',
      'plan',
      'draft-auth',
      4,
      expect.any(Array),
      { skipLoadPreview: true },
    );

    const read = await planCalendarEditTool.execute(ctx, {
      action: 'READ',
      draftId: 'wrong-draft-id',
    });
    const summary = planCalendarEditTool.summarizeForModel!({
      ctx,
      input: { action: 'READ', draftId: 'wrong-draft-id' },
      output: read,
      maxChars: 10_000,
    }) as Record<string, unknown>;
    expect(summary.requestedDraftIdMismatch).toBe(true);
    expect(summary.id).toBe('draft-auth');
  });

  it('I-16: keeps 6-week 25-edit draft summary compact (< 10,000 chars) and caps warnings with warningsOmittedCount', () => {
    const edits: CalendarWorkingDraft['edits'] = [];
    const afterWorkouts: Record<string, unknown> = {};
    const workouts: Record<string, unknown> = {};
    for (let i = 0; i < 6; i += 1) {
      const wid = `existing-workout-${i}`;
      edits.push({ kind: 'DELETE', workoutId: wid, expectedRevision: 1 });
      workouts[wid] = {
        id: wid,
        name: `Old Session ${i}`,
        sportType: 'RUN',
        scheduledDate: `2026-12-${String(26 + (i % 5)).padStart(2, '0')}`,
      };
    }
    for (let i = 0; i < 19; i += 1) {
      const key = `a84c14f5-1098-49bf-afeb-15db12c175${String(i).padStart(2, '0')}`;
      const day = new Date(Date.UTC(2026, 11, 27 + i * 2))
        .toISOString()
        .slice(0, 10);
      edits.push({
        kind: 'ADD',
        candidateKey: key,
        targetDate: day,
        workout: {
          sportType: 'RUN',
          name: 'Easy Run 30 min',
          definition: {
            kind: 'ENDURANCE',
            version: 1,
            source: 'TEXT',
            text: 'work 30m pace z1',
          },
        },
      });
      afterWorkouts[key] = {
        id: key,
        name: 'Easy Run 30 min',
        sportType: 'RUN',
        scheduledDate: day,
        plannedDurationSeconds: 1800,
        estimatedLoad: 24.5,
      };
    }

    const summary = planCalendarEditTool.summarizeForModel!({
      ctx: {} as AiToolContext,
      input: { action: 'EDIT' },
      output: {
        ...ready,
        edits,
        workouts,
        afterWorkouts,
        warnings: Array.from({ length: 7 }, (_, idx) => ({
          code: 'SIMILAR_PENDING_ADD_EXISTS' as const,
          draftItemId: `d-${idx}`,
          existingDraftItemId: `e-${idx}`,
          existingDate: '2026-12-27',
          targetDate: '2026-12-27',
          name: 'Easy Run 30 min',
          sportType: 'RUN',
          message: 'Duplicate same-day ADD.',
        })),
        progress: { completed: 25, total: 25 },
      },
      maxChars: 10_000,
    }) as Record<string, unknown>;

    const serialized = JSON.stringify(summary);
    expect(serialized.length).toBeLessThan(10_000);
    expect((summary.warnings as unknown[]).length).toBe(5);
    expect(summary.warningsOmittedCount).toBe(2);
    expect(String(summary.instruction)).toContain('Draft READY');
  });

  it('I-16: ai-sdk-tool-adapter whitelists CALENDAR_DRAFT_REVISION_MISMATCH diagnostics', async () => {
    const { ConflictException } = await import('@nestjs/common');
    const { createAiSdkCoachTools } = await import('../../ai-sdk-tool-adapter');
    const failingTool = {
      ...planCalendarEditTool,
      execute: async () => {
        throw new ConflictException({
          code: 'CALENDAR_DRAFT_CHANGED',
          conflictCode: 'CALENDAR_DRAFT_REVISION_MISMATCH',
          message: 'Reload the current working draft before continuing',
          currentDraftId: 'draft-auth',
          currentRevision: 5,
          stage: 'READY',
        });
      },
    };
    const { ctx } = setup();
    const tools = createAiSdkCoachTools({
      tools: [failingTool as never],
      ctx: { ...ctx, signal: new AbortController().signal },
    });
    const out = await tools.plan_calendar_edit.execute!(
      { action: 'READ' },
      { toolCallId: 'c1', messages: [] },
    );
    expect(out).toEqual({
      error: 'Reload the current working draft before continuing',
      code: 'CALENDAR_DRAFT_REVISION_MISMATCH',
      stage: 'execute',
      currentDraftId: 'draft-auth',
      currentRevision: 5,
      draftStage: 'READY',
    });
  });

  it('forwards resolved branch/session isolation key to patch, operate, and undo and omits it for synthetic default sid (P1-1, P2-1, P2-2)', async () => {
    const { ctx, drafts } = setup();
    const branchedCtx = {
      ...ctx,
      sid: 'sess-42',
      branchId: 'branch-A',
    };

    // 1. patch via EDIT
    drafts.patch.mockResolvedValue({ ...ready, stage: 'EDITING', revision: 5 });
    await planCalendarEditTool.execute(branchedCtx, {
      action: 'EDIT',
      edits: [
        {
          kind: 'MOVE',
          workoutId: 'course',
          expectedRevision: 1,
          targetDate: '2026-12-12',
        },
      ],
    });
    expect(drafts.patch).toHaveBeenCalledWith(
      'athlete',
      'plan',
      'draft',
      5,
      expect.any(Array),
      { skipLoadPreview: true, sessionId: 'sess-42::branch:branch-A' },
    );

    // 2. undo via CANCEL_DRAFT_ITEM action
    drafts.undo.mockResolvedValue({ ...ready, stage: 'EDITING', revision: 5 });
    await planCalendarEditTool.execute(branchedCtx, {
      action: 'CANCEL_DRAFT_ITEM',
      workoutId: 'course',
    });
    expect(drafts.undo).toHaveBeenCalledWith(
      'athlete',
      'plan',
      'draft',
      5,
      ['course'],
      { sessionId: 'sess-42::branch:branch-A' },
    );

    // 3. undo via EDIT with pure CANCEL_DRAFT_ITEM edit
    drafts.undo.mockClear();
    await planCalendarEditTool.execute(branchedCtx, {
      action: 'EDIT',
      edits: [{ kind: 'CANCEL_DRAFT_ITEM', workoutId: 'course' }],
    });
    expect(drafts.undo).toHaveBeenCalledWith(
      'athlete',
      'plan',
      'draft',
      5,
      ['course'],
      { sessionId: 'sess-42::branch:branch-A' },
    );

    // 4. operate via EDIT operation
    drafts.operate.mockResolvedValue({ ...ready, stage: 'EDITING', revision: 5 });
    await planCalendarEditTool.execute(branchedCtx, {
      action: 'EDIT',
      operation: {
        kind: 'POSTPONE',
        selection: { from: '2026-12-10', to: '2026-12-16' },
        days: 1,
      },
    });
    expect(drafts.operate).toHaveBeenCalledWith(
      'athlete',
      'plan',
      'draft',
      5,
      expect.any(String),
      expect.objectContaining({ kind: 'POSTPONE' }),
      expect.any(Function),
      undefined,
      { sessionId: 'sess-42::branch:branch-A' },
    );

    // 5. synthetic 'default' sid without branchId must NOT forward sessionId
    drafts.patch.mockClear();
    drafts.undo.mockClear();
    const defaultCtx = { ...ctx, sid: 'default', branchId: null };
    await planCalendarEditTool.execute(defaultCtx, {
      action: 'EDIT',
      edits: [
        {
          kind: 'MOVE',
          workoutId: 'course',
          expectedRevision: 1,
          targetDate: '2026-12-12',
        },
      ],
    });
    expect(drafts.patch).toHaveBeenCalledWith(
      'athlete',
      'plan',
      'draft',
      5,
      expect.any(Array),
      { skipLoadPreview: true },
    );
    await planCalendarEditTool.execute(defaultCtx, {
      action: 'CANCEL_DRAFT_ITEM',
      workoutId: 'course',
    });
    expect(drafts.undo).toHaveBeenCalledWith('athlete', 'plan', 'draft', 5, [
      'course',
    ]);
  });
});

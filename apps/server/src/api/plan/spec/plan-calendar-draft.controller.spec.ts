jest.mock('@thallesp/nestjs-better-auth', () => ({
  AuthService: class {},
}));
jest.mock('better-auth/node', () => ({
  fromNodeHeaders: jest.fn((headers) => headers),
}));
jest.mock('better-auth/oauth2', () => ({
  verifyBearerToken: jest.fn(),
}));

import type { CalendarWorkingDraft } from '@shared/plan-calendar-draft';
import { PlanCalendarDraftController } from '../controllers/plan-calendar-draft.controller';
import type { PlanCalendarDraftService } from '../application/plan-calendar-draft.service';

function makeDraft(
  overrides: Partial<CalendarWorkingDraft> = {},
): CalendarWorkingDraft {
  return {
    id: 'draft-1',
    planId: 'plan-1',
    title: 'Primary Plan',
    revision: 2,
    stage: 'EDITING',
    edits: [
      {
        kind: 'UPDATE',
        workoutId: 'wk-1',
        expectedRevision: 1,
        targetDate: '2099-12-14',
        intent: 'MOVE',
      },
    ],
    workouts: {
      'wk-1': {
        id: 'wk-1',
        name: 'Easy Run 40m',
        sportType: 'RUN',
        scheduledDate: '2099-12-14',
        revision: 1,
      },
    },
    progress: { completed: 1, total: 1 },
    updatedAt: '2026-12-14T09:34:22.479Z',
    ...overrides,
  };
}

describe('PlanCalendarDraftController auto-review (Item 267)', () => {
  it('auto-reviews immediately on PUT patch so manual calendar edits enter READY instead of lingering in EDITING', async () => {
    const patched = makeDraft({
      revision: 2,
      stage: 'EDITING',
      warnings: [
        {
          code: 'SIMILAR_PENDING_ADD_EXISTS',
          draftItemId: 'cand-2',
          existingDraftItemId: 'cand-1',
          existingDate: '2099-12-14',
          targetDate: '2099-12-15',
          name: 'Easy Run',
          sportType: 'RUN',
          message: 'Similar pending add exists',
        },
      ],
    });
    const reviewed = makeDraft({
      revision: 4,
      stage: 'READY',
      review: {
        adjustmentId: 'draft-1',
        versionId: 'ver-1',
        revision: 4,
      },
      calendarContext: {
        markers: [],
        competitions: [],
        conflicts: [],
        confirmationToken: 'a'.repeat(64),
      },
    });
    const service = {
      patch: jest.fn().mockResolvedValue(patched),
      review: jest.fn().mockResolvedValue(reviewed),
    } as unknown as PlanCalendarDraftService;

    const controller = new PlanCalendarDraftController(service);
    const result = await controller.patch('user-1', 'plan-1', 'draft-1', {
      revision: 1,
      edits: patched.edits as never,
    });

    expect(service.patch).toHaveBeenCalledWith(
      'user-1',
      'plan-1',
      'draft-1',
      1,
      patched.edits,
      { skipLoadPreview: true },
    );
    expect(service.review).toHaveBeenCalledWith(
      'user-1',
      'plan-1',
      'draft-1',
      2,
    );
    expect(result.stage).toBe('READY');
    expect(result.review?.revision).toBe(4);
    expect(result.calendarContext?.confirmationToken).toBe('a'.repeat(64));
    expect(result.warnings).toEqual(patched.warnings);
  });

  it('supports accumulating multiple sequential manual edits into READY without getting stuck', async () => {
    const edit1 = {
      kind: 'UPDATE' as const,
      workoutId: 'wk-1',
      expectedRevision: 1,
      targetDate: '2099-12-14',
      intent: 'MOVE' as const,
    };
    const edit2 = {
      kind: 'UPDATE' as const,
      workoutId: 'wk-2',
      expectedRevision: 1,
      targetDate: '2099-12-18',
      intent: 'MOVE' as const,
    };

    const service = {
      patch: jest
        .fn()
        .mockResolvedValueOnce(
          makeDraft({ revision: 2, stage: 'EDITING', edits: [edit1] }),
        )
        .mockResolvedValueOnce(
          makeDraft({
            revision: 5,
            stage: 'EDITING',
            edits: [edit1, edit2],
            progress: { completed: 2, total: 2 },
          }),
        ),
      review: jest
        .fn()
        .mockResolvedValueOnce(
          makeDraft({
            revision: 4,
            stage: 'READY',
            edits: [edit1],
            review: { adjustmentId: 'draft-1', versionId: 'v1', revision: 4 },
          }),
        )
        .mockResolvedValueOnce(
          makeDraft({
            revision: 7,
            stage: 'READY',
            edits: [edit1, edit2],
            progress: { completed: 2, total: 2 },
            review: { adjustmentId: 'draft-1', versionId: 'v2', revision: 7 },
          }),
        ),
    } as unknown as PlanCalendarDraftService;

    const controller = new PlanCalendarDraftController(service);
    const first = await controller.patch('user-1', 'plan-1', 'draft-1', {
      revision: 1,
      edits: [edit1] as never,
    });
    expect(first.stage).toBe('READY');
    expect(first.edits).toHaveLength(1);

    const second = await controller.patch('user-1', 'plan-1', 'draft-1', {
      revision: first.revision,
      edits: [edit2] as never,
    });
    expect(second.stage).toBe('READY');
    expect(second.edits).toHaveLength(2);
    expect(second.review?.revision).toBe(second.revision);
  });

  it('returns NEEDS_ATTENTION directly when auto-review finds blocking schedule issues', async () => {
    const patched = makeDraft({ revision: 2, stage: 'EDITING' });
    const blocked = makeDraft({
      revision: 4,
      stage: 'NEEDS_ATTENTION',
      issues: [{ code: 'CALENDAR_REVIEW_FAILED', date: '2099-12-14' }],
    });
    const service = {
      patch: jest.fn().mockResolvedValue(patched),
      review: jest.fn().mockResolvedValue(blocked),
    } as unknown as PlanCalendarDraftService;

    const controller = new PlanCalendarDraftController(service);
    const result = await controller.patch('user-1', 'plan-1', 'draft-1', {
      revision: 1,
      edits: patched.edits as never,
    });

    expect(result.stage).toBe('NEEDS_ATTENTION');
    expect(result.issues).toHaveLength(1);
  });

  it('skips review when patch clears all remaining edits', async () => {
    const empty = makeDraft({
      revision: 3,
      stage: 'EDITING',
      edits: [],
      progress: { completed: 0, total: 0 },
    });
    const service = {
      patch: jest.fn().mockResolvedValue(empty),
      review: jest.fn(),
    } as unknown as PlanCalendarDraftService;

    const controller = new PlanCalendarDraftController(service);
    const result = await controller.patch('user-1', 'plan-1', 'draft-1', {
      revision: 2,
      edits: [],
    });

    expect(service.review).not.toHaveBeenCalled();
    expect(result.edits).toEqual([]);
  });

  it('auto-reviews after undo when edits remain, and skips review when undo empties the draft', async () => {
    const remaining = makeDraft({ revision: 5, stage: 'EDITING' });
    const ready = makeDraft({
      revision: 7,
      stage: 'READY',
      review: { adjustmentId: 'draft-1', versionId: 'v3', revision: 7 },
    });
    const empty = makeDraft({
      revision: 8,
      stage: 'EDITING',
      edits: [],
      progress: { completed: 0, total: 0 },
    });
    const service = {
      undo: jest
        .fn()
        .mockResolvedValueOnce(remaining)
        .mockResolvedValueOnce(empty),
      review: jest.fn().mockResolvedValueOnce(ready),
    } as unknown as PlanCalendarDraftService;

    const controller = new PlanCalendarDraftController(service);
    const afterFirstUndo = await controller.undo(
      'user-1',
      'plan-1',
      'draft-1',
      { revision: 4, workoutIds: ['wk-2'] },
    );
    expect(afterFirstUndo.stage).toBe('READY');
    expect(service.review).toHaveBeenCalledTimes(1);

    const afterLastUndo = await controller.undo('user-1', 'plan-1', 'draft-1', {
      revision: 7,
      workoutIds: ['wk-1'],
    });
    expect(afterLastUndo.edits).toEqual([]);
    expect(service.review).toHaveBeenCalledTimes(1);
  });

  it('auto-reviews after resume completes an interrupted operation into EDITING', async () => {
    const resumed = makeDraft({ revision: 6, stage: 'EDITING' });
    const ready = makeDraft({
      revision: 8,
      stage: 'READY',
      review: { adjustmentId: 'draft-1', versionId: 'v4', revision: 8 },
    });
    const service = {
      resume: jest.fn().mockResolvedValue(resumed),
      review: jest.fn().mockResolvedValue(ready),
    } as unknown as PlanCalendarDraftService;

    const controller = new PlanCalendarDraftController(service);
    const result = await controller.resume('user-1', 'plan-1', 'draft-1', {
      revision: 5,
    });
    expect(service.review).toHaveBeenCalledWith(
      'user-1',
      'plan-1',
      'draft-1',
      6,
    );
    expect(result.stage).toBe('READY');
  });
});

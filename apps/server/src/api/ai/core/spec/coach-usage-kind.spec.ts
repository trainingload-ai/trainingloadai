import { describe, expect, it } from '@jest/globals';

import { resolveCoachUsageKind } from '../coach-usage-kind';

function tool(name: string, input?: unknown, id = 'tool-1') {
  return {
    type: 'assistant' as const,
    message: { content: [{ type: 'tool_use', id, name, input }] },
  };
}

function toolResult(toolUseId: string, content: unknown, isError = false) {
  return {
    type: 'user' as const,
    message: {
      content: [
        {
          type: 'tool_result',
          tool_use_id: toolUseId,
          content: typeof content === 'string' ? content : JSON.stringify(content),
          is_error: isError,
        },
      ],
    },
  };
}

describe('resolveCoachUsageKind', () => {
  it('classifies a delivered plan draft as plan generation', () => {
    expect(resolveCoachUsageKind([tool('present_coach_plan_draft')])).toBe(
      'PLAN_GENERATION',
    );
  });

  it.each([
    'present_plan_workout_adjustment_draft',
    'mutation_plan_workout_update',
    'coach_decision_apply',
  ])('classifies %s as plan adjustment', (name) => {
    expect(resolveCoachUsageKind([tool(name)])).toBe('PLAN_ADJUSTMENT');
  });

  it('keeps ordinary read-tool conversations as coach chat', () => {
    expect(resolveCoachUsageKind([tool('profile_current')])).toBe('COACH_CHAT');
  });

  it.each(['plan.calendar_edit', 'plan_calendar_edit'])(
    'classifies pure ADD %s calls as PLAN_GENERATION (BC01)',
    (name) => {
      expect(
        resolveCoachUsageKind([
          tool(name, {
            action: 'EDIT',
            edits: [{ kind: 'ADD', date: '2026-12-15', workout: { title: 'Easy Run' } }],
          }),
          toolResult('tool-1', { status: 'READY', requestedAction: 'EDIT' }),
        ]),
      ).toBe('PLAN_GENERATION');
    },
  );

  it.each(['plan.calendar_edit', 'plan_calendar_edit'])(
    'classifies MOVE/UPDATE/DELETE and bulk operations in %s as PLAN_ADJUSTMENT (BC01)',
    (name) => {
      expect(
        resolveCoachUsageKind([
          tool(name, {
            action: 'EDIT',
            edits: [{ kind: 'MOVE', workoutId: 'w-1', targetDate: '2026-12-16' }],
          }),
          toolResult('tool-1', { status: 'READY', requestedAction: 'EDIT' }),
        ]),
      ).toBe('PLAN_ADJUSTMENT');

      expect(
        resolveCoachUsageKind([
          tool(name, {
            action: 'EDIT',
            operation: { kind: 'POSTPONE', days: 2 },
          }),
          toolResult('tool-1', { status: 'READY', requestedAction: 'EDIT' }),
        ]),
      ).toBe('PLAN_ADJUSTMENT');
    },
  );

  it('classifies mixed ADD + MOVE in plan.calendar_edit as PLAN_ADJUSTMENT (BC01)', () => {
    expect(
      resolveCoachUsageKind([
        tool('plan.calendar_edit', {
          action: 'EDIT',
          edits: [
            { kind: 'ADD', date: '2026-12-15' },
            { kind: 'MOVE', workoutId: 'w-1', targetDate: '2026-12-16' },
          ],
        }),
        toolResult('tool-1', { status: 'READY' }),
      ]),
    ).toBe('PLAN_ADJUSTMENT');
  });

  it('keeps pure READ or failed plan.calendar_edit calls as COACH_CHAT (BC01)', () => {
    expect(
      resolveCoachUsageKind([
        tool('plan.calendar_edit', { action: 'READ' }),
        toolResult('tool-1', { requestedAction: 'READ' }),
      ]),
    ).toBe('COACH_CHAT');

    expect(
      resolveCoachUsageKind([
        tool('plan.calendar_edit', {
          action: 'EDIT',
          edits: [{ kind: 'ADD', date: '2026-12-15' }],
        }),
        toolResult('tool-1', { ok: false, error: 'validation failed' }, true),
      ]),
    ).toBe('COACH_CHAT');
  });
});

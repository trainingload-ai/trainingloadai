import { describe, expect, it } from '@jest/globals';
import { readinessCheckSkill } from '../skills/readinessCheck.skill';

describe('readinessCheckSkill', () => {
  it('exposes progressive plan and training evidence without encoding a scenario conclusion', () => {
    expect(readinessCheckSkill.suggestedTools).toEqual(
      expect.arrayContaining([
        'training.readiness',
        'plan.execution_context',
        'plan.schedule_view',
        'plan.calendar_edit',
        'training.data_coverage',
      ]),
    );
    expect(readinessCheckSkill.suggestedTools).not.toContain('plan.recent');
    expect(readinessCheckSkill.prompt).toContain(
      'Use `training.data_coverage` on demand',
    );
    expect(readinessCheckSkill.prompt).toContain(
      'Treat tools as progressive disclosure, never a mandatory checklist',
    );
    expect(readinessCheckSkill.prompt).toContain(
      'Never call an unscheduled day without an explicit REST marker a planned rest day',
    );
  });
});

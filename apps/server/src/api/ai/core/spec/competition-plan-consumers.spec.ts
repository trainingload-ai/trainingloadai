import { describe, expect, it } from '@jest/globals';
import { planBuilderSkill } from '../skills/planBuilder.skill';
import { athleteStateSkill } from '../skills/athleteState.skill';

describe('competition assessment plan consumers', () => {
  it.each([
    ['plan builder', planBuilderSkill],
    ['athlete state', athleteStateSkill],
  ])('%s exposes the dedicated competition impact resolver', (_label, skill) => {
    expect(skill.suggestedTools).toContain('competition.impact.resolve');
    expect(skill.prompt).toMatch(/competition/i);
  });
});

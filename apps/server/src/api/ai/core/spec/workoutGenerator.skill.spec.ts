import { getCoachSkillByName } from '../skill.registry';
import { WORKOUT_DSL_CONTRACT_LINES } from '../prompt-contracts/workout-generation.contract';
import { appendAmbientMemory } from '../tool-loop-agent.runtime';

describe('workout-generator skill', () => {
  it('owns one Workout artifact without schedule or persistence capabilities', () => {
    const skill = getCoachSkillByName('workout-generator');
    expect(skill).not.toBeNull();
    expect(skill?.suggestedTools).toEqual([
      'workout.intensity_strategy',
      'coach_task_submit_result',
    ]);
    expect(skill?.prompt).toContain('Generate one Workout only');
    expect(skill?.prompt).toContain('Do not reassess the surrounding day');
    expect(skill?.prompt).toContain('Do not call mutation');
    expect(skill?.prompt).toContain('defaultSwimPoolLength');
    expect(skill?.prompt).toContain('exact integer multiple of poolLength');
  });

  it('enforces athlete default swim pool and pool-length integer multiples in workout generation contract', () => {
    const dslContract = WORKOUT_DSL_CONTRACT_LINES.join('\n');
    expect(dslContract).toContain('defaultSwimPoolLength');
    expect(dslContract).toContain('defaultSwimPoolLengthUnit');
    expect(dslContract).toContain('plan.calendar_edit');
    expect(dslContract).toContain('exact integer multiple of that pool length');
    expect(dslContract).toContain('NEVER `25meters` or `75meters`');
  });

  it('surfaces Default Swim Pool line in athlete fact context prompt', () => {
    const prompt = appendAmbientMemory('BASE', undefined, {
      date: '2026-12-10',
      timezone: 'Asia/Shanghai',
      revision: 'rev-1',
      status: 'AVAILABLE',
      health: null,
      training: null,
      defaultSwimPool: {
        poolLength: 50,
        poolLengthUnit: 'METER',
        isCustomConfigured: true,
      },
      memory: { markdown: '', version: 1 },
      limitations: [],
    } as any);
    expect(prompt).toContain('Default Swim Pool: 50 METER (configured)');
  });
});

import { describe, expect, it } from '@jest/globals';
import { buildCoachSystemPrompt } from '../coach.prompt';
import { planBuilderSkill } from '../skills/planBuilder.skill';
import { WORKOUT_INTENSITY_ANCHOR_CONTRACT_LINES } from '../prompt-contracts/workout-generation.contract';
import { getCoachSkillByName } from '../skill.registry';
import { askUserQuestionTool } from '../tools/askUserQuestion.tool';
import { COACH_QUESTION_MAX_ITEMS } from '@shared/ai-coach-schema';

const activePlanBuilderSkill = {
  ...planBuilderSkill,
  suggestedTools: planBuilderSkill.suggestedTools ?? [],
  activatedBy: 'test',
};

describe('plan-builder prompt architecture', () => {
  it('keeps saved-plan replacement outside plan-builder while unifying card restraint across skills', () => {
    const active = buildCoachSystemPrompt('zh', activePlanBuilderSkill);
    expect(active).not.toContain('# Prescription & adjustment rules');
    expect(active).toContain('Card restraint');
    expect(active).toContain('presentCard:true');
    expect(buildCoachSystemPrompt('zh')).toContain('currentVo2Max:true');
  });

  it('retires plan-week-planner and routes schedule edits through plan.calendar_edit', () => {
    expect(getCoachSkillByName('plan-week-planner')).toBeNull();
    const active = buildCoachSystemPrompt('zh', activePlanBuilderSkill);
    expect(active).toContain('plan.calendar_edit');
    expect(active).toContain('plan.schedule_view');
    expect(active).not.toContain('Saving and starting are separate');
  });

  it('generates all courses into the shared draft, reads athlete.md first, and preserves existing work', () => {
    expect(planBuilderSkill.suggestedTools).toEqual(
      expect.arrayContaining([
        'ask_user_question',
        'plan.active',
        'plan.schedule_view',
        'plan.calendar_edit',
        'calendar.day_markers.list',
        'memory.propose_update',
      ]),
    );
    const prompt = planBuilderSkill.prompt;
    expect(prompt).toContain('athlete.md');
    expect(prompt).toContain('defaultPlanningWindow');
    expect(prompt).toContain('shared calendar draft');
    expect(prompt).toContain('confirmation bar below');
    expect(prompt).not.toContain('Confirm changes');
    expect(prompt).not.toContain('plan.proposal_preview');
    expect(prompt).not.toContain('present_coach_plan_draft');
  });

  it('treats the default 2-week horizon as a default and honors explicit future dates', () => {
    const prompt = planBuilderSkill.prompt;
    expect(prompt).toContain('not a hard cap');
    expect(prompt).toContain('immutable past/completed/linked workouts');
    expect(prompt).toContain('calendarContext');
  });

  it('leaves field semantics to tool schemas and limits to shared constants', () => {
    const prompt = planBuilderSkill.prompt;
    for (const schemaField of [
      'maxMinutesByIsoWeekday',
      'exactWeeklyMinutesEvidenceIndex',
      'longestPlannedSessionMinutes',
      'maxDailyMinutes',
    ]) {
      expect(prompt).not.toContain(schemaField);
    }
    const limit = `at most ${COACH_QUESTION_MAX_ITEMS}`;
    expect(prompt).toContain(limit);
    expect(askUserQuestionTool.description).toContain(
      `up to ${COACH_QUESTION_MAX_ITEMS}`,
    );
  });

  it('keeps workout-generator intensity anchor contract intact', () => {
    const generator = buildCoachSystemPrompt('zh', {
      ...getCoachSkillByName('workout-generator')!,
      suggestedTools: [],
      activatedBy: 'test',
    });
    for (const line of WORKOUT_INTENSITY_ANCHOR_CONTRACT_LINES) {
      expect(generator).toContain(line);
    }
  });

  it('defaults to zone targets when intensity_strategy recommends expression="zone" while preserving conservative fixed paces for ZERO/SPARSE beginners', () => {
    const prompt = planBuilderSkill.prompt;
    expect(prompt).not.toContain(
      'Keep concrete executable fixed pace/power targets in DSL for watch/Garmin compatibility',
    );
    expect(prompt).toContain('expression="zone"');
    expect(prompt).toContain('DEFAULT to zone targets in DSL');
    expect(prompt).toContain('pace z1');
    expect(prompt).toContain('DIRTY_ZONE_CONFIG');
    expect(prompt).toContain('pace 7:30-8:30');
    expect(prompt).toContain('pace 12:00-13:30 mi');
    expect(prompt).toContain('talk-test/RPE 3–4');
  });

  it('keeps prompt size bounded after skill activation', () => {
    const generic = buildCoachSystemPrompt('zh');
    const active = buildCoachSystemPrompt('zh', activePlanBuilderSkill, null, {
      publicReasoningSummary: true,
    });
    expect(generic.length).toBeLessThan(15_000);
    expect(active.length).toBeLessThan(20_000);
  });
});

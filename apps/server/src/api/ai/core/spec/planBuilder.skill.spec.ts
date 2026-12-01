import { describe, expect, it } from '@jest/globals';
import { buildCoachSystemPrompt } from '../coach.prompt';
import { planBuilderSkill } from '../skills/planBuilder.skill';
import { compactCoachPlanDraftToolParametersSchema } from '../tools/presentCoachPlanDraft.tool';
import { buildPlanWeekPlannerPrompt } from '../prompt-contracts/plan-week-planner.contract';
import { PLAN_WEEK_PLANNER_MAX_STEPS } from '../skills/planWeekPlanner.skill';
import {
  WORKOUT_INTENSITY_ANCHOR_CONTRACT_LINES,
  WORKOUT_INTENSITY_ANCHOR_RULE_LINES,
} from '../prompt-contracts/workout-generation.contract';
import { getCoachSkillByName } from '../skill.registry';
import { askUserQuestionTool } from '../tools/askUserQuestion.tool';
import { COACH_QUESTION_MAX_ITEMS } from '@shared/ai-coach-schema';

const activePlanBuilderSkill = {
  ...planBuilderSkill,
  suggestedTools: planBuilderSkill.suggestedTools ?? [],
  activatedBy: 'test',
};

describe('plan-builder prompt architecture', () => {
  it('keeps saved-plan replacement and unrelated card presentation guidance outside the new-plan workflow', () => {
    const active = buildCoachSystemPrompt('zh', activePlanBuilderSkill);
    expect(active).not.toContain('# Prescription replacement contract');
    expect(active).not.toContain('currentVo2Max:true');
    expect(buildCoachSystemPrompt('zh')).toContain('currentVo2Max:true');
  });

  it('keeps the complete week grammar inside the weekly task and outside the Coach', () => {
    const active = buildCoachSystemPrompt('zh', activePlanBuilderSkill);
    const weekly = buildPlanWeekPlannerPrompt('zh', {
      athleteLocalToday: '2026-11-29',
      timezone: 'UTC',
    } as never);
    expect(weekly).toContain('submit_plan_week');
    expect(weekly).not.toContain('compile_plan_week');
    expect(weekly).toContain('repeat until <condition>');
    expect(weekly).toContain('keyWorkMeters');
    expect(active).not.toContain('repeat until <condition>');
    expect(active).toContain('plan.build_schedule');
  });

  it('publishes the endurance and strength grammar once for templates and inline workouts', () => {
    const schema = JSON.stringify(compactCoachPlanDraftToolParametersSchema);
    for (const example of ['work 25m hr <150bpm', 'repeat until <condition>']) {
      expect(schema.split(example)).toHaveLength(2);
    }
    expect(schema).toContain('3x8+');
    expect(schema).toContain('"sessionTemplates"');
    expect(schema).toContain('"workouts"');
  });

  it('makes assessment, clarification and both planning modes available', () => {
    expect(planBuilderSkill.suggestedTools).toEqual(
      expect.arrayContaining([
        'ask_user_question',
        'training.plan_context',
        'plan.suitability_assess',
        'present_coach_plan_draft',
      ]),
    );
    const active = buildCoachSystemPrompt('zh', activePlanBuilderSkill);
    for (const status of ['NEEDS_INPUT', 'NEEDS_ADJUSTMENT', 'READY']) {
      expect(active).toContain(status);
    }
    expect(active).toMatch(/continuous plan.*one starter week/i);
    expect(active).toMatch(/fixed plan.*phases.*every week/i);
  });

  it('delegates both long and short schedules through a narrow planning capability', () => {
    const generic = buildCoachSystemPrompt('zh');
    const active = buildCoachSystemPrompt('zh', activePlanBuilderSkill);
    expect(generic).not.toContain('# Plan draft payload contract');
    expect(generic).not.toContain('work 25m hr <150bpm');
    expect(active).not.toContain('# Plan draft payload contract');
    expect(active).not.toContain('work 25m hr <150bpm');
    expect(active).toContain('present_coach_plan_draft');
    expect(active).toContain(
      'including for a one-week or continuous starter plan',
    );
    expect(planBuilderSkill.suggestedTools).not.toContain('plan.stage_phase');
  });

  it('orders the workflow by stage and tells the Coach how to resume a failed build', () => {
    const prompt = planBuilderSkill.prompt;
    const stages = ['1. Intake', '2. Assess', '3. Build', '4. Present'].map(
      (stage) => prompt.indexOf(stage),
    );
    expect(stages.every((index) => index >= 0)).toBe(true);
    expect([...stages].sort((a, b) => a - b)).toEqual(stages);
    expect(prompt).toMatch(/same assessmentId \(omit startDate/);
    expect(prompt).toContain('needsReassessment');
  });

  it('leaves field semantics to the tool schemas and limits to shared constants', () => {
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

  it('gives the weekly planner its step budget and the shared coach voice', () => {
    const weekly = buildPlanWeekPlannerPrompt('zh', {
      athleteLocalToday: '2026-11-29',
      timezone: 'UTC',
    } as never);
    expect(weekly).toContain(
      `at most ${PLAN_WEEK_PLANNER_MAX_STEPS} model steps`,
    );
    expect(weekly).toContain('# Coach identity');
    expect(weekly).toContain('weekIndex of periodWeeks');
  });

  it('gives the weekly planner one consistent intensity-evidence rule', () => {
    const weekly = buildPlanWeekPlannerPrompt('zh', {
      athleteLocalToday: '2026-11-29',
      timezone: 'UTC',
    } as never);
    const lookup = WORKOUT_INTENSITY_ANCHOR_CONTRACT_LINES[0];
    expect(weekly).not.toContain(lookup);
    expect(weekly).not.toContain('profile.zone_ranges');
    expect(weekly).toContain('intensityEvidence');
    for (const rule of WORKOUT_INTENSITY_ANCHOR_RULE_LINES) {
      expect(weekly).toContain(rule);
    }
    const generator = buildCoachSystemPrompt('zh', {
      ...getCoachSkillByName('workout-generator')!,
      suggestedTools: [],
      activatedBy: 'test',
    });
    for (const line of WORKOUT_INTENSITY_ANCHOR_CONTRACT_LINES) {
      expect(generator).toContain(line);
    }
  });

  it('states each weekly rule once', () => {
    const weekly = buildPlanWeekPlannerPrompt('zh', {
      athleteLocalToday: '2026-11-29',
      timezone: 'UTC',
    } as never);
    expect(weekly.match(/swim speed/g)).toHaveLength(1);
    expect(weekly).not.toContain('Use the original bound calendar');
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

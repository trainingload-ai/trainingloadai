import { describe, expect, it } from '@jest/globals';
import { buildCoachSystemPrompt } from '../coach.prompt';
import { COACH_DELIVERY_SUMMARY_INSTRUCTION } from '../coach-delivery';
import {
  WORKOUT_DSL_CONTRACT_LINES,
  WORKOUT_INTENSITY_ANCHOR_CONTRACT_LINES,
  WORKOUT_INTENSITY_ANCHOR_RULE_LINES,
} from '../prompt-contracts/workout-generation.contract';
import { PRESCRIPTION_REPLACEMENT_CONTRACT_LINES } from '../prompt-contracts/schedule-mutation.contract';
import {
  getCoachSkillByName,
  getCoachSkills,
  listCoachSkillsForPrompt,
} from '../skill.registry';
import {
  COACH_TOOL_DEFINITIONS,
  getCoachTools,
  scopeToolsByActiveSkill,
} from '../tool.registry';
import { toolMatchesName } from '../tool.types';
import { skillActivateTool } from '../tools/skillActivate.tool';

// These checks exercise the production definitions, not simplified substitute tools.
describe('coach skill capability composition', () => {
  it('keeps removed workflows out of every generated conversational prompt', () => {
    for (const skill of [
      null,
      ...listCoachSkillsForPrompt().map(({ name }) =>
        getCoachSkillByName(name),
      ),
    ]) {
      const prompt = buildCoachSystemPrompt(
        'zh',
        skill && {
          ...skill,
          suggestedTools: skill.suggestedTools ?? [],
          activatedBy: 'user',
        },
      );
      for (const removed of [
        'plan-day-review',
        'plan-cycle-review',
        'plan-start',
        'SUPERSEDE',
        'Saving and starting are separate',
      ]) {
        expect(prompt).not.toContain(removed);
      }
      expect(prompt).toContain(
        'Tool records and confirmation cards do not replace this explanation',
      );
    }
  });

  it('retains task-bound capabilities when resuming an existing historical schedule', async () => {
    const tools = await getCoachTools({
      ctx: {
        session: { user: { id: 'athlete' } },
        calendarDrafts: {},
        planScheduling: { originalStartDate: '2026-12-14' },
      } as never,
      activeSkill: getCoachSkillByName('plan-builder'),
      candidateToolNames: [
        'plan.build_schedule',
        'plan.suitability_assess',
        'present_coach_plan_draft',
      ],
    });
    expect(tools.map(({ name }) => name)).toEqual(
      expect.arrayContaining([
        'plan.build_schedule',
        'plan.suitability_assess',
        'present_coach_plan_draft',
      ]),
    );
  });

  it('offers shared calendar writes instead of the historical planner in current-plan chat', async () => {
    const tools = await getCoachTools({
      ctx: {
        session: { user: { id: 'athlete' } },
        calendarDrafts: {},
        coachBranching: {},
      } as never,
      activeSkill: getCoachSkillByName('plan-builder'),
      candidateToolNames: [
        'plan.calendar_edit',
        'plan.proposal_preview',
        'plan.suitability_assess',
        'plan.stage_phase',
        'plan.build_schedule',
        'present_coach_plan_draft',
        'coach_decision_draft',
      ],
    });
    expect(tools.map(({ name }) => name)).toEqual(['plan.calendar_edit']);
  });

  // Internal planning tools are task-bound closures, verified through the planner's real runtime tests.
  it.each(getCoachSkills().map((skill) => [skill.name]))(
    'keeps every suggested capability reachable after activating %s',
    (name) => {
      const skill = getCoachSkillByName(name)!;
      const scoped = scopeToolsByActiveSkill(
        [...COACH_TOOL_DEFINITIONS],
        skill,
      );
      for (const suggested of skill.suggestedTools) {
        expect(scoped.some((tool) => toolMatchesName(tool, suggested))).toBe(
          true,
        );
      }
    },
  );

  it.each(['metric-explainer', 'readiness-check'])(
    'can query the selected future PMC scenario from %s',
    (name) => {
      expect(
        scopeToolsByActiveSkill(
          [...COACH_TOOL_DEFINITIONS],
          getCoachSkillByName(name),
        ).map((tool) => tool.name),
      ).toContain('pmc.projection');
    },
  );

  it('keeps task-owned skills resolvable without offering them as chat entries', async () => {
    const catalog = listCoachSkillsForPrompt();
    for (const name of [
      'athlete-state',
      'workout-generator',
      'activity-review',
      'period-review',
      'plan-review-adjustment',
    ]) {
      expect(getCoachSkillByName(name)).not.toBeNull();
      expect(catalog.some((entry) => entry.name === name)).toBe(false);
      expect(
        await skillActivateTool.execute({} as never, { name }),
      ).toMatchObject({ activated: false });
    }
    expect(getCoachSkillByName('plan-week-planner')).toBeNull();
    expect(getCoachSkillByName('workout-review')?.name).toBe('activity-review');
    expect(
      await skillActivateTool.execute({} as never, { name: 'workout-editor' }),
    ).toMatchObject({
      activated: true,
      skill: { name: 'schedule-management' },
    });
    expect(
      await skillActivateTool.execute({} as never, { name: 'plan-followup' }),
    ).toMatchObject({
      activated: true,
      skill: { name: 'schedule-management' },
    });
  });

  it('keeps switching discoverable in chat but omits it from fixed server tasks', () => {
    const skill = getCoachSkillByName('schedule-management');
    const chat = buildCoachSystemPrompt('en', skill);
    expect(chat).toContain('# Available skills');
    // The active skill has its own section; the switch list names the others.
    for (const entry of listCoachSkillsForPrompt()) {
      const listed = chat.includes(`\n- ${entry.name}: ${entry.description}`);
      expect(listed).toBe(entry.name !== 'schedule-management');
    }
    expect(chat).toContain('the active skill is schedule-management');
    expect(chat).toContain('# Active skill: schedule-management');
    const background = buildCoachSystemPrompt('en', skill, null, {
      serverOwnedTask: true,
    });
    expect(background).not.toContain('# Available skills');
    expect(background).not.toContain('# Entity & state mutations');
  });

  it('states the routing contract next to the catalog it applies to', () => {
    const generic = buildCoachSystemPrompt('en', null);
    for (const entry of listCoachSkillsForPrompt()) {
      expect(generic).toContain(
        `- ${entry.name}: ${entry.description} Use when: ${entry.whenToUse}`,
      );
    }
    expect(generic).toContain('One skill is active at a time');
    expect(generic).toContain(
      'activate that skill first, then continue the same request in this turn',
    );
    const rule =
      'Generating upcoming courses always starts with skill.activate plan-builder';
    expect(generic).toContain(rule);
    expect(
      buildCoachSystemPrompt('en', getCoachSkillByName('week-review')),
    ).toContain(rule);
    const planBuilder = buildCoachSystemPrompt(
      'en',
      getCoachSkillByName('plan-builder'),
    );
    expect(planBuilder).not.toContain(rule);
    expect(planBuilder).not.toContain('\n- plan-builder:');
    for (const prompt of [generic, planBuilder]) {
      expect(prompt).toContain('never skill names or the switch');
    }
  });

  it('returns a next-step directive instead of the catalog on activation', async () => {
    const activated = await skillActivateTool.execute({} as never, {
      name: 'week-review',
    });
    expect(activated).toMatchObject({
      activated: true,
      skill: { name: 'plan-week-review' },
    });
    expect(activated.next).toContain('Continue the athlete');
    expect(activated).not.toHaveProperty('availableSkills');

    const activatedCanonical = await skillActivateTool.execute({} as never, {
      name: 'plan-week-review',
    });
    expect(activatedCanonical).toMatchObject({
      activated: true,
      skill: { name: 'plan-week-review' },
    });

    const repeated = await skillActivateTool.execute(
      { activeSkillName: 'plan-week-review' } as never,
      { name: 'week-review' },
    );
    expect(repeated).toMatchObject({ activated: true });
    expect(repeated.next).toContain('already active');

    const rejected = await skillActivateTool.execute({} as never, {
      name: 'athlete-state',
    });
    expect(rejected.activated).toBe(false);
    expect(rejected.skill).toBeUndefined();
    expect(rejected.next).toContain('No skill was activated');
    expect(rejected.availableSkills?.map((entry) => entry.name)).toEqual(
      listCoachSkillsForPrompt().map((entry) => entry.name),
    );
  });

  it('activates plan-builder without invoking legacy plan-schedule evidence preloading', async () => {
    const readEvidence = jest.fn(async () => ({
      revision: 'rev-1',
      facts: {},
    }));
    const activated = await skillActivateTool.execute(
      {
        planScheduling: { readEvidence },
      } as never,
      { name: 'plan-builder' },
    );

    expect(activated).toMatchObject({
      activated: true,
      skill: { name: 'plan-builder' },
    });
    expect(readEvidence).not.toHaveBeenCalled();
  });

  it('converges chat-visible skills to 9 with dual alias compatibility and cleans up stale skill/tool wiring', () => {
    const catalog = listCoachSkillsForPrompt();
    expect(catalog).toHaveLength(9);
    expect(catalog.map((s) => s.name).sort()).toEqual([
      'fitness-assessment',
      'integration-support',
      'metric-explainer',
      'performance-review',
      'plan-builder',
      'plan-week-review',
      'readiness-check',
      'schedule-management',
      'training-analytics',
    ]);

    // Unified week-review + plan-week-review skill
    const fromWeekReview = getCoachSkillByName('week-review');
    const fromPlanWeekReview = getCoachSkillByName('plan-week-review');
    expect(fromWeekReview?.name).toBe('plan-week-review');
    expect(fromPlanWeekReview?.name).toBe('plan-week-review');
    expect(fromPlanWeekReview?.suggestedTools).toEqual(
      expect.arrayContaining([
        'training.data_coverage',
        'pmc.range',
        'pmc.projection',
        'plan.schedule_view',
        'plan.calendar_edit',
      ]),
    );
    expect(fromPlanWeekReview?.suggestedTools).not.toContain('plan.by_id');

    // 134-P1-11 cleanups
    expect(getCoachSkillByName('athlete-state')?.suggestedTools).toContain(
      'calendar.day_markers.list',
    );
    expect(
      getCoachSkillByName('readiness-check')?.suggestedTools,
    ).not.toContain('plan.recent');
    const fitnessPrompt = getCoachSkillByName('fitness-assessment')!.prompt;
    expect(fitnessPrompt).not.toContain('workout-management');
    expect(fitnessPrompt).toContain('schedule-management');
    expect(fitnessPrompt).toContain('proposalDigest');
    expect(fitnessPrompt).toContain('metric.propose_mutation');

    // Performance review multi-year PMC + bests
    expect(getCoachSkillByName('performance-review')?.suggestedTools).toContain(
      'pmc.range',
    );
    expect(getCoachSkillByName('performance-review')?.prompt).toContain(
      '>365d',
    );
  });

  it('enforces level-adaptive PMC plain language, #4 B conservative beginner pacing, 6-step journey, KEEP vs ADJUST, and long-term periodization anchors', () => {
    const basePrompt = buildCoachSystemPrompt('zh');
    // Level-adaptive PMC plain language + unscored activity guidance
    expect(basePrompt).toContain('dataMaturity');
    expect(basePrompt).toContain('unscoredDurationMinutes');
    expect(basePrompt).toContain('sessionRpe');
    // Step 1: Zero-data dual-track onboarding
    expect(basePrompt).toContain('FIT/TCX/GPX');
    expect(basePrompt).toContain(
      'Never pressure users to connect a device first',
    );
    // Step 5: Activity auto-matching / manual linking completion semantics
    expect(basePrompt).toContain('mutation_activity_plan_link');
    expect(basePrompt).toContain('mutation_activity_plan_unlink');
    // #5 A: read-only assessment card vs metric.propose_mutation separation (no internal component name leakage)
    expect(basePrompt).not.toContain('FitnessAssessmentCard');
    expect(basePrompt).toContain('read-only assessment card');
    expect(basePrompt).toContain('proposalDigest');

    // #4 B + Zone-first priority: default to zone targets when intensity_strategy recommends expression="zone",
    // while preserving conservative fixed starter pace + talk-test/RPE cues for ZERO/SPARSE beginners
    const intensityText = WORKOUT_INTENSITY_ANCHOR_RULE_LINES.join('\n');
    expect(intensityText).toContain('expression="zone"');
    expect(intensityText).toContain('DEFAULT to zone targets');
    expect(intensityText).toContain('pace 7:30-8:30');
    expect(intensityText).toContain('pace 12:00-13:30 mi');
    expect(intensityText).toContain('talk-test');
    expect(intensityText).toContain('RPE 3–4');

    const dslText = WORKOUT_DSL_CONTRACT_LINES.join('\n');
    expect(dslText).toContain('pace z1');
    expect(dslText).toContain('expression="zone"');

    const anchorContractText =
      WORKOUT_INTENSITY_ANCHOR_CONTRACT_LINES.join('\n');
    expect(anchorContractText).toContain('recommendation.primaryMetric');
    expect(anchorContractText).toContain('recommendation.expression');

    const prescriptionText = PRESCRIPTION_REPLACEMENT_CONTRACT_LINES.join('\n');
    expect(prescriptionText).toContain('expression="zone"');
    expect(prescriptionText).toContain('DEFAULT to zone targets');
    expect(prescriptionText).toContain('pace 7:30-8:30');
    expect(prescriptionText).toContain('pace 12:00-13:30 mi');

    // Step 2 + #7 A: Panorama, PMC guardrails, deload weeks, and ## Current goals anchors
    const planBuilderPrompt = buildCoachSystemPrompt(
      'zh',
      getCoachSkillByName('plan-builder'),
    );
    expect(planBuilderPrompt).toContain('currentMonth');
    expect(planBuilderPrompt).toContain('currentWeek');
    expect(planBuilderPrompt).toContain('weeklyLoadsLast4w');
    expect(planBuilderPrompt).toContain('preset: "current_month"');
    expect(planBuilderPrompt).toContain('loadGuardrailWarnings');
    expect(planBuilderPrompt).toContain('## Current goals');
    expect(planBuilderPrompt).toContain('3:1 or 2:1');
    expect(planBuilderPrompt).toContain('deload week');
    expect(planBuilderPrompt).toContain('pace 7:30-8:30');

    // Step 4: Post-confirmation in-app calendar vs one-way watch sync handoff
    expect(COACH_DELIVERY_SUMMARY_INSTRUCTION).toContain('in-app calendar');
    expect(COACH_DELIVERY_SUMMARY_INSTRUCTION).toContain('one-way');
    expect(planBuilderPrompt).toContain('one-way');

    // Step 6: Chat-mode KEEP vs small ADJUST restraint across review/schedule/readiness skills
    for (const skillName of [
      'plan-week-review',
      'schedule-management',
      'readiness-check',
    ]) {
      const prompt = getCoachSkillByName(skillName)!.prompt;
      expect(prompt).toContain('KEEP');
      expect(prompt).toContain('ADJUST');
    }

    // Integration support zero-device onboarding + metric-explainer beginner PMC translation
    expect(getCoachSkillByName('integration-support')!.prompt).toContain(
      'FIT/TCX/GPX',
    );
    expect(getCoachSkillByName('metric-explainer')!.prompt).toContain(
      '体能积累',
    );
  });

  it('keeps calendar edit rules as one headed section after the skill guidance', () => {
    for (const name of ['schedule-management', 'plan-week-review']) {
      const prompt = buildCoachSystemPrompt('en', getCoachSkillByName(name));
      const active = prompt.indexOf(`# Active skill: ${name}`);
      const calendar = prompt.indexOf('\n## Calendar course edits\n');
      const prescription = prompt.indexOf(
        '\n# Prescription & adjustment rules\n',
      );
      expect(active).toBeGreaterThan(-1);
      expect(calendar).toBeGreaterThan(active);
      expect(prescription).toBeGreaterThan(calendar);
    }
  });

  it('never leaks hardcoded English "Confirm changes" or internal FitnessAssessmentCard component names in prompts, skills, or delivery rules', () => {
    for (const skill of [null, ...getCoachSkills()]) {
      const prompt = buildCoachSystemPrompt(
        'zh',
        skill && {
          ...skill,
          suggestedTools: skill.suggestedTools ?? [],
          activatedBy: 'user',
        },
      );
      expect(prompt).not.toContain('Confirm changes');
      expect(prompt).not.toContain('FitnessAssessmentCard');
    }
    expect(COACH_DELIVERY_SUMMARY_INSTRUCTION).not.toContain('Confirm changes');
    expect(COACH_DELIVERY_SUMMARY_INSTRUCTION).not.toContain(
      'FitnessAssessmentCard',
    );
  });

  it('routes conversational single-activity, weekly, and monthly reviews through chat-visible skills with personal-coach rules', () => {
    const perf = getCoachSkillByName('performance-review')!;
    expect(perf.whenToUse).toContain('Single-activity coaching review');
    expect(perf.suggestedTools).toEqual(
      expect.arrayContaining([
        'activity.byHashId',
        'activity.series',
        'training.readiness',
        'plan.schedule_view',
        'calendar.day_markers.list',
      ]),
    );
    expect(perf.prompt).toContain('Single-activity coaching review');
    expect(perf.prompt).toContain('first-person coaching verdict');

    const period = getCoachSkillByName('plan-week-review')!;
    expect(period.whenToUse).toContain('weekly or monthly');
    expect(period.suggestedTools).toEqual(
      expect.arrayContaining([
        'training.weekSummary',
        'training.aggregate',
        'compare.blocks',
        'plan.schedule_view',
        'pmc.range',
      ]),
    );
    expect(period.prompt).toContain('Monthly reviews');
    expect(period.prompt).toContain('first-person personal-coach voice');
  });

  it('cannot expand a fixed read-only task envelope by changing guidance', async () => {
    const tools = await getCoachTools({
      ctx: { session: { user: { id: 'athlete' } } } as never,
      scopeBySkill: false,
      candidateToolNames: ['training.readiness', 'plan.by_id'],
    });
    const switched = scopeToolsByActiveSkill(
      tools,
      getCoachSkillByName('workout-management'),
    );
    expect(switched.length).toBeGreaterThan(0);
    expect(switched.every((tool) => (tool.kind ?? 'read') === 'read')).toBe(
      true,
    );
    expect(switched.some((tool) => tool.name === 'coach_decision_apply')).toBe(
      false,
    );
  });

  it('keeps generic and active prompts within the existing size ceilings', () => {
    const clock = {
      timezone: 'Asia/Shanghai',
      athleteLocalToday: '2026-11-18',
      generatedAt: '2026-11-18T14:00:00Z',
    };
    const genericPrompt = buildCoachSystemPrompt('zh', null, clock, {
      publicReasoningSummary: true,
    });
    expect(genericPrompt.length).toBeLessThan(15_000);
    expect(genericPrompt).toContain('effectiveSince');
    expect(genericPrompt).toContain('Garmin/Intervals.icu/Strava');
    expect(genericPrompt).toContain('old=snapshot, new=current');
    for (const definition of getCoachSkills()) {
      const skill = getCoachSkillByName(definition.name);
      const prompt = buildCoachSystemPrompt('zh', skill, clock, {
        serverOwnedTask: definition.catalogVisible === false,
        publicReasoningSummary: true,
      });
      expect(prompt.length).toBeLessThan(20_000);
    }
  });
});

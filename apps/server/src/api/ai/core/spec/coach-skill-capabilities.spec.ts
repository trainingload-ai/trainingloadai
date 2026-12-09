import { describe, expect, it } from '@jest/globals';
import { buildCoachSystemPrompt } from '../coach.prompt';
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
    for (const skill of [null, ...listCoachSkillsForPrompt().map(({ name }) => getCoachSkillByName(name))]) {
      const prompt = buildCoachSystemPrompt('zh', skill);
      for (const removed of ['plan-day-review', 'plan-cycle-review', 'plan-start', 'SUPERSEDE', 'Saving and starting are separate']) {
        expect(prompt).not.toContain(removed);
      }
      expect(prompt).toContain('Tool records and confirmation cards do not replace this explanation');
    }
  });

  it('retains task-bound capabilities when resuming an existing historical schedule', async () => {
    const tools = await getCoachTools({
      ctx: {
        session: { user: { id: 'athlete' } }, calendarDrafts: {},
        planScheduling: { originalStartDate: '2026-12-14' },
      } as never,
      activeSkill: getCoachSkillByName('plan-builder'),
      candidateToolNames: ['plan.build_schedule', 'plan.suitability_assess', 'present_coach_plan_draft'],
    });
    expect(tools.map(({ name }) => name)).toEqual(expect.arrayContaining([
      'plan.build_schedule', 'plan.suitability_assess', 'present_coach_plan_draft',
    ]));
  });

  it('offers shared calendar writes instead of the historical planner in current-plan chat', async () => {
    const tools = await getCoachTools({
      ctx: { session: { user: { id: 'athlete' } }, calendarDrafts: {}, coachBranching: {} } as never,
      activeSkill: getCoachSkillByName('plan-builder'),
      candidateToolNames: ['plan.calendar_edit', 'plan.proposal_preview', 'plan.suitability_assess', 'plan.stage_phase', 'plan.build_schedule', 'present_coach_plan_draft', 'coach_decision_draft'],
    });
    expect(tools.map(({ name }) => name)).toEqual(['plan.calendar_edit']);
  });

  // Internal planning tools are task-bound closures, verified through the planner's real runtime tests.
  it.each(getCoachSkills().filter((skill) => skill.name !== 'plan-week-planner').map((skill) => [skill.name]))(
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
      'plan-week-planner',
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
    expect(getCoachSkillByName('workout-review')?.name).toBe('activity-review');
    expect(
      await skillActivateTool.execute({} as never, { name: 'workout-editor' }),
    ).toMatchObject({ activated: true, skill: { name: 'workout-management' } });
  });

  it('keeps switching discoverable in chat but omits it from fixed server tasks', () => {
    const skill = getCoachSkillByName('plan-followup');
    const chat = buildCoachSystemPrompt('en', skill);
    expect(chat).toContain('# Available skills');
    // The active skill has its own section; the switch list names the others.
    for (const entry of listCoachSkillsForPrompt()) {
      const listed = chat.includes(`\n- ${entry.name}: ${entry.description}`);
      expect(listed).toBe(entry.name !== 'plan-followup');
    }
    expect(chat).toContain('the active skill is plan-followup');
    expect(chat).toContain('# Active skill: plan-followup');
    const background = buildCoachSystemPrompt('en', skill, null, {
      serverOwnedTask: true,
    });
    expect(background).not.toContain('# Available skills');
    expect(background).not.toContain('# Workout operation decision guide');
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
    const rule = 'Generating upcoming courses always starts with skill.activate plan-builder';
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
      skill: { name: 'week-review' },
    });
    expect(activated.next).toContain('Continue the athlete');
    expect(activated).not.toHaveProperty('availableSkills');

    const repeated = await skillActivateTool.execute(
      { activeSkillName: 'week-review' } as never,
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

  it('keeps calendar edit rules as one headed section after the skill guidance', () => {
    for (const name of [
      'plan-followup',
      'plan-week-review',
      'workout-management',
    ]) {
      const prompt = buildCoachSystemPrompt('en', getCoachSkillByName(name));
      const active = prompt.indexOf(`# Active skill: ${name}`);
      const calendar = prompt.indexOf(
        '\n## Courses in the single current plan\n',
      );
      const operations = prompt.indexOf(
        '\n# Workout operation decision guide\n',
      );
      const replacement = prompt.indexOf(
        '\n# Prescription replacement contract\n',
      );
      expect(active).toBeGreaterThan(-1);
      expect(calendar).toBeGreaterThan(active);
      expect(operations).toBeGreaterThan(calendar);
      expect(replacement).toBeGreaterThan(operations);
      // Proposal-shape rules belong to the operation guide, not the section after it.
      expect(prompt.slice(operations, replacement)).toContain(
        'Produce one coherent proposal',
      );
      expect(prompt.slice(replacement)).not.toContain(
        'Produce one coherent proposal',
      );
    }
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
    expect(
      buildCoachSystemPrompt('zh', null, clock, {
        publicReasoningSummary: true,
      }).length,
    ).toBeLessThan(15_000);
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

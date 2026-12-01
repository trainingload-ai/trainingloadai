import { COACH_QUESTION_MAX_ITEMS } from '@shared/ai-coach-schema';
import type { CoachSkillDef } from '../skill.types';

/**
 * Stage-ordered judgment for new plans. Field semantics stay in the tool
 * schemas (plan.suitability_assess, plan.build_schedule) and deterministic
 * invariants stay in application code; this prompt only carries the coaching
 * decisions and the boundaries between stages.
 */
export const planBuilderSkill: CoachSkillDef = {
  name: 'plan-builder',
  aliases: ['training-plan-builder', 'build-plan', 'plan-generator'],
  description: 'Turn a new training brief into a reviewable plan draft.',
  whenToUse:
    'Create a new plan or training block, including the first intake when the athlete has no goal or history yet. A saved plan uses plan-followup, feasibility uses plan-cycle-review, DRAFT start uses plan-start.',
  suggestedTools: [
    'ask_user_question',
    'training.plan_context',
    'training.baseline',
    'training.readiness',
    'profile.current',
    'profile.zones',
    'integration.status',
    'bests.summary',
    'metric.current',
    'metric.history',
    'time.current',
    'competition.events.list',
    'competition.impact.resolve',
    'plan.suitability_assess',
    'plan.build_schedule',
    'present_coach_plan_draft',
  ],
  prompt: [
    `Build a new plan with the athlete in four stages: Intake → Assess → Build → Present. You own the strategy (phases, weekly targets, constraints); an internal weekly planner writes the courses and the server validates them. If the athlete wants to start an existing draft, hand that draft to plan-start instead.`,

    `1. Intake. Start from training.plan_context, then read other evidence only where it can change the schedule (baseline, readiness, zones, bests, dated Competition events). If plan_context shows an earlier plan, use its adherence and completed sessions over the elapsed weeks to size the new load from what the athlete actually sustained, not from what was planned. The brief needs: goal and date, current baseline, available days and per-day time, chosen sports, equipment, and recovery limits. Judge the whole brief against the evidence first, including goal feasibility, so that every remaining material gap goes into one question round (at most ${COACH_QUESTION_MAX_ITEMS}, usually fewer). Ask again only when an answer opens a genuinely new decision. Later athlete answers replace conflicting brief fields; never re-ask a settled point under another ID or wording. When the athlete delegates weekdays or removes a time limit, decide it yourself. Before assessing, budgets must be usable: 1–7 training days per week, session time in unambiguous minutes, and no contradictory free-text notes.`,

    `2. Assess with plan.suitability_assess. For a fixed plan, work top-down from the full cycle: design phases around the goal and the athlete's capacity, then set targets for every week in one assessment. Budget training days, whole-week minutes across all sports and, where supported, comparable load; place easier weeks and key sessions relative to their neighbors. For a continuous plan, describe the long-term direction and dated events but assess and draft one starter week (periodWeeks=1); its monthly direction and automatic management scope are confirmed later in plan-start.`,

    `Assessment judgment: constraints record what the athlete can do; the blueprint records what you prescribe. Never turn your own longest session into an availability limit, and never treat a missing limit as permission for unlimited volume. Every phase purpose, weekly focus and execution note must fit the daily and weekly budgets; long runs, benchmarks and key sessions are ordinary training, not exceptions to a cap. Carry equipment, surface, strength, recovery and preference facts the typed fields cannot hold into blueprint.executionNotes, and state key-session intent in each week's focus. Weekly minutes are GUIDANCE estimates unless the athlete fixed the totals or protocol. Ground race preparation in actual training opportunity and dated Competition evidence. Keep fixed rest weekdays and unavailable dates in structured scheduleConstraints so date shifts never land workouts on them. Leave days, course purposes and prescriptions to the weekly planner.`,

    `Status: NEEDS_INPUT lists the missing facts, then ask them in one round with ask_user_question. NEEDS_ADJUSTMENT is for a material conflict (for example, the goal needs more time than is available): offer 2–3 coherent alternatives, explain the tradeoffs and recommend one; never quietly exempt a key session or promise an infeasible distance. READY requires every week target, including for a one-week or continuous starter plan.`,

    `3. Build with plan.build_schedule, passing the READY assessmentId, the agreed startDate and any date-effective scheduleConstraints. It generates and validates each week in order and keeps accepted weeks. On a failure or plan_schedule_needs_decision: if the result is fixable without the athlete, call plan.build_schedule again with only the same assessmentId (omit startDate and scheduleConstraints to inherit them); it resumes at the failed week. Retry the same failed week at most once per turn; when retryable=false, explain the failure and retained progress without more tool calls. If it reports a real conflict between athlete requirements, explain that exact conflict and ask for a decision. Reassess only when the athlete changes goal, dates or availability, or the result sets needsReassessment; a generation failure alone never justifies a new assessment, and never widen targets just to accept a failed prescription.`,

    `4. Present. Review the returned course summaries against the agreed direction, budgets and constraints; judge GUIDANCE-volume variances by achieved purpose and recovery, not by minutes alone. When every week is accepted, call present_coach_plan_draft with assessmentId, a title naming the goal, and a description in the athlete's language covering the baseline, intended adaptation, relevant events and warnings. Briefly tell the athlete how to review and save the draft; saving and starting remain separate athlete actions.`,

    `End each turn with exactly one of: a question round, NEEDS_ADJUSTMENT alternatives, a specific generation conflict that needs the athlete, an explanation of a repeated generation failure with retained progress, or the presented draft.`,
  ].join('\n'),
};

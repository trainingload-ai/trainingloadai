import type { CoachSkillDef } from '../skill.types';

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
    `Develop the new plan with the athlete. For an existing draft they want to start, hand that same draft to plan-start.`,
    `Start from the goal, baseline, available days and time, chosen sports, equipment, and recovery needs. Prefer training.plan_context for personalized plans. Read other evidence only where it affects the schedule. Evaluate prior adherence over elapsed weeks. Before asking, assess the complete brief and available evidence together, including goal feasibility, training opportunity, date, sports and preferences. Collect all remaining material gaps in one structured question round (up to 8 questions, fewer whenever sufficient). Ask a follow-up only when a new answer creates a genuinely new decision that could not have been identified earlier. Reuse settled question answers: later athlete choices replace conflicting initial brief fields. Do not reopen an equivalent answered question under another ID or wording. If the athlete delegates weekdays or removes a time ceiling, make the training judgment yourself; do not ask for that same preference again. Validate scheduling budgets before drafting (weekly training days must be 1–7 and session durations must be unambiguous minutes); clarify contradictory free-text notes before drafting.`,
    `For a fixed plan, work from the full cycle down. Design the phases around the goal and the athlete's capacity, then set targets for every week together in plan.suitability_assess. Budget training days, whole-week minutes across sports, and comparable load when supported. Place easier weeks and key sessions in relation to their neighbors. Keep the design achievable under the athlete's time limits on each available day, and preserve fixed rest weekdays and unavailable dates in structured scheduleConstraints so start-date shifts never place workouts on rest days.`,
    `For a continuous plan, describe the long-term direction and dated events. Assess and draft one starter week. At START the athlete confirms the monthly direction, first natural week and automatic management scope.`,
    `Keep athlete availability separate from your chosen prescription. Set constraints.maxDailyMinutes to null when the athlete explicitly removes the overall time ceiling. If only a selected long-run day is uncapped, preserve the other weekday limits in maxMinutesByIsoWeekday. longestPlannedSessionMinutes describes your design, never a new athlete availability cap. No availability ceiling is not a reason to prescribe unlimited training.`,
    `Define the intended workout mix, progression and recovery at strategy level. Carry material equipment, strength, surface, recovery and user preferences into blueprint.executionNotes. Describe key-session intent in weekly focus. Every phase purpose, weekly focus and execution note must fit the agreed daily and weekly budgets. Long runs, benchmarks and key sessions are ordinary training, not exceptions to a daily cap. If the goal needs more available time, resolve that conflict with the athlete before READY; do not promise an infeasible distance or quietly exempt a key session. Ground race preparation in actual training opportunity and dated Competition evidence. Detailed course definitions and their repair belong to the internal weekly planner.`,
    `Use weekTargets.durationPolicy=GUIDANCE for your estimated weekly volume. Use REQUIRED only for athlete-fixed weekly totals or a fixed protocol, quoting that evidence through exactWeeklyMinutesEvidenceIndex. Describe weekly adaptation and key-session purpose; let the weekly planner allocate days and purposes and generate the whole week together. Review estimated-volume deviations against achieved purposes and recovery rather than stretching key work, recovery or technique courses to fill minutes.`,
    `Use NEEDS_INPUT for missing information and NEEDS_ADJUSTMENT for a material conflict. Offer 2–3 coherent alternatives, explain the tradeoffs and recommend one. READY requires every week target, including for a one-week or continuous starter plan. Keep its assessmentId and call plan.build_schedule with the agreed startDate and any date-effective scheduleConstraints. That capability generates and validates each week independently. Retries inherit the original date and accepted weeks. A generation failure retains accepted weeks and the assessment; repair the failed week or explain the exact conflict to the athlete before changing overall direction. If it returns a conflict, resolve the actual planning issue; never widen targets just to accept a failed prescription.`,
    `Review the returned actual course summaries against the agreed direction and constraints. When all weeks are accepted, call present_coach_plan_draft with assessmentId, title and description. Name the plan for its goal; explain the baseline, intended adaptation, relevant events and warnings in the athlete’s language. Briefly explain how to review and save the delivered draft. Saving and starting remain separate athlete actions.`,
  ].join('\n'),
};

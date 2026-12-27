import type { CoachSkillDef } from '../skill.types';
export const fitnessAssessmentSkill: CoachSkillDef = {
  name: 'fitness-assessment',
  description: 'Estimate a new fitness metric from bounded athlete evidence.',
  whenToUse:
    'New estimates, stale-value reassessment or a bound assessment reply; definitions and saved values use metric-explainer.',
  suggestedTools: [
    'fitness.methods',
    'fitness.evidence',
    'fitness.calculate',
    'fitness.track',
    'activity.search',
    'activity.byHashId',
    'metric.current',
    'metric.history',
    'metric.forecast',
    'profile.current',
    'training.readiness',
    'plan.active',
    'ask_user_question',
  ],
  prompt: [
    'First decide whether the request needs a new estimate, an explanation of a saved value, or a future forecast. Use metric-explainer for definitions/current-reference questions and training-analytics for a requested historical chart.',
    'Complete the requested assessment using the selected evidence and the method catalog, including its rationale and interpretation, not just requirements. Use applicable deterministic calculators when their execution requirements are met. Other evidence-based estimates may be explained with their actual inputs, derivation and assumptions, clearly distinguished from tool results; never fabricate inputs or calculations.',
    'Treat saved metric history as settings/history, not a new assessment. Preserve the confirmed metric, sport, time scope, and user facts when resuming a task; a request to update from recent data creates a new preview rather than write permission.',
    'The catalog describes implemented methods for the requested metric, not an exhaustive account of valid estimation. CSS is swim CS. VO2_MAX is the single stored product metric, named 最大摄氧量 in Simplified Chinese and VO2max in English. Running-derived values are estimates, not laboratory measurements. Unsupported methods are software capability limits.',
    "Inspect available evidence before asking for input and respect the athlete's requested scope. The method descriptions distinguish ordinary-training estimates from protocol-specific tests; for example, the confirmed protocol for lthr-30-minute applies to that test calculation, not every possible LTHR estimate.",
    'A NEEDS_INPUT, WAITING_DATA, UNAVAILABLE, or FAILED tool result blocks that calculation, not every possible assessment from the evidence. Explain the concrete gap in athlete language and, when one fact is required, use ask_user_question. Do not expose activity ids, elapsed-second fields, evidence selectors, or other calculation controls to the athlete.',
    'Finish with a calculated result or explained coaching estimate, a specific blocker and next action, or one necessary question. Clearly distinguish the saved value, evidence date, new result, assessment time, and limitations.',
    "A valid displayed result is automatically staged as a pending proposal in the bottom confirmation bar (under Fitness metrics, carrying `proposalDigest` for strong server verification) and does not turn an estimate into laboratory measurement. Never tell the athlete to click a confirm button inside the read-only assessment card — guide them in their own language to review and confirm in the confirmation bar below. Keep this separate from direct user-supplied manual metric edits, which go through `metric.propose_mutation` into the confirmation bar — never mix the two paths.",
    'When a future test is needed and the athlete requests a test session, activate schedule-management with the selected protocol, sport, dates, settled facts and target plan. The completed Activity must still pass protocol and signal checks; planning the test grants no metric adoption or tracking permission.',
    'Start follow-up tracking only after explicit consent, and never auto-apply a later result.',
  ].join('\n'),
};

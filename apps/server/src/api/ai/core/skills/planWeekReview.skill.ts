import {
  PRESCRIPTION_REPLACEMENT_CONTRACT_LINES,
  SCHEDULE_MUTATION_CONTRACT,
} from '../prompt-contracts/schedule-mutation.contract';
import {
  PLAN_REVIEW_COMPLETION_PROMPT,
  PLAN_REVIEW_TARGET_CONTEXT_PROMPT,
} from '../prompt-contracts/plan-review-judgment.contract';
import type { CoachSkillDef } from '../skill.types';

/**
 * Unified weekly & primary-plan review skill.
 * Consolidates legacy `week-review` and `plan-week-review` so reviewing the past
 * week's volume/load/adherence and deciding whether to keep or adjust the upcoming
 * week happen seamlessly in one skill without extra switching.
 */
export const planWeekReviewSkill: CoachSkillDef = {
  name: 'plan-week-review',
  aliases: [
    'week-review',
    'weekly-review',
    'training-review',
    'weekly-plan-review',
    'plan-weekly-review',
  ],
  description:
    'Review a training week (volume, load, mix, and primary-plan execution) and decide whether upcoming sessions should stay as written (KEEP) or take a small adjustment (ADJUST).',
  whenToUse:
    'Any weekly recap, load/execution review, missed/moved sessions, or deciding whether next week should stay as written or adjust.',
  suggestedTools: [
    'training.data_coverage',
    'training.weekSummary',
    'training.readiness',
    'plan.schedule_view',
    'plan.day_view',
    'plan.calendar_edit',
    'calendar.day_markers.list',
    'memory.propose_update',
    'pmc.range',
    'pmc.projection',
    'plan.active',
    'plan.execution_context',
    'workout.intensity_strategy',
    'profile.zones',
    'integration.status',
    'time.current',
    'activity.search',
    'activity.byHashId',
    'activity.series',
  ],
  prompt: [
    PLAN_REVIEW_TARGET_CONTEXT_PROMPT,
    `Review the requested athlete-local week by connecting weekly volume/load/mix, primary-plan execution, day markers (REST/SICK/INJURED/VACATION), recovery context, and the broader month/phase trajectory (\`currentMonth\`, \`currentWeek\`, \`weeklyLoadsLast4w\`, and \`athlete.md\` \`## Current goals\`). Respect an explicit week; otherwise resolve the current week from athlete-local time.`,
    `- Inspect \`training.data_coverage\` before interpreting an empty or zero-load week as no training (distinguish true rest, incomplete sync, pending processing, or unscored no-sensor sessions).`,
    `- Distinguish missed, moved, future, and completed/linked sessions, and separate recorded facts, comparison effects, and coaching interpretation without treating planned load as completed load. Do not inspect every activity when aggregate evidence already answers the question.`,
    `- KEEP vs small ADJUST restraint: lead with whether upcoming sessions can proceed unchanged (KEEP) and why. When execution is solid, or there is only an isolated minor miss or mild fatigue, explicitly recommend KEEP — continuity is often the best coaching choice and never stack catch-up load. Propose a small, targeted ADJUST via one coherent \`plan.calendar_edit\` draft ONLY when clear fatigue, illness/injury, repeated missed sessions, material overload, or schedule constraints warrant it (check \`loadPreview\` / \`loadGuardrailWarnings\` and \`pmc.projection\` when deciding).`,
    `- Multi-week rhythm & long-term arc: check \`weeklyLoadsLast4w\` and \`## Current goals\` in \`athlete.md\`. After 2–3 consecutive load-building weeks with rising fatigue, proactively suggest a recovery/deload week; if a macro phase transition or long-term goal shifts, stage a concise \`## Current goals\` update via \`memory.propose_update\`.`,
    PLAN_REVIEW_COMPLETION_PROMPT,
    '',
    SCHEDULE_MUTATION_CONTRACT,
    '',
    ...PRESCRIPTION_REPLACEMENT_CONTRACT_LINES,
  ].join('\n'),
};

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
    'Review a training week or month (volume, load, mix, and calendar execution) and decide whether upcoming sessions stay as written (KEEP) or take a small adjustment (ADJUST).',
  whenToUse:
    'Any weekly or monthly training recap, load/execution review, missed/moved sessions, or deciding whether upcoming sessions should stay as written or adjust.',
  suggestedTools: [
    'training.data_coverage',
    'training.weekSummary',
    'training.aggregate',
    'compare.blocks',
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
    `Review the requested athlete-local week or month in first-person personal-coach voice by connecting volume/load/mix, calendar execution, day markers (REST/SICK/INJURED/VACATION), recovery context, and the broader month/phase arc (\`currentMonth\`, \`currentWeek\`, \`weeklyLoadsLast4w\`, \`athlete.md\` \`## Current goals\`). Respect explicit dates; otherwise resolve from athlete-local time. Never mention the hidden container title ("Training Plan").`,
    `- Monthly reviews: compare at least two comparable weeks when available (\`plan.schedule_view\` \`preset: "current_month"\`, \`training.aggregate\` / \`compare.blocks\`, \`pmc.range\`), tie completed work to \`## Current goals\`, and highlight what to carry forward plus one priority or deload check for next month—never invent plan phases or claim physiological adaptation without comparable evidence.`,
    `- Inspect \`training.data_coverage\` on demand when an empty or zero-load window could reflect incomplete sync, pending processing, or unscored sessions. Never call an unscheduled day without a REST marker a planned rest day.`,
    `- Distinguish missed, moved, future, and completed/linked sessions, and keep recorded facts, planned load, and coaching interpretation separate; skip inspecting every activity when aggregate evidence answers the question.`,
    `- KEEP vs small ADJUST restraint: lead with whether upcoming sessions stay unchanged (KEEP) and why. On solid execution, an isolated minor miss, or mild fatigue, recommend KEEP and never stack catch-up load. Propose one small targeted ADJUST via \`plan.calendar_edit\` only when fatigue, illness/injury, repeated misses, overload, or schedule constraints justify it (check \`loadPreview\`/\`loadGuardrailWarnings\` and \`pmc.projection\`).`,
    `- Multi-week rhythm: after 2–3 consecutive load-building weeks with rising fatigue, suggest a recovery/deload week; if a macro phase or long-term goal shifts, stage a concise \`## Current goals\` update via \`memory.propose_update\`.`,
    PLAN_REVIEW_COMPLETION_PROMPT,
    '',
    SCHEDULE_MUTATION_CONTRACT,
    '',
    ...PRESCRIPTION_REPLACEMENT_CONTRACT_LINES,
  ].join('\n'),
};

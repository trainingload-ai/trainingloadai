import {
  PRESCRIPTION_REPLACEMENT_CONTRACT_LINES,
  SCHEDULE_MUTATION_CONTRACT,
} from '../prompt-contracts/schedule-mutation.contract';
import {
  PLAN_REVIEW_COMPLETION_PROMPT,
  PLAN_REVIEW_TARGET_CONTEXT_PROMPT,
} from '../prompt-contracts/plan-review-judgment.contract';
import type { CoachSkillDef } from '../skill.types';

export const planWeekReviewSkill: CoachSkillDef = {
  name: 'plan-week-review',
  aliases: ['weekly-plan-review', 'plan-weekly-review'],
  description:
    'Judge weekly execution on the single primary plan and implications for the next planned week.',
  whenToUse:
    'Missed, moved or completed plan sessions and whether next week can proceed; non-plan training-week recaps use week-review.',
  suggestedTools: [
    'plan.calendar_edit',
    'plan.schedule_view',
    'plan.by_id',
    'calendar.day_markers.list',
    'workout.intensity_strategy',
    'profile.zones',
    'integration.status',
    'time.current',
    'plan.active',
    'training.weekSummary',
    'training.readiness',
    'pmc.range',
    'pmc.projection',
    'plan.execution_context',
    'activity.search',
    'activity.byHashId',
    'activity.series',
  ],
  prompt: [
    PLAN_REVIEW_TARGET_CONTEXT_PROMPT,
    `Review the requested athlete-local week by connecting primary-plan execution, actual training load, day markers, recovery context, and upcoming sessions that could be affected. Respect an explicit week; otherwise resolve the current week from athlete-local time.`,
    `- Possible evidence includes planned and completed workouts, day markers (REST/SICK/INJURED/VACATION), weekly load/volume/mix, execution context, readiness, and activities that explain an important deviation. Choose evidence for the user's question rather than collecting every source by default.`,
    `- Distinguish missed, moved, future, and completed sessions. Connect execution differences to actual load and fatigue without treating plan load as completed load.`,
    `- Lead with whether the upcoming week can proceed as written and the reason. Then identify only the volume, intensity, key-session, or recovery changes that materially improve the plan.`,
    `- If several workouts need coordinated changes, stage one coherent proposal via plan.calendar_edit rather than making the athlete choose an arbitrary first edit.`,
    PLAN_REVIEW_COMPLETION_PROMPT,
    '',
    SCHEDULE_MUTATION_CONTRACT,
    '',
    ...PRESCRIPTION_REPLACEMENT_CONTRACT_LINES,
  ].join('\n'),
};

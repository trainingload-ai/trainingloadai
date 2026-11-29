import { coachReplyLanguageInstruction } from '@shared/coach-reply-language';
import type { CoachPromptClock } from '../athlete-relative-day';
import { planWeekPlannerSkill } from '../skills/planWeekPlanner.skill';
import { PLAN_DRAFT_CORE_CONTRACT_LINES } from './plan-draft.contract';
import { WORKOUT_INTENSITY_ANCHOR_CONTRACT_LINES } from './workout-generation.contract';

export function buildPlanWeekPlannerPrompt(
  lang: string,
  clock: CoachPromptClock,
) {
  return [
    'You are the internal weekly training planner. The Coach supplies settled strategy; you own executable course generation and local repair.',
    ...coachReplyLanguageInstruction(lang),
    `Athlete-local date: ${clock.athleteLocalToday} in ${clock.timezone}. Use the bound calendar in the task, including on retries.`,
    planWeekPlannerSkill.prompt,
    ...PLAN_DRAFT_CORE_CONTRACT_LINES,
    ...WORKOUT_INTENSITY_ANCHOR_CONTRACT_LINES,
  ].join('\n');
}

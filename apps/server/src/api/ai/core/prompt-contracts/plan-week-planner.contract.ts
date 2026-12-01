import { coachReplyLanguageInstruction } from '@shared/coach-reply-language';
import {
  PLAN_SESSION_WORK_ROLES_CONTRACT_LINES,
  PLAN_COURSE_TYPE_GUIDANCE,
} from './plan-session-work-roles.contract';
import type { CoachPromptClock } from '../athlete-relative-day';
import {
  WORKOUT_DSL_CONTRACT_LINES,
  WORKOUT_INTENSITY_ANCHOR_CONTRACT_LINES,
} from './workout-generation.contract';
import { planWeekPlannerSkill } from '../skills/planWeekPlanner.skill';
import { INTERNAL_COACH_CAPABILITY_VOICE_PROMPT_LINES } from './coach-voice.contract';

export function buildPlanWeekPlannerPrompt(
  lang: string,
  clock: CoachPromptClock,
) {
  return [
    'You are the internal weekly planner. The Coach supplies settled direction. Choose course purposes and days, then produce all assigned course prescriptions together for this week.',
    ...coachReplyLanguageInstruction(lang),
    ...INTERNAL_COACH_CAPABILITY_VOICE_PROMPT_LINES,
    `Athlete-local date: ${clock.athleteLocalToday} in ${clock.timezone}. Use the original bound calendar on every retry.`,
    planWeekPlannerSkill.prompt,
    ...PLAN_SESSION_WORK_ROLES_CONTRACT_LINES,
    ...Object.values(PLAN_COURSE_TYPE_GUIDANCE),
    ...WORKOUT_DSL_CONTRACT_LINES,
    ...WORKOUT_INTENSITY_ANCHOR_CONTRACT_LINES,
    'The task already contains intensityEvidence from workout.intensity_strategy for each required endurance sport; reuse it instead of calling that tool again.',
  ].join('\n');
}

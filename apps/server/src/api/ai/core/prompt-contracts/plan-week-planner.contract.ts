import { coachReplyLanguageInstruction } from '@shared/coach-reply-language';
import {
  PLAN_SESSION_WORK_ROLES_CONTRACT_LINES,
  PLAN_COURSE_TYPE_GUIDANCE,
} from './plan-session-work-roles.contract';
import type { CoachPromptClock } from '../athlete-relative-day';
import { coachCalendarWeekPromptLines } from '../athlete-relative-day';
import {
  WORKOUT_DSL_CONTRACT_LINES,
  WORKOUT_INTENSITY_ANCHOR_RULE_LINES,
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
    `Athlete-local date: ${clock.athleteLocalToday} in ${clock.timezone}.`,
    ...coachCalendarWeekPromptLines(clock),
    planWeekPlannerSkill.prompt,
    ...PLAN_SESSION_WORK_ROLES_CONTRACT_LINES,
    ...Object.values(PLAN_COURSE_TYPE_GUIDANCE),
    ...WORKOUT_DSL_CONTRACT_LINES,
    '- intensityEvidence in the task holds one mixed-purpose workout.intensity_strategy result per required endurance sport, including selectedZoneRanges and decisionRubric. Use it to choose zone, fixed or duration-only targets. Call workout.intensity_strategy again only when a course purpose needs a sport or anchor that result lacks; fetch profile.current, bests.summary or metric.current only when a fixed anchor still needs a concrete value.',
    ...WORKOUT_INTENSITY_ANCHOR_RULE_LINES,
  ].join('\n');
}

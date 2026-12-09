import { PLAN_CALENDAR_EDIT_CONTRACT } from '../prompt-contracts/plan-calendar-edit.contract';
import type { CoachSkillDef } from '../skill.types';

export const planFollowupSkill: CoachSkillDef = {
  name: 'plan-followup',
  aliases: ['plan_followup', 'followup-plan', 'training-plan-followup'],
  description:
    'Review, adjust, move, or add sessions on the athlete’s single permanently active training plan.',
  whenToUse:
    'Adjusting workouts, resolving overlapped template sessions, rescheduling dates, or checking upcoming schedule on the athlete’s single continuous plan.',
  suggestedTools: [
    'plan.calendar_edit',
    'plan.schedule_view',
    'plan.day_view',
    'plan.active',
    'plan.by_id',
    'time.current',
    'training.baseline',
    'profile.current',
    'profile.zones',
    'profile.zone_ranges',
    'metric.current',
    'training.readiness',
    'activity.search',
    'workout.intensity_strategy',
    'integration.status',
  ],
  prompt: [
    `Every athlete has one single permanently active training plan. Retrieve it via plan.active (or plan.by_id when a specific date range / full workout inventory is needed). Use includeAllWorkouts when the athlete asks about or wants to adjust an entire imported multi-week schedule.`,
    `- Default adjustment window: focus changes on today through the end of next ISO week (this week + next week). This is a default, not a date restriction: respect any explicit future date or longer range, including an entire imported schedule, using the same plan.calendar_edit workflow.`,
    `- Never overwrite or delete existing workouts unless the athlete explicitly asks to change, replace, or remove them. When adding new sessions, append without disturbing unrelated sessions.`,
    `- Read additional baseline, profile, metric, readiness or activity facts only when they can materially change the judgment or proposal. For prescription changes across one or more sessions, use the same shared calendar draft under the Workout operation decision guide.`,
    `Finish with a direct answer, a calendar preview plus coaching explanation, a committed receipt plus explanation, or one necessary question.`,
    '',
    PLAN_CALENDAR_EDIT_CONTRACT,
  ].join('\n'),
};

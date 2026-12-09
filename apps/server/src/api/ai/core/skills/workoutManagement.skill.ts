import { PLAN_CALENDAR_EDIT_CONTRACT } from '../prompt-contracts/plan-calendar-edit.contract';
import type { CoachSkillDef } from '../skill.types';

export const workoutManagementSkill: CoachSkillDef = {
  name: 'workout-management',
  aliases: ['workout-scheduling', 'workout-editor'],
  description:
    'Prepare a complete proposal to add or change concrete planned sessions.',
  whenToUse:
    'Add, move, edit, replace, postpone or remove sessions; an entire saved plan discussion starts with plan-followup.',
  suggestedTools: [
    'plan.calendar_edit',
    'time.current',
    'plan.active',
    'plan.by_id',
    'plan.schedule_view',
    'plan.day_view',
    'pmc.range',
    'training.readiness',
    'profile.zones',
    'workout.intensity_strategy',
    'integration.status',
    'ask_user_question',
  ],
  prompt: [
    `Use the Workout operation decision guide below to understand the requested result, choose decision-relevant evidence, and form one complete proposal.`,
    `Use the athlete's explicit date, workout type, and constraints as settled inputs unless a material conflict or safety issue changes the recommendation.`,
    `For all requested course additions, removals, prescription replacements or date changes, single or batch, use plan.calendar_edit in the same current plan; never use independent drafts or legacy workout decisions. The number of courses does not create another workflow.`,
    `When connected-device delivery matters, inspect integration.status directly and report any unsupported target as synchronization impact; keep the internally correct prescription intact.`,
    'Complete with the shared calendar preview and a concise explanation, one necessary question, or the committed receipt and explanation after actual confirmation. A course operation never creates, pauses or restarts a plan.',
    '',
    PLAN_CALENDAR_EDIT_CONTRACT,
  ].join('\n'),
};

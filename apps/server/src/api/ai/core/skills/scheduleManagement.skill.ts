import {
  PRESCRIPTION_REPLACEMENT_CONTRACT_LINES,
  SCHEDULE_MUTATION_CONTRACT,
} from '../prompt-contracts/schedule-mutation.contract';
import type { CoachSkillDef } from '../skill.types';

/**
 * Unified skill for inspecting, moving, editing, replacing, postponing,
 * deleting, or cancelling workouts on the athlete's single primary plan.
 * Merges legacy `plan-followup` and `workout-management` with full alias compatibility.
 */
export const scheduleManagementSkill: CoachSkillDef = {
  name: 'schedule-management',
  aliases: [
    'plan-followup',
    'plan_followup',
    'followup-plan',
    'training-plan-followup',
    'workout-management',
    'workout-scheduling',
    'workout-editor',
  ],
  description:
    'Review, move, edit, replace, postpone, delete, or cancel single or batch sessions on the athlete’s single permanently active training plan.',
  whenToUse:
    'Any adjustment to existing or pending workouts (move, edit prescription, postpone, delete, cancel draft item, resolve overlaps, or check upcoming schedule). For generating a fresh multi-day training block from scratch, use plan-builder.',
  suggestedTools: [
    'plan.calendar_edit',
    'plan.schedule_view',
    'plan.day_view',
    'plan.active',
    'plan.by_id',
    'calendar.day_markers.list',
    'calendar.day_markers.propose_update',
    'time.current',
    'training.baseline',
    'training.readiness',
    'pmc.range',
    'profile.current',
    'profile.zones',
    'profile.zone_ranges',
    'metric.current',
    'activity.search',
    'workout.intensity_strategy',
    'integration.status',
    'ask_user_question',
  ],
  prompt: [
    `Every athlete has one permanently active training plan. Start by reading plan.active and plan.schedule_view (covering affected dates, merging PUBLISHED workouts, pending draft items, dayMarkers, and competitions). Use plan.by_id with includeAllWorkouts only when the athlete explicitly asks to inspect or adjust an entire multi-week schedule.`,
    `- Default focus window is defaultPlanningWindow (today through the end of next calendar week), unless the athlete specifies explicit dates or a longer range.`,
    `- Treat pending draft items (PENDING_ADD) as first-class workouts: move or edit them in place with draftItemId via plan.calendar_edit; withdraw rejected items with CANCEL_DRAFT_ITEM.`,
    `- Never overwrite or delete unrelated published workouts or unrelated pending draft items unless explicitly asked. Respect immutable past, DONE, IN_PROGRESS, and activity-linked workouts and explain them clearly.`,
    `- Read additional baseline, profile, metric, readiness, or activity facts only when they can materially change the proposal. Finish with a concise coaching explanation, one necessary question, or guidance to click "Confirm changes" in the confirmation bar below.`,
    '',
    SCHEDULE_MUTATION_CONTRACT,
    '',
    ...PRESCRIPTION_REPLACEMENT_CONTRACT_LINES,
  ].join('\n'),
};

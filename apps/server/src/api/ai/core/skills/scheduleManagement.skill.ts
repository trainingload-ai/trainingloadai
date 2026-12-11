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
    'Move, edit, postpone, delete, cancel, or inspect existing/pending workouts. For generating a fresh block from scratch use plan-builder; for mixed edit+add in one request, stay in the current skill and batch all edits in one plan.calendar_edit call.',
  suggestedTools: [
    'plan.calendar_edit',
    'plan.schedule_view',
    'plan.day_view',
    'plan.active',
    'calendar.day_markers.list',
    'calendar.day_markers.propose_update',
    'memory.propose_update',
    'time.current',
    'training.baseline',
    'training.readiness',
    'pmc.range',
    'pmc.projection',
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
    `Every athlete has one permanently active training plan. Start by calling plan.schedule_view covering affected dates (which returns planId, draft.id/revision, merged PUBLISHED + pending draft items, dayMarkers, and competitions). For wider multi-week ranges, pass explicit from/to to plan.schedule_view.`,
    `- Default focus window is defaultPlanningWindow (today through the end of next calendar week), unless the athlete specifies explicit dates or a longer range.`,
    `- If the athlete asks to both edit/remove existing workouts AND add new workouts in the same turn, handle the mixed ADD/MOVE/UPDATE/DELETE batch directly in one plan.calendar_edit call without switching to plan-builder.`,
    `- Treat pending draft items (PENDING_ADD) as first-class workouts: move or edit them in place with draftItemId via plan.calendar_edit; withdraw rejected items with CANCEL_DRAFT_ITEM.`,
    `- Never overwrite or delete unrelated published workouts or unrelated pending draft items unless explicitly asked. Respect immutable past, DONE, IN_PROGRESS, and activity-linked workouts and explain them clearly.`,
    `- Read additional baseline, profile, metric, readiness, or activity facts only when they can materially change the proposal. Finish with a concise coaching explanation, one necessary question, or guidance to click "Confirm changes" in the confirmation bar below.`,
    '',
    SCHEDULE_MUTATION_CONTRACT,
    '',
    ...PRESCRIPTION_REPLACEMENT_CONTRACT_LINES,
  ].join('\n'),
};

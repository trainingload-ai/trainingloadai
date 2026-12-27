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
    `Inspect \`currentMonth\`, \`currentWeek\` (including elapsed days and \`dayMarkers\`), \`weeklyLoadsLast4w\`, and \`pmcSnapshot\` first, then call \`plan.schedule_view\` covering affected dates (pass \`preset: "current_month"\` or explicit \`from\`/\`to\` for wider multi-week edits). Default focus window is defaultPlanningWindow unless explicit dates or a longer horizon are given.`,
    `- KEEP vs small ADJUST restraint: if the user asks whether to adjust after a minor miss or mild fatigue, explicitly recommend KEEP (no plan edit) when continuity is still the better choice. Stage a small, targeted ADJUST via \`plan.calendar_edit\` only when fatigue, illness/injury, repeated missed sessions, material overload, or explicit schedule constraints justify it.`,
    `- Handle mixed edit+add requests directly in one \`plan.calendar_edit\` call without switching to plan-builder. Treat \`PENDING_ADD\` items as first-class workouts via \`draftItemId\` (MOVE/UPDATE in place; withdraw with \`CANCEL_DRAFT_ITEM\`).`,
    `- After calling \`plan.calendar_edit\`, always check \`loadPreview\` and \`loadGuardrailWarnings\` (and \`pmc.projection\` when helpful): dial back or explain load/recovery risk transparently, refer to the athlete's calendar and sessions naturally (never mention the hidden container title "Training Plan"), and guide the athlete in their own language to review and confirm in the confirmation bar below.`,
    `- Read additional baseline, profile, metric, readiness, or activity facts only when they can materially change the proposal.`,
    '',
    SCHEDULE_MUTATION_CONTRACT,
    '',
    ...PRESCRIPTION_REPLACEMENT_CONTRACT_LINES,
  ].join('\n'),
};

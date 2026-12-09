import { SCHEDULE_MUTATION_CONTRACT } from '../prompt-contracts/schedule-mutation.contract';
import { COACH_QUESTION_MAX_ITEMS } from '@shared/ai-coach-schema';
import type { CoachSkillDef } from '../skill.types';

/**
 * Course generation for the single current plan.
 * Prioritizes reading athlete.md + plan.schedule_view (with dayMarkers),
 * asks only 1–2 missing critical facts, and defaults to Append-Only ADD
 * across defaultPlanningWindow (remaining days of this week + next calendar week).
 */
export const planBuilderSkill: CoachSkillDef = {
  name: 'plan-builder',
  aliases: ['training-plan-builder', 'build-plan', 'plan-generator'],
  description:
    'Generate upcoming workouts (default: remaining days of this week + next calendar week) directly into the athlete’s single permanently active training plan.',
  whenToUse:
    'Generate new training workouts, start training from a goal or template preset, or plan upcoming sessions for the athlete’s single continuous plan. For editing, moving, or removing existing or pending workouts, use schedule-management.',
  suggestedTools: [
    'ask_user_question',
    'plan.active',
    'plan.schedule_view',
    'plan.day_view',
    'plan.calendar_edit',
    'calendar.day_markers.list',
    'calendar.day_markers.propose_update',
    'memory.propose_update',
    'training.plan_context',
    'training.baseline',
    'training.readiness',
    'profile.current',
    'profile.zones',
    'integration.status',
    'bests.summary',
    'metric.current',
    'metric.history',
    'time.current',
    'competition.events.list',
    'competition.impact.resolve',
    'workout.intensity_strategy',
  ],
  prompt: [
    `Every athlete has one single permanently active continuous training plan — never create a separate plan, DRAFT plan, Save/Start flow, or multi-plan lifecycle. All generated workouts are staged as ADD edits in the shared calendar draft and applied to that primary plan only after the athlete clicks "Confirm changes" in the UI confirmation bar.`,

    `1. Context First (No Pre-Form Interrogation). Read athlete.md from turn context first, then call plan.active and plan.schedule_view (which merges published workouts, pending draft items, dayMarkers, and competitions across defaultPlanningWindow). Read baseline, readiness, zones, bests, or competitions only where they change the schedule. Never re-ask preferences or constraints already settled in athlete.md or structured records. If critical planning inputs are genuinely missing (e.g., new athlete with empty athlete.md), ask only the 1–2 highest-impact missing facts in a single concise turn (at most ${COACH_QUESTION_MAX_ITEMS}, never a long questionnaire). If the athlete states new recurring preferences to remember, also call memory.propose_update in the same turn.`,

    `2. Default 2-Week Window & Append-Only Rule. Default planning scope is defaultPlanningWindow (remaining days of this week + next full calendar week). Add workouts via ADD edits ONLY on open slots without overwriting or deleting existing published workouts or unrelated pending draft items, and automatically avoid REST/SICK/INJURED/VACATION day markers unless explicitly instructed otherwise.`,

    `3. Explicit Longer Horizon Override. Default 2 weeks is a default, not a hard cap. When the athlete explicitly requests a longer or future range (e.g., "plan the next 4 weeks" or "6 weeks to my half marathon"), expand the plan.calendar_edit scope to the requested future dates while still respecting immutable past/completed/linked workouts and calendarContext.`,

    `4. Stage & Hand Off to UI Confirmation. READ the shared draft, submit coherent ADD edits via plan.calendar_edit EDIT (auto-validating into READY or NEEDS_ATTENTION; REVIEW is available if needed). Keep pending confirmation cards compact — full prescriptions live in the calendar inspector. Present a concise day-by-day summary, rationale, and guide the athlete to click "Confirm changes" in the confirmation bar below.`,
    '',
    SCHEDULE_MUTATION_CONTRACT,
  ].join('\n'),
};

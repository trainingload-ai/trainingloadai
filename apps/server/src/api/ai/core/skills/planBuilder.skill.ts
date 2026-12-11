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
    'Generate upcoming sessions for the single active plan. For edits/removals alone use schedule-management; for mixed edit+add in one request, stay in the current skill and batch all edits in one plan.calendar_edit call.',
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
    'pmc.range',
    'pmc.projection',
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

    `1. Context First (No Pre-Form Interrogation). Read athlete.md and currentMonth/currentWeek/pmcSnapshot/weeklyLoadsLast4w from turn context first, then call plan.schedule_view (which defaults to the full current calendar week through next week — or pass preset: "current_month" for full-month planning — returning planId, draft.id/revision, merged published + pending workouts with estimatedLoad, dayMarkers, and competitions). Check weekly load progression and PMC load capacity (use pmc.range / pmc.projection when deeper trend or 28-day outlook changes the plan) so weekly volume builds smoothly or schedules deliberate recovery weeks. Read baseline, readiness, zones, bests, or competitions only where they change the schedule. Never re-ask preferences or constraints already settled in athlete.md or structured records. If critical planning inputs are genuinely missing (e.g., new athlete with empty athlete.md), ask only the 1–2 highest-impact missing facts in a single concise turn (at most ${COACH_QUESTION_MAX_ITEMS}, never a long questionnaire). If the athlete states new recurring preferences to remember, also call memory.propose_update in the same turn.`,

    `2. Default 2-Week Window & Append-Only Rule. Default planning scope is defaultPlanningWindow (remaining days of this week + next full calendar week). Add workouts via ADD edits ONLY on open slots without overwriting or deleting existing published workouts or unrelated pending draft items, and automatically avoid REST/SICK/INJURED/VACATION day markers unless explicitly instructed otherwise.`,

    `3. Explicit Longer Horizon Override. Default 2 weeks is a default, not a hard cap. When the athlete explicitly requests a longer or future range (e.g., "plan the next 4 weeks" or "6 weeks to my half marathon"), expand the plan.calendar_edit scope to the requested future dates while still respecting immutable past/completed/linked workouts and calendarContext.`,

    `4. Stage Directly & Hand Off to UI Confirmation. Submit all edits (including mixed ADD/MOVE/UPDATE/DELETE in one request—no need to switch to schedule-management) in one plan.calendar_edit EDIT call (planId is optional and draft initializes automatically when omitted, or reuse draftId/revision from CURRENT_COURSE_CHANGES or plan.schedule_view; auto-validates into READY or NEEDS_ATTENTION). Keep pending confirmation cards compact — full prescriptions live in the calendar inspector. Present a concise day-by-day summary, rationale, and guide the athlete to click "Confirm changes" in the confirmation bar below.`,
    '',
    SCHEDULE_MUTATION_CONTRACT,
  ].join('\n'),
};

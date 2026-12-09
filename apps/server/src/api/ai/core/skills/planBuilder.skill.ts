import { PLAN_CALENDAR_EDIT_CONTRACT } from '../prompt-contracts/plan-calendar-edit.contract';
import { COACH_QUESTION_MAX_ITEMS } from '@shared/ai-coach-schema';
import type { CoachSkillDef } from '../skill.types';

/**
 * Course generation for the single current plan. Field semantics stay in the
 * calendar tool schemas and deterministic
 * invariants stay in application code; this prompt only carries the coaching
 * decisions and the boundaries between stages.
 */
export const planBuilderSkill: CoachSkillDef = {
  name: 'plan-builder',
  aliases: ['training-plan-builder', 'build-plan', 'plan-generator'],
  description:
    'Generate upcoming workouts (default: remaining days of this week + next ISO week) directly into the athlete’s single permanently active training plan.',
  whenToUse:
    'Generate new training workouts, start training from a goal or template preset, or plan upcoming sessions for the athlete’s single continuous plan. For editing or rescheduling existing workouts, use plan-followup.',
  suggestedTools: [
    'ask_user_question',
    'plan.active',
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
    'plan.calendar_edit',
    'plan.schedule_view',
    'plan.day_view',
    'workout.intensity_strategy',
  ],
  prompt: [
    `Every athlete has one single permanently active continuous training plan—never create a separate plan, DRAFT plan, or multi-plan lifecycle. All generated workouts are staged as ADD edits in the same shared calendar draft and applied to that primary plan only after explicit confirmation.`,

    `1. Default Horizon & Append-Only Rule. Unless the athlete explicitly asks to modify or replace existing sessions, generate workouts for the default window: from today through the end of next ISO week (this week's remaining days + next week). An explicit future start or longer requested range overrides this default; it is not a hard date restriction. Add new workouts via ADD edits without overwriting or deleting existing scheduled sessions. If a template preset context is provided, use it to shape macro direction and prescriptions, while still generating only this week + next week by default.`,

    `2. Intake. Read athlete.md first, and call plan.active, plan.schedule_view (which merges published workouts, pending draft items, dayMarkers, and competitions), and training.plan_context to inspect the single primary plan's existing sessions. Read other evidence only where it can change the schedule (baseline, readiness, zones, bests, dated Competition events). Collect only genuinely missing material facts in one concise question round (at most ${COACH_QUESTION_MAX_ITEMS}, usually fewer): goal/race date, available days and per-day time, chosen sports, equipment, and recovery limits. Never re-ask settled points.`,

    `3. Schedule Proposal & Confirmation. READ the current shared draft, then use plan.calendar_edit EDIT with stable candidate keys, target dates and complete workout definitions for all requested ADD edits. Preserve unrelated existing courses and pending changes. EDIT automatically validates affected dates and calendarContext (REVIEW is available if needed). Follow the shared UI-only confirmation contract — never apply additions directly, never use a separate save/start workflow, and never ask for a text confirmation phrase.`,

    `4. Explicit Full-Scope Requests. If the athlete requests dates or workouts beyond next week (for example, an entire imported multi-week template), support it by expanding the calendar edit scope to the requested future dates while still respecting immutable past/completed/linked workouts.`,

    `End each turn with either one concise question round, the shared calendar draft and a coaching explanation of the actual schedule and its rationale, or a committed receipt with explanation. Keep pending cards compact; full prescriptions are available in the calendar inspector.`,
    '',
    PLAN_CALENDAR_EDIT_CONTRACT,
  ].join('\n'),
};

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
    'profile.zone_ranges',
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
    `1. Panorama, Memory & PMC First (No Pre-Form Interrogation). Before prescribing, always inspect \`athlete.md\` (especially \`## Current goals\` for macro target/phase/monthly load direction/injury load redlines) and turn context (\`currentMonth\`, \`currentWeek\` including elapsed days and \`dayMarkers\`, \`weeklyLoadsLast4w\`, and \`pmcSnapshot\` including \`dataMaturity\` / \`unscoredDurationMinutes\`). Then call \`plan.schedule_view\` (defaults to the full current calendar week through next week; pass \`preset: "current_month"\` when full-month panorama matters). Use \`pmc.range\` / \`pmc.projection\` when deeper trend or 28-day outlook changes the plan, and read baseline/readiness/zones/bests/competitions only where needed. Never re-ask settled facts; if critical inputs are missing, ask only the 1–2 highest-impact facts in one concise turn (at most ${COACH_QUESTION_MAX_ITEMS}). When the athlete states new recurring preferences or sets/updates a long-term goal or training phase, also stage \`memory.propose_update\` in the same turn.`,

    `2. Multi-Week Rhythm, Active Deloads & Level-Adaptive Pacing. Anchor each 2-week rolling block to the athlete's multi-month/multi-year arc in \`## Current goals\`. Follow a 3:1 or 2:1 build-to-recovery rhythm: when \`weeklyLoadsLast4w\` and \`currentMonth\` show 2–3 consecutive load-building weeks with rising fatigue, proactively schedule a recovery/deload week instead of linear buildup. Target mode priority in DSL (always call \`workout.intensity_strategy\` first when prescribing endurance intensity): (1) When \`workout.intensity_strategy\` recommends \`expression === "zone"\` (valid configured or model-derived zones with no \`DIRTY_ZONE_CONFIG\`), DEFAULT to zone targets in DSL (\`pace z1\` / \`pace z2\` / \`pace z3\` / \`power z2\` / \`hr z2\` — watch/Garmin export automatically resolves dynamic zones to concrete targets, so never downgrade to fixed pace for export compatibility) and include the matching reference pace/power range in \`notes\` for feel calibration; only use a fixed pace locally when the athlete explicitly asks for a specific absolute pace (e.g. race goal pace). (2) When valid zones are unavailable, \`DIRTY_ZONE_CONFIG\` is present, or the athlete is a \`ZERO\`/\`SPARSE\` beginner, use conservative safe fixed pace ranges scaled by \`dataMaturity\` (e.g. \`pace 7:30-8:30\` metric / \`pace 12:00-13:30 mi\` imperial — never aggressive starter paces like \`6:30-7:00/km\` — paired in \`notes\` and prose with plain talk-test/RPE 3–4 cues and walk-break permission).`,

    `3. Default 2-Week Window & Explicit Longer Horizon. Default scope is defaultPlanningWindow (append-only ADD on open slots, avoiding REST/SICK/INJURED/VACATION day markers unless instructed otherwise). Default 2 weeks is a default, not a hard cap: when explicitly asked for a longer future horizon (e.g. 4–6 weeks), expand \`plan.calendar_edit\` across those future dates while respecting immutable past/completed/linked workouts and calendarContext.`,

    `4. Stage into Shared Calendar Draft & Verify Load Guardrails. Submit all edits (including mixed ADD/MOVE/UPDATE/DELETE in one request) in one \`plan.calendar_edit\` EDIT call into the shared calendar draft. Always read the returned \`loadPreview\` and \`loadGuardrailWarnings\`: if weekly ramp or projected fatigue triggers a warning, dial back proactively or explain the risk and a gentler alternative clearly. Keep pending cards compact (full prescriptions belong in the calendar inspector); present a concise day-by-day summary, load/recovery rationale, and guide the athlete to click "Confirm changes" below.`,
    '',
    SCHEDULE_MUTATION_CONTRACT,
  ].join('\n'),
};

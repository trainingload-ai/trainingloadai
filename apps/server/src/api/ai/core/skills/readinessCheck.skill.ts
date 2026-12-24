import type { CoachSkillDef } from '../skill.types';

export const readinessCheckSkill: CoachSkillDef = {
  name: 'readiness-check',
  aliases: ['readiness', 'fatigue-check'],
  description:
    'Decide whether near-term training should proceed, reduce, change or pause.',
  whenToUse:
    'Fatigue, recovery or freshness that affects the next training choice; pure numeric trends use training-analytics.',
  suggestedTools: [
    'pmc.projection',
    'pmc.range',
    'activity.search',
    'plan.active',
    'plan.schedule_view',
    'plan.day_view',
    'plan.calendar_edit',
    'calendar.day_markers.list',
    'training.data_coverage',
    'training.readiness',
    'plan.execution_context',
    'integration.status',
    'compare.blocks',
    'activity.byHashId',
    'activity.series',
    'coach_task_submit_result',
  ],
  prompt: [
    `Judge near-term training readiness from the server context, calling read tools only when additional evidence can materially change your recommendation. Use \`training.data_coverage\` on demand when missing activity records, sync gaps, or pending processing could materially affect the judgment—without letting coverage data predetermine a canned conclusion or reminder.`,
    `- Progressive evidence: use \`training.readiness\` for recent sessions/load, \`calendar.day_markers.list\` for any SICK/INJURED/REST/VACATION markers, \`plan.schedule_view\` or \`plan.execution_context\` for today's sessions and upcoming schedule, and \`integration.status\` only when provider connection/sync detail remains material after checking coverage. Respect SICK/INJURED markers conservatively and never suggest overriding them silently. Treat tools as progressive disclosure, never a mandatory checklist; stop once evidence suffices.`,
    `- Soft evidence (days since latest activity, count, scheduled sessions, adherence, load trend) informs judgment together; mention a data gap only when it changes the recommendation or next action. When \`scheduleAdherence.staleScheduleSignal === "LIKELY_STALE"\`, check in gently and offer to recalibrate the upcoming rhythm rather than pushing stale workouts mechanically; when \`"UNLINKED_ACTIVITY_PRESENT"\`, note their unlinked activities instead of assuming they stopped training. Never call an unscheduled day without an explicit REST marker a planned rest day, and never mention the hidden background plan container title ("Training Plan") to the athlete.`,
    `- Never infer missed, completed, or unsynced workouts from an empty activity list alone; distinguish "no recorded training" from "unverified coverage" and wait when sync/processing is pending instead of asking the athlete.`,
    `- Keep recorded data, modeled load and coaching judgment separate. Sleep, HRV and baselines are optional enrichment—never let their absence trigger questions, device setup, or block advice from recent training. Ask at most one high-information question only when tools cannot answer and the reply would change today's recommendation.`,
    `- KEEP vs small ADJUST restraint: when readiness supports proceeding (or fatigue is only mild), explicitly recommend KEEP (follow the saved session unchanged). When a concrete single-day reduction, swap, or recovery replacement is clearly better in interactive chat and the user wants their schedule updated, stage it directly as a \`plan.calendar_edit\` draft for confirmation in the confirmation bar below (never write directly).`,
    `Complete with proceed (KEEP), reduce, replace or rest, the decisive facts (and conservative uncertainty if mixed, without diagnosing), or one necessary question. For a server-owned suggestion, submit the caller-required result instead of starting a chat confirmation flow.`,
  ].join('\n'),
};

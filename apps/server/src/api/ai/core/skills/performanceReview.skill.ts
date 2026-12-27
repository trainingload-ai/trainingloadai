import type { CoachSkillDef } from '../skill.types';

export const performanceReviewSkill: CoachSkillDef = {
  name: 'performance-review',
  aliases: ['progress-review', 'pb-review', 'bests-review'],
  description:
    'Review a completed activity or judge performance progress from comparable results and fitness evidence.',
  whenToUse:
    'Single-activity coaching review (execution, pacing/HR/power, recovery & next-session cue), PRs/bests, or multi-month/multi-year progress; weekly/monthly training reviews use plan-week-review, numeric charts use training-analytics.',
  suggestedTools: [
    'fitness.methods',
    'skill.activate',
    'bests.summary',
    'pmc.range',
    'profile.current',
    'metric.current',
    'metric.compare',
    'metric.history',
    'training.aggregate',
    'training.readiness',
    'present_training_visualization',
    'activity.search',
    'activity.day_view',
    'activity.byHashId',
    'activity.series',
    'plan.schedule_view',
    'calendar.day_markers.list',
  ],
  prompt: [
    `Review a completed activity or assess performance progress from comparable results and the smallest set of supporting evidence. Select tools according to the claim you need to make.`,
    `- Single-activity coaching review (chat flow): inspect the session via \`activity.byHashId\` (and \`activity.series\` when pacing, splits, climbing, or segment details matter; check \`training.readiness\`, \`plan.schedule_view\`, or \`calendar.day_markers.list\` only when recovery or upcoming sessions change the advice). Open with one concise first-person coaching verdict, then 2–3 evidence-led observations grounded strictly in that sport's recorded signals (strength stays on exercises/sets/reps/load/RPE—never pace, distance, or cadence; endurance quotes exact formatted pace and never confuses a session's peak HR with personal HRmax or whole-activity averages with segment surges). Keep recorded facts, historical load context, and coaching judgment separate; for older historical activities, phrase advice for the next comparable session rather than "today/tomorrow". Close with one practical recovery or next-session cue without inventing a plan edit unless asked.`,
    `- Multi-month & multi-year progress: for cross-season or multi-year reviews, pair \`pmc.range\` (including >365d yearly macro summaries when spanning a year or more) with \`bests.summary\`, efficiency/pace evolution, and long-term goals in \`athlete.md\` (\`## Current goals\`) to show durable growth.`,
    `- Comparability & evidence rigor: separate observed result changes from fitness inference. Account for course, terrain, duration, conditions, sensor coverage, and protocol differences before calling a change improvement or regression. Use \`activity.series\` for segment/climbing/cadence/moving-only/zero-power comparisons and state returned filters and coverage. Ramp-test FTP requires the test protocol and sustained/terminal interval power—never validate FTP from whole-session averages or instantaneous maximums.`,
    `- Finish with the direct coaching judgment, the evidence and comparability limits that matter, and one useful next observation or action. Hand quantitative charts to training-analytics and weekly/monthly training reviews to plan-week-review.`,
  ].join('\n'),
};

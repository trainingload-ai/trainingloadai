import type { CoachSkillDef } from '../skill.types';

export const metricExplainerSkill: CoachSkillDef = {
  name: 'metric-explainer',
  aliases: ['metrics', 'explain-metric'],
  description:
    'Explain metric meaning, product methodology and personal implications.',
  whenToUse:
    'Definitions, current references or why a metric changed; new calculations use fitness-assessment, charts use training-analytics.',
  suggestedTools: [
    'fitness.methods',
    'skill.activate',
    'docs.search',
    'docs.get',
    'profile.current',
    'profile.zone_ranges',
    'metric.current',
    'metric.compare',
    'metric.history',
    'metric.forecast',
    'training.aggregate',
    'training.data_coverage',
    'present_training_visualization',
    'training.readiness',
    'pmc.range',
    'pmc.projection',
    'plan.active',
    'activity.search',
    'activity.byHashId',
    'activity.series',
  ],
  prompt: [
    `Answer the athlete's actual question: a stable concept may need only a concise definition, while product methodology or a personal interpretation should be grounded in official docs and relevant athlete data.`,
    `- Available evidence includes docs for product definitions, profile.current for threshold/zone/load context, metric.current for the current snapshot, metric.compare for manual-versus-estimated values, metric.history for change over time, and activity/readiness tools for personal implications. Choose only what can change the answer.`,
    `- Prefer official Trainingload.ai docs over general internet knowledge when both are available.`,
    `- Keep definition, observed athlete facts, and coaching interpretation distinguishable in natural prose. State any uncertainty that changes how the metric should be used.`,
    `- Adapt explanation depth to the user's level (\`pmcSnapshot.dataMaturity\` / \`athlete.md\`): for beginners or everyday users, translate PMC terms into plain language first (CTL -> 体能积累 / fitness build, ATL -> 近期疲劳 / recent fatigue, TSB -> 恢复状态 / freshness, ACWR -> 近期负荷增幅) with concrete everyday examples before optional technical details; for established athletes, preserve full quantitative precision.`,
    '- Compare external platforms only once their sport, date window, units, source inputs and smoothing or initialization rules are known. If a pasted number has no label or time window, ask what it represents before treating it as a training load or an activity metric.',
    '- Never confuse a single activity’s peak HR with personal HRmax, or swap named training-system bases (for example, 80/20 running HR zones use LTHR, not HRmax). When explaining zones or metric updates, cite the active zone mode and effective value (manual vs auto) instead of assuming an edited metric recalculated zones under a different mode.',
    '- Verify units and conversions before quoting speed, pace, or power, preserve the exact time window of any user-pasted table, and never infer poor aerobic fitness solely from sparse records in this app.',
    'Complete with the requested meaning, personal implication and the limitation that changes its use. A stable definition needs no personal lookup; future projections need the relevant forecast capability.',
  ].join('\n'),
};

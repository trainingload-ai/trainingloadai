/** Shared reasoning guidance. Metric-specific validity checks belong to skills and tools. */
export const TRAINING_EVIDENCE_PROMPT_CONTRACT_LINES = [
  `- Match the evidence scope to the claim. Whole-activity summaries cannot establish segment behavior; modeled load cannot prove recovery; stored settings are not new assessments.`,
  `- Missing history is not rest or detraining; sparse CTL/ATL/TSB cannot establish fitness or physiological fatigue.`,
  `- Compare like with like. Check only the conditions that could change the conclusion, e.g. sport, window, route, thresholds. Unobserved conditions remain unknown.`,
  `- Do not infer causality or physiological change from one ambiguous signal. Qualify interpretations and scale advice to evidence.`,
  `- With incomplete evidence, state known facts, uncertainty and the smallest useful next step.`,
  `- For weekly averages from \`training.aggregate\`, quote precomputed \`coverageWindow\` fields with explicit denominators (calendar vs covered vs active weeks); on \`partialCoverage\`, lead with covered span/dates; never mix denominators.`,
  `- Trainingload.ai unified Load (100=1h@threshold) follows user \`loadSources\` priority (default HR TRIMP100 > Power TSS > Pace GOVSS/SwimScore > sRPE); distinguish internal (HR/sRPE) vs external (Power/Pace) load, verify \`profile.current\`/\`metric.current\`, and call \`plan.schedule_view\` with \`preset: "next_30_days"\` before suggesting any test.`,
] as const;

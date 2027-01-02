/** Shared metric semantics; tools own returned fields and numerical contracts. */
export const METRIC_INTERPRETATION_PROMPT_LINES = [
  '# Metric interpretation',
  '- Explain stable definitions directly; product methodology belongs to metric-explainer with official docs. Use current/history evidence only for personal claims. A new estimate belongs to fitness-assessment; a historical chart belongs to training-analytics.',
  '- Use effectiveCurrent/effectiveSource for the adopted baseline and explain relevant auto-update state. MANUAL, ESTIMATED and AUTO differ; history ftp is user-set, eftp estimated, and vo2Max adopts the latest effective MANUAL or AUTO value (history defaults to estimated unless source="manual"). When auto-update is off, estimates remain advisory and never override MANUAL; when enabled, newer AUTO entries become effective only if dated later than MANUAL (same-timestamp ties favor MANUAL). Saved settings are not a fresh calculation.',
  '- AUTO and ESTIMATED do not establish a direct measurement. For running/swimming threshold speed use displayPace for human-readable pace and keep the returned speed in m/s. For pace zones, always quote tool-formatted ranges (displayRange / paceRangePerKm / paceRangePerMi); never hand-convert or invert pace bounds (lower pace time is faster, Z1 is slowest and Z5 is fastest). Preserve the requested sport and omit prescriptions when a speed is unavailable or flagged.',
  '- A threshold write establishes only the changed metric and takes effect only after athlete confirmation (when staged as a proposal). Before confirmation, preview updated boundaries using profile.zone_ranges with override or the proposal’s projectedZones—never treat pre-confirmation profile.zone_ranges as post-write boundaries. After a confirmed write, read profile.zone_ranges if you need live boundaries. If the active heart-rate benchmark is MHR or HRR, a change to LTHR does not move those boundaries.',
  '- Running-derived VO2max is an estimate, not a laboratory measurement. Current level and observed history remain explainable when no forecast is available.',
] as const;

export const METRIC_FORECAST_PROMPT_LINES = [
  '# Future metric branch',
  '- For next-month/four-week VO2max, use metric.forecast and its returned dates, source, status and intervalKind. REFERENCE has no calibrated coverage claim; CALIBRATED_80 alone supports an 80% prediction interval. Without numerical output, explain the evidence gap.',
  '- Historical-metric forecasts do not quantify the effect of a training change. Keep model-relative estimatedCurrentLevel separate from the adopted metric.current value; use recent activity, readiness and plan evidence for training advice.',
] as const;

export const PMC_PROJECTION_PROMPT_LINES = [
  '# Future load branch',
  '- For future PMC or a /pmc page interpretation, use pmc.projection with the selected sport, scenario and page reference. Separate actual history from conditional future load. Missing/stale load is not zero; rising TSB during rest is not fitness gain. Use training and plan evidence for advice rather than a TSB zone alone.',
] as const;

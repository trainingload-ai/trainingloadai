// Narrow read-only projections. Calendar queries belong to PlanQueryService.
export { accountZone } from '@/timezone/training-period';
export {
  findActivities,
  inspectActivity,
} from './activity/activity-evidence.query';
export { readProfileSections } from './user/profile-sections.query';
export {
  resolveEffectiveZonesForSport,
  type PreloadedZoneProfile,
  type ResolvedZoneBenchmarkSource,
  type ResolvedZoneBenchmarkUnit,
  type ResolvedZoneGroup,
  type ResolvedZoneLevel,
  type ResolvedZoneSource,
  type ResolvedZoneUnit,
  type SavedZoneSettingRow,
} from './user/resolved-zones.query';
export { readHealthSummary } from '@/health-data/health-summary.query';
export { resolveReviewPeriod } from '@/timezone/training-period';
export { analyzeIntervals } from './activity/interval-analysis';
export { compareActivities } from './activity/session-comparison';
export { readStrength } from './activity/strength-volume';
export {
  readFitnessTrack,
  readPersonalBests,
  readAnalysisSource,
} from './activity/training-analytics.query';
export {
  ATHLETE_CHANGE_DOMAINS,
  readAthleteChanges,
  type AthleteChangeDomain,
  type AthleteChangeItem,
  type AthleteChangeSummary,
  type AthleteChangeType,
  type ReadAthleteChangesOptions,
  type ReadAthleteChangesResult,
} from './athlete-changes.query';

export const ONBOARDING_TOTAL_STEPS = 3 as const;

export const ONBOARDING_INITIAL_SYNC_DAYS = 30 as const;

export type OnboardingStepNumber = 1 | 2 | 3;

export const ONBOARDING_STEP_NAMES = {
  1: 'data_source',
  2: 'profile',
  3: 'goal_and_finish',
} as const satisfies Record<OnboardingStepNumber, string>;

export type OnboardingStepName =
  (typeof ONBOARDING_STEP_NAMES)[OnboardingStepNumber];

export const ONBOARDING_STEP_SLUGS = {
  1: 'data-source',
  2: 'profile',
  3: 'goal',
} as const satisfies Record<OnboardingStepNumber, string>;

export type OnboardingStepSlug =
  (typeof ONBOARDING_STEP_SLUGS)[OnboardingStepNumber];

export const ONBOARDING_PROVIDERS = [
  'intervals_icu',
  'strava',
  'garmin',
  'garmin_china',
  'suunto',
  'wahoo',
] as const;

export type OnboardingProvider = (typeof ONBOARDING_PROVIDERS)[number];

export const ONBOARDING_ANALYTICS_PROVIDERS = [
  'intervals-icu',
  'strava',
  'garmin',
  'garmin-china',
  'suunto',
  'wahoo',
  'apple-health',
  'fit-upload',
] as const;

export type OnboardingAnalyticsProvider =
  (typeof ONBOARDING_ANALYTICS_PROVIDERS)[number];

export const ONBOARDING_SOURCE_MODES = [
  'provider',
  'file_upload',
  'apple_health',
  'none',
] as const;

export type OnboardingSourceMode = (typeof ONBOARDING_SOURCE_MODES)[number];

export const ONBOARDING_PREFILL_SOURCES = [
  'intervals-icu',
  'apple-health',
  'strava',
  'wahoo',
  'fit-inspect',
  'none',
] as const;

export type OnboardingPrefillSource =
  (typeof ONBOARDING_PREFILL_SOURCES)[number];

export const ONBOARDING_EXPERIENCE_LEVELS = [
  'beginner',
  'intermediate',
  'experienced',
] as const;

export type OnboardingExperienceLevel =
  (typeof ONBOARDING_EXPERIENCE_LEVELS)[number];

export const ONBOARDING_PRIMARY_GOALS = [
  'fat_loss',
  'endurance_pace',
  'upcoming_race',
  'strength_muscle',
  'health_recovery',
] as const;

export type OnboardingPrimaryGoal = (typeof ONBOARDING_PRIMARY_GOALS)[number];

export const ONBOARDING_CONSTRAINT_TAGS = [
  'knee_discomfort',
  'lower_back',
  'achilles_ankle',
  'shoulder_discomfort',
  'busy_work_schedule',
  'travel_frequent',
  'indoor_only',
  'no_gym_access',
] as const;

export type OnboardingConstraintTag =
  (typeof ONBOARDING_CONSTRAINT_TAGS)[number];

export type OnboardingTargetRaceSportType =
  | 'RUN'
  | 'CYCLING'
  | 'SWIM'
  | 'TRIATHLON'
  | 'OTHER';

export type OnboardingTargetRaceGoalType =
  | 'FINISH'
  | 'TARGET_TIME'
  | 'PERSONAL_BEST'
  | 'EXPERIENCE'
  | 'TRAINING_RACE';

export interface OnboardingTargetRaceInput {
  title: string;
  sportType: OnboardingTargetRaceSportType;
  startDate: string;
  distanceMeters?: number | null;
  goalType?: OnboardingTargetRaceGoalType;
  targetTimeSeconds?: number | null;
}

export interface OnboardingGoalContextInput {
  experienceLevel?: OnboardingExperienceLevel;
  primaryGoals?: OnboardingPrimaryGoal[];
  weeklyTrainingDays?: number;
  constraints?: OnboardingConstraintTag[];
  freeTextNote?: string;
  targetRace?: OnboardingTargetRaceInput | null;
}

export interface CompleteOnboardingRequest {
  isNewUser: false;
  onboardingSourceMode?: OnboardingSourceMode;
  goalContext?: OnboardingGoalContextInput;
}

export interface OnboardingMemorySeedResult {
  applied: boolean;
  addedLineCount: number;
  documentVersion?: number;
}

export interface OnboardingGiftSummary {
  granted: boolean;
  reason?: string;
  plan?: string;
  accessDays?: number;
  bonusCredits?: number;
  expiresAt?: string;
}

export interface CompleteOnboardingResponse {
  isNewUser: false;
  onboardingGift?: OnboardingGiftSummary;
  memorySeeded?: OnboardingMemorySeedResult;
  createdCompetitionEventId?: string | null;
}

const ANALYTICS_PROVIDER_MAP: Record<string, OnboardingAnalyticsProvider> = {
  intervals_icu: 'intervals-icu',
  'intervals-icu': 'intervals-icu',
  strava: 'strava',
  garmin: 'garmin',
  garmin_china: 'garmin-china',
  'garmin-china': 'garmin-china',
  'garmin-cn': 'garmin-china',
  suunto: 'suunto',
  wahoo: 'wahoo',
  apple_health: 'apple-health',
  'apple-health': 'apple-health',
  fit_upload: 'fit-upload',
  'fit-upload': 'fit-upload',
  file_upload: 'fit-upload',
};

/** Normalize any provider key (snake_case or kebab-case) into canonical analytics kebab-case. */
export function normalizeOnboardingAnalyticsProvider(
  raw: string | null | undefined,
): OnboardingAnalyticsProvider | undefined {
  if (!raw) return undefined;
  const normalized = raw.trim().toLowerCase();
  return ANALYTICS_PROVIDER_MAP[normalized];
}

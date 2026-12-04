export type SleepRole = "MAIN" | "NAP" | "UNKNOWN";
export type SleepSourceRole = "MAIN" | "NAP" | "NON_NAP" | "UNSPECIFIED";

export type SleepClassification = {
  ruleVersion: "1.2";
  role: SleepRole;
  reason: string;
  conflict: boolean;
  sourceRoles: Array<{ sourceId: string; role: SleepSourceRole }>;
  selectedSourceId: string;
  sourceValueDifference?: { resolved: boolean };
  selectionReason:
    | "EXISTING_ADOPTION"
    | "QUALITY_AND_PRIORITY"
    | "SAME_LINEAGE_COMPOSITION";
  selectedSourceRevision: string;
  sourceRevisions: Array<{ sourceId: string; revision: string }>;
  inputRevision: string;
  limitations: string[];
  anchor: { eligible: boolean; reason: string };
  history: {
    dates: string[];
    cutDate: string | null;
    enabled: boolean;
    midpointHour: number | null;
    iqrHours: number | null;
    reason: string;
    evidence: Array<{ id: string; date: string; revision: string }>;
  };
  groupId?: string;
  referenceIds: string[];
  referenceRevisions: Array<{ id: string; revision: string }>;
  separation?: "OBSERVED_AWAKE" | "ACTIVITY_SUPPORTED" | "LONG_GAP_INFERRED";
};

export type ClassifiedSleepSession = {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  timezone: string | null;
  provider: string;
  sourceIds: string[];
  elapsedSeconds: number;
  asleepSeconds: number | null;
  confirmedAsleepSeconds: number | null;
  score: number | null;
  sourceStatus: string | null;
  classification: SleepClassification;
  segments: Array<{
    startTime: string;
    endTime: string;
    stage: string;
    durationSeconds: number;
  }>;
};

export type SleepDaySummary = {
  date: string;
  totalAsleepSeconds: number;
  mainAsleepSeconds: number;
  napAsleepSeconds: number;
  unknownAsleepSeconds: number;
  unquantifiedSessionCount: number;
  conflictCount: number;
  stageSeconds?: Partial<Record<"awake" | "core" | "deep" | "rem", number>>;
};

export type SleepWindowResponse = {
  ruleVersion: "1.2";
  sessions: ClassifiedSleepSession[];
  days: SleepDaySummary[];
};

/** Versioned adapter metadata shared by ingestion and the pure sleep classifier. */
export const SLEEP_METADATA = {
  ROLE_EVIDENCE: "sleepRoleEvidence",
  USER_ROLE: "userSleepRole",
  IDENTITY: "sleepIdentity",
  LINEAGE: "measurementLineage",
  DEVICE_ID: "deviceId",
  QUALITY_RANK: "qualityRank",
  TRUNCATED: "truncated",
  SEVERE_MISSING: "severeMissing",
  IDENTITY_CONFLICT: "identityConflict",
  SLEEP_ONLY: "sleepOnly",
  OFF_WRIST: "offWrist",
  OBSERVATION_CONTRACT: "sleepObservationContract",
} as const;

export const SLEEP_REASON = {
  EXPLICIT_MAIN: "EXPLICIT_MAIN",
  INDEPENDENT_COLD_START: "INDEPENDENT_COLD_START",
  QUALITY_OR_IDENTITY_LIMITED: "QUALITY_OR_IDENTITY_LIMITED",
  INDEPENDENT_ANCHOR_REQUIREMENTS_NOT_MET:
    "INDEPENDENT_ANCHOR_REQUIREMENTS_NOT_MET",
  INSUFFICIENT_NEW_REGIME_ANCHORS: "INSUFFICIENT_NEW_REGIME_ANCHORS",
  AMBIGUOUS_CIRCULAR_MEDIAN: "AMBIGUOUS_CIRCULAR_MEDIAN",
  UNSTABLE_SLEEP_TIMING: "UNSTABLE_SLEEP_TIMING",
  OFFSETS_NOT_COMPARABLE: "OFFSETS_NOT_COMPARABLE",
  STABLE_HISTORY: "STABLE_HISTORY",
  CURRENT_OFFSET_CHANGED: "CURRENT_OFFSET_CHANGED",
  IN_PROGRESS: "IN_PROGRESS",
  ROLE_CONFLICT: "ROLE_CONFLICT",
  USER_CORRECTION: "USER_CORRECTION",
  UPSTREAM_ROLE: "UPSTREAM_ROLE",
  INSUFFICIENT_EVIDENCE: "INSUFFICIENT_EVIDENCE",
  HISTORICAL_SPLIT_MAIN: "HISTORICAL_SPLIT_MAIN",
  HISTORICAL_MIDPOINT: "HISTORICAL_MIDPOINT",
  COLD_START_DOMINANT: "COLD_START_DOMINANT",
  NAP_DURATION_OR_QUALITY_NOT_MET: "NAP_DURATION_OR_QUALITY_NOT_MET",
  OVERLAPS_MAIN_SLEEP: "OVERLAPS_MAIN_SLEEP",
  OVERLAPS_HABITUAL_WINDOW: "OVERLAPS_HABITUAL_WINDOW",
  NO_MAIN_REFERENCE_WITHIN_24H: "NO_MAIN_REFERENCE_WITHIN_24H",
  SLEEP_IDENTITY_UNCERTAIN: "SLEEP_IDENTITY_UNCERTAIN",
  INSUFFICIENT_SEPARATION_EVIDENCE: "INSUFFICIENT_SEPARATION_EVIDENCE",
  INFERRED_SUPPLEMENTAL_SLEEP: "INFERRED_SUPPLEMENTAL_SLEEP",
} as const;

export const SLEEP_LIMITATION = {
  SESSION_IN_PROGRESS: "SESSION_IN_PROGRESS",
  SOURCE_VALUE_DIFFERENCE: "SOURCE_VALUE_DIFFERENCE",
  ACTUAL_SLEEP_UNAVAILABLE: "ACTUAL_SLEEP_UNAVAILABLE",
  SOURCE_QUALITY_LIMITED: "SOURCE_QUALITY_LIMITED",
  TIMEZONE_UNAVAILABLE: "TIMEZONE_UNAVAILABLE",
  OVERLAPPING_IDENTITY_UNRESOLVED: "OVERLAPPING_IDENTITY_UNRESOLVED",
  SOURCE_ROLE_CONTRACT_UNVERIFIED: "SOURCE_ROLE_CONTRACT_UNVERIFIED",
} as const;

export const SLEEP_SEPARATION = {
  OBSERVED_AWAKE: "OBSERVED_AWAKE",
  ACTIVITY_SUPPORTED: "ACTIVITY_SUPPORTED",
  LONG_GAP_INFERRED: "LONG_GAP_INFERRED",
} as const;

export const SLEEP_SELECTION = {
  SAME_LINEAGE_COMPOSITION: "SAME_LINEAGE_COMPOSITION",
  EXISTING_ADOPTION: "EXISTING_ADOPTION",
  QUALITY_AND_PRIORITY: "QUALITY_AND_PRIORITY",
} as const;

export const SLEEP_IDENTITY = {
  FRAGMENT: "FRAGMENT",
  CONTINUOUS_OBSERVATION: "CONTINUOUS_OBSERVATION",
} as const;

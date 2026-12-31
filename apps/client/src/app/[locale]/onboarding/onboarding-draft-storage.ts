import type {
  OnboardingConstraintTag,
  OnboardingExperienceLevel,
  OnboardingPrimaryGoal,
  OnboardingSourceMode,
  OnboardingTargetRaceInput,
} from "@shared/onboarding-contract";

export type OnboardingDraftV2 = {
  sourceMode?: OnboardingSourceMode;
  connectedProviders?: string[];
  hasUploadedImport?: boolean;
  uploadedFileCount?: number;
  experienceLevel?: OnboardingExperienceLevel;
  primaryGoals?: OnboardingPrimaryGoal[];
  weeklyTrainingDays?: number;
  constraints?: OnboardingConstraintTag[];
  freeTextNote?: string;
  targetRace?: (Partial<OnboardingTargetRaceInput> & {
    distanceKm?: string;
    targetTime?: string;
  }) | null;
};

export type OnboardingHomeHandoff = {
  completedAt: string;
  sourceMode: OnboardingSourceMode;
  connectedProviders: string[];
  uploadedFileCount: number;
  experienceLevel?: OnboardingExperienceLevel;
  primaryGoals?: OnboardingPrimaryGoal[];
  weeklyTrainingDays?: number;
  dismissedConnectBanner?: boolean;
  dismissedSyncBanner?: boolean;
};

const DRAFT_PREFIX = "trainingload.onboarding.draft.v2:";
const HANDOFF_PREFIX = "trainingload.onboarding.handoff.v1:";
const HANDOFF_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function draftKey(userId: string) {
  return `${DRAFT_PREFIX}${userId}`;
}

function handoffKey(userId: string) {
  return `${HANDOFF_PREFIX}${userId}`;
}

export function readOnboardingDraft(
  userId: string | null | undefined,
): OnboardingDraftV2 | null {
  if (typeof window === "undefined" || !userId?.trim()) return null;
  try {
    const raw = window.sessionStorage.getItem(draftKey(userId.trim()));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed as OnboardingDraftV2;
  } catch {
    return null;
  }
}

export function writeOnboardingDraft(
  userId: string | null | undefined,
  draft: OnboardingDraftV2,
): void {
  if (typeof window === "undefined" || !userId?.trim()) return;
  try {
    window.sessionStorage.setItem(draftKey(userId.trim()), JSON.stringify(draft));
  } catch {
    // Ignore storage quota/privacy mode errors.
  }
}

export function clearOnboardingDraft(userId: string | null | undefined): void {
  if (typeof window === "undefined" || !userId?.trim()) return;
  try {
    window.sessionStorage.removeItem(draftKey(userId.trim()));
  } catch {
    // Ignore storage errors.
  }
}

export function readOnboardingHomeHandoff(
  userId: string | null | undefined,
): OnboardingHomeHandoff | null {
  if (typeof window === "undefined" || !userId?.trim()) return null;
  try {
    const raw = window.localStorage.getItem(handoffKey(userId.trim()));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OnboardingHomeHandoff>;
    if (!parsed || typeof parsed !== "object" || !parsed.completedAt) {
      return null;
    }
    const ageMs = Date.now() - Date.parse(parsed.completedAt);
    if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs > HANDOFF_TTL_MS) {
      window.localStorage.removeItem(handoffKey(userId.trim()));
      return null;
    }
    return {
      completedAt: parsed.completedAt,
      sourceMode: parsed.sourceMode ?? "none",
      connectedProviders: Array.isArray(parsed.connectedProviders)
        ? parsed.connectedProviders.filter((p): p is string => typeof p === "string")
        : [],
      uploadedFileCount:
        typeof parsed.uploadedFileCount === "number" ? parsed.uploadedFileCount : 0,
      experienceLevel: parsed.experienceLevel,
      primaryGoals: Array.isArray(parsed.primaryGoals) ? parsed.primaryGoals : undefined,
      weeklyTrainingDays:
        typeof parsed.weeklyTrainingDays === "number"
          ? parsed.weeklyTrainingDays
          : undefined,
      dismissedConnectBanner: parsed.dismissedConnectBanner === true,
      dismissedSyncBanner: parsed.dismissedSyncBanner === true,
    };
  } catch {
    return null;
  }
}

export function writeOnboardingHomeHandoff(
  userId: string | null | undefined,
  handoff: OnboardingHomeHandoff,
): void {
  if (typeof window === "undefined" || !userId?.trim()) return;
  try {
    window.localStorage.setItem(handoffKey(userId.trim()), JSON.stringify(handoff));
  } catch {
    // Ignore storage errors.
  }
}

export function updateOnboardingHomeHandoff(
  userId: string | null | undefined,
  patch: Partial<OnboardingHomeHandoff>,
): void {
  const existing = readOnboardingHomeHandoff(userId);
  if (!existing) return;
  writeOnboardingHomeHandoff(userId, { ...existing, ...patch });
}

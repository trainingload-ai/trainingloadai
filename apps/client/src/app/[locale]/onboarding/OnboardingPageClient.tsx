"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Loading03Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ONBOARDING_STEP_NAMES,
  ONBOARDING_TOTAL_STEPS,
  normalizeOnboardingAnalyticsProvider,
  type OnboardingGoalContextInput,
  type OnboardingPrimaryGoal,
  type OnboardingSourceMode,
  type OnboardingStepNumber,
  type OnboardingTargetRaceInput,
} from "@shared/onboarding-contract";
import { useRouter } from "@/i18n/navigation";
import { useViewerSession } from "@/public-demo/use-viewer-session";
import { SportType as ApiSportType } from "@/api/activities";
import { track } from "@/lib/analytics";
import {
  BodyMetricTypes,
  getUserSettings,
  USER_SETTINGS_QUERY_GC_TIME_MS,
  USER_SETTINGS_QUERY_STALE_TIME_MS,
  replaceUserBodyMetrics,
  replaceUserFitnessMetricManualHistory,
  updateUserProfile,
} from "@/api/settings";
import { useChangeIsNewUser, useIsNewUser } from "@/api/use-user";
import {
  useAiDataConsent,
  useUpdateAiDataConsent,
  type AiDataConsentStatus,
} from "@/api/ai-data-consent";
import {
  isSelfHostRuntime,
  useRuntimeCapabilities,
} from "@/api/runtime-capabilities";
import { useUserProfile } from "@/hooks/useUserProfile";
import { queryKeys } from "@/lib/query-keys";
import { invalidateActivityDerivedCaches } from "@/lib/query-invalidation";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { TopBar } from "@/components/TopBar";
import { Button } from "@/components/ui/button";
import type { PreferredSport } from "@/app/[locale]/(main)/_home/components/new-user-dialog-model";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import { getOnboardingNextPathFromLocation } from "@/lib/auth-callback";
import {
  clearPendingThirdPartyOAuthState,
  clearThirdPartyOAuthResult,
  parseThirdPartyOAuthResult,
  resolveEffectiveThirdPartyOAuthProvider,
} from "@/lib/third-party-oauth-result";
import { resolveThirdPartyOAuthErrorMessage } from "@deployment/provider-presentation";
import { subscribeOAuthPopupCompletion } from "@/lib/oauth-popup";
import type { SelfHostAiConfigurationResult } from "@/app/[locale]/(main)/settings/component/SelfHostAiSettings";
import { OnboardingCompletionExtension } from "@deployment/managed-ui";
import {
  OnboardingProfileStep,
  type OnboardingUnitSystem,
} from "./OnboardingProfileStep";
import {
  OnboardingGoalStep,
  type OnboardingTargetRaceDraft,
} from "./OnboardingGoalStep";
import {
  clearOnboardingDraft,
  readOnboardingDraft,
  writeOnboardingDraft,
  writeOnboardingHomeHandoff,
} from "./onboarding-draft-storage";
import {
  ONBOARDING_CONNECTED_QUERY_PARAM,
  readOnboardingStepFromLocation,
  replaceOnboardingStepUrl,
} from "./onboarding-oauth-return";

const OnboardingImportStep = dynamic(
  () =>
    import("./OnboardingImportStep").then(
      (module) => module.OnboardingImportStep,
    ),
  {
    ssr: false,
    loading: () => (
      <section
        aria-busy="true"
        className="rounded-surface bg-card p-5 shadow-card sm:p-8"
      >
        <div className="h-6 w-48 animate-pulse rounded bg-muted" />
        <div className="mt-3 h-4 w-72 max-w-full animate-pulse rounded bg-muted" />
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <div className="h-52 animate-pulse rounded-surface bg-muted/50" />
          <div className="h-52 animate-pulse rounded-surface bg-muted/50" />
        </div>
      </section>
    ),
  },
);

const KILOGRAMS_PER_POUND = 0.45359237;
const CENTIMETERS_PER_INCH = 2.54;
const VALID_PREFERRED_SPORTS = new Set<PreferredSport>([
  "RUN",
  "CYCLING",
  "SWIM",
  "STRENGTH",
]);

function getOnboardingStepProperties(step: OnboardingStepNumber) {
  return {
    step_name: ONBOARDING_STEP_NAMES[step],
    step_number: step,
    total_steps: ONBOARDING_TOTAL_STEPS,
  };
}

function getLocalTodayDateString(tz?: string) {
  const now = new Date();
  if (tz?.trim()) {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: tz.trim(),
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(now);
      const y = parts.find((part) => part.type === "year")?.value;
      const m = parts.find((part) => part.type === "month")?.value;
      const d = parts.find((part) => part.type === "day")?.value;
      if (y && m && d) return `${y}-${m}-${d}`;
    } catch {
      // Fallback to UTC below.
    }
  }
  return now.toISOString().slice(0, 10);
}

function defaultTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone?.trim() || "";
  } catch {
    return "";
  }
}

function safeNumber(value: string) {
  const normalized = value.trim();
  if (!normalized) return undefined;
  const numeric = Number(normalized);
  return Number.isFinite(numeric) ? numeric : undefined;
}

function formatIntegerInput(value: number | null | undefined) {
  return value != null && Number.isFinite(value)
    ? String(Math.round(value))
    : "";
}

function birthMonthToDate(month: string) {
  return `${month}-01`;
}

function birthMonthToAge(month: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(month.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const mon = Number(match[2]);
  if (mon < 1 || mon > 12) return null;
  const now = new Date();
  let age = now.getFullYear() - year;
  if (now.getMonth() + 1 < mon) age -= 1;
  return age;
}

function parseTargetTimeSeconds(raw: string): number | null | "invalid" {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(":").map((part) => Number(part));
  if (parts.some((n) => !Number.isInteger(n) || n < 0)) return "invalid";
  if (parts.length === 2) {
    const [mm, ss] = parts;
    if (ss >= 60) return "invalid";
    const total = mm * 60 + ss;
    return total > 0 ? total : "invalid";
  }
  if (parts.length === 3) {
    const [hh, mm, ss] = parts;
    if (mm >= 60 || ss >= 60) return "invalid";
    const total = hh * 3600 + mm * 60 + ss;
    return total > 0 ? total : "invalid";
  }
  return "invalid";
}

export function resolveOnboardingUnitSystem(
  savedValue: string | null | undefined,
): OnboardingUnitSystem {
  if (savedValue === "metric" || savedValue === "imperial") {
    return savedValue;
  }
  if (typeof navigator === "undefined") return "metric";
  const cleaned = (navigator.language || "").split("@")[0] ?? "";
  const region = cleaned.split(/[-_]/)[1]?.toUpperCase();
  return region === "US" || region === "LR" || region === "MM"
    ? "imperial"
    : "metric";
}

function TopProgress({
  currentStep,
  t,
}: {
  currentStep: OnboardingStepNumber;
  t: ReturnType<typeof useTranslations>;
}) {
  const steps: OnboardingStepNumber[] = [1, 2, 3];
  const progressLabel = t("v2.progressLabel", {
    current: currentStep,
    total: ONBOARDING_TOTAL_STEPS,
  });

  return (
    <nav aria-label={progressLabel} className="w-full">
      <progress
        value={currentStep}
        max={ONBOARDING_TOTAL_STEPS}
        aria-label={progressLabel}
        className="sr-only"
      />
      <ol className="grid grid-cols-3 gap-2">
        {steps.map((num) => {
          const isCurrent = num === currentStep;
          const isDone = num < currentStep;
          const isActive = num <= currentStep;
          return (
            <li
              key={num}
              aria-current={isCurrent ? "step" : undefined}
              className="min-w-0"
            >
              <div
                aria-hidden="true"
                className={cn(
                  "h-1 w-full rounded-full transition-colors",
                  isActive ? "bg-brand" : "bg-track",
                )}
              />
              <div
                className={cn(
                  "mt-2 flex items-center gap-1 text-caption",
                  isCurrent
                    ? "font-medium text-foreground"
                    : isDone
                      ? "text-muted-foreground"
                      : "text-muted-foreground/60",
                )}
              >
                {isDone ? (
                  <HugeIcon
                    icon={Tick02Icon}
                    className="size-3 shrink-0 text-brand-text"
                    aria-hidden="true"
                  />
                ) : null}
                <span className="truncate">
                  {t(`v2.stepLabels.${ONBOARDING_STEP_NAMES[num]}`)}
                </span>
              </div>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function OnboardingPageClient() {
  const t = useTranslations("OnboardingPage");
  const aiConsentT = useTranslations("AiDataConsent");
  const thirdPartyT = useTranslations("ThirdPartyConnections");
  const locale = useLocale();
  const router = useRouter();
  const queryClient = useQueryClient();
  const session = useViewerSession();
  const userId = session.data?.user?.id ?? null;

  useSetPageTitle(t("intro.title"));

  const isNewUserQuery = useIsNewUser();
  const changeIsNewUser = useChangeIsNewUser(false);
  const runtimeCapabilities = useRuntimeCapabilities();
  const isSelfHost = isSelfHostRuntime(runtimeCapabilities.data);
  const selfHostAiEnabled =
    runtimeCapabilities.data?.capabilities?.ai?.state === "enabled";
  const aiConsent = useAiDataConsent({ enabled: !isSelfHost });
  const updateAiConsent = useUpdateAiDataConsent();
  const { updateSetting } = useStore();

  const [step, setStep] = useState<OnboardingStepNumber>(() =>
    readOnboardingStepFromLocation(),
  );
  const [isSaving, setIsSaving] = useState(false);
  const [isSelfHostAiSaving, setIsSelfHostAiSaving] = useState(false);
  const [sourceMode, setSourceMode] = useState<OnboardingSourceMode>("none");
  const [connectedProviders, setConnectedProviders] = useState<string[]>([]);
  const [hasUploadedImport, setHasUploadedImport] = useState(false);
  const [uploadedFileCount, setUploadedFileCount] = useState(0);

  // Step 2 profile state
  const [preferredSports, setPreferredSports] = useState<PreferredSport[]>([
    "RUN",
  ]);
  const [unitSystem, setUnitSystem] = useState<OnboardingUnitSystem>(() =>
    resolveOnboardingUnitSystem(undefined),
  );
  const [timezone, setTimezone] = useState(defaultTimezone);
  const [birthMonth, setBirthMonth] = useState("");
  const [height, setHeight] = useState("");
  const [weight, setWeight] = useState("");
  const [maxHR, setMaxHR] = useState("");
  const [restHR, setRestHR] = useState("");
  const [runFtp, setRunFtp] = useState("");
  const [cyclingFtp, setCyclingFtp] = useState("");
  const [prefillAppliedCount, setPrefillAppliedCount] = useState(0);

  // Step 3 goal & context state
  const [primaryGoals, setPrimaryGoals] = useState<OnboardingPrimaryGoal[]>([]);
  const [freeTextNote, setFreeTextNote] = useState("");
  const [targetRace, setTargetRace] = useState<OnboardingTargetRaceDraft>({
    title: "",
    sportType: "RUN",
    startDate: "",
    distanceKm: "",
    targetTime: "",
  });
  const [completionPayload, setCompletionPayload] = useState<
    unknown | undefined
  >(undefined);

  const hasCompletedInSessionRef = useRef(false);
  const startedTrackedRef = useRef(false);
  const prefillTrackedRef = useRef(false);
  const lastPrefillSignatureRef = useRef<string>("");
  const oauthHandledRef = useRef(false);
  const draftLoadedForUserRef = useRef<string | null>(null);
  const aiConsentInFlightRef = useRef(false);
  const dirtyFieldsRef = useRef({
    preferredSports: false,
    unitSystem: false,
    birthMonth: false,
    height: false,
    weight: false,
    maxHR: false,
    restHR: false,
    runFtp: false,
    cyclingFtp: false,
  });

  const onboardingActive =
    isNewUserQuery.isSuccess && isNewUserQuery.data === true;

  const { data: profile } = useUserProfile(undefined, onboardingActive);
  const { data: runProfile } = useUserProfile(
    ApiSportType.RUN,
    onboardingActive,
  );
  const { data: cyclingProfile } = useUserProfile(
    ApiSportType.CYCLING,
    onboardingActive,
  );
  const settingsQuery = useQuery({
    queryKey: queryKeys.user.settings(),
    queryFn: getUserSettings,
    staleTime: USER_SETTINGS_QUERY_STALE_TIME_MS,
    gcTime: USER_SETTINGS_QUERY_GC_TIME_MS,
    enabled: onboardingActive,
  });

  // Redirect existing (already onboarded) users immediately.
  useEffect(() => {
    if (
      isNewUserQuery.isSuccess &&
      isNewUserQuery.data === false &&
      !hasCompletedInSessionRef.current &&
      completionPayload === undefined
    ) {
      router.replace(getOnboardingNextPathFromLocation() ?? "/");
    }
  }, [completionPayload, isNewUserQuery.data, isNewUserQuery.isSuccess, router]);

  // Track onboarding_started once.
  useEffect(() => {
    if (!onboardingActive || startedTrackedRef.current) return;
    startedTrackedRef.current = true;
    track("onboarding_started", { total_steps: ONBOARDING_TOTAL_STEPS });
  }, [onboardingActive]);

  // Track step views & move focus to step heading for keyboard/screen reader users.
  useEffect(() => {
    if (!onboardingActive) return;
    track("onboarding_step_viewed", getOnboardingStepProperties(step));
    if (step === 3 && !isSelfHost && aiConsent.data) {
      track("ai_consent_step_viewed", {
        source: "ONBOARDING",
        version: aiConsent.data.version,
        provider: aiConsent.data.provider ?? undefined,
      });
    }
    const heading = document.querySelector<HTMLElement>(
      "[data-onboarding-step-heading]",
    );
    heading?.focus({ preventScroll: true });
  }, [aiConsent.data, isSelfHost, onboardingActive, step]);

  // Hydrate per-userId sessionStorage draft once on load.
  const [hydratedDraftUserId, setHydratedDraftUserId] = useState<string | null>(
    null,
  );
  const step2SaveInFlightRef = useRef(false);
  const completeInFlightRef = useRef(false);

  useEffect(() => {
    if (!userId || draftLoadedForUserRef.current === userId) return;
    draftLoadedForUserRef.current = userId;
    const saved = readOnboardingDraft(userId);
    if (saved) {
      if (saved.sourceMode) setSourceMode(saved.sourceMode);
      if (Array.isArray(saved.connectedProviders)) {
        setConnectedProviders((prev) =>
          Array.from(new Set([...prev, ...saved.connectedProviders!])),
        );
      }
      if (saved.hasUploadedImport) setHasUploadedImport(true);
      if (typeof saved.uploadedFileCount === "number") {
        setUploadedFileCount(saved.uploadedFileCount);
      }
      if (Array.isArray(saved.primaryGoals)) setPrimaryGoals(saved.primaryGoals);
      if (typeof saved.freeTextNote === "string") {
        setFreeTextNote(saved.freeTextNote);
      }
      if (saved.targetRace) {
        setTargetRace((prev) => ({
          ...prev,
          title: saved.targetRace?.title ?? prev.title,
          sportType: saved.targetRace?.sportType ?? prev.sportType,
          startDate: saved.targetRace?.startDate ?? prev.startDate,
          distanceKm: saved.targetRace?.distanceKm ?? prev.distanceKm,
          targetTime: saved.targetRace?.targetTime ?? prev.targetTime,
        }));
      }
    }
    setHydratedDraftUserId(userId);
  }, [userId]);

  // Persist per-userId draft to sessionStorage only after hydration commits.
  useEffect(() => {
    if (
      !userId ||
      hydratedDraftUserId !== userId ||
      hasCompletedInSessionRef.current
    ) {
      return;
    }
    writeOnboardingDraft(userId, {
      sourceMode,
      connectedProviders,
      hasUploadedImport,
      uploadedFileCount,
      primaryGoals,
      freeTextNote,
      targetRace:
        targetRace.title ||
        targetRace.startDate ||
        targetRace.distanceKm ||
        targetRace.targetTime
          ? {
              title: targetRace.title,
              sportType: targetRace.sportType,
              startDate: targetRace.startDate,
              distanceKm: targetRace.distanceKm,
              targetTime: targetRace.targetTime,
            }
          : null,
    });
  }, [
    connectedProviders,
    freeTextNote,
    hasUploadedImport,
    hydratedDraftUserId,
    primaryGoals,
    sourceMode,
    targetRace.distanceKm,
    targetRace.sportType,
    targetRace.startDate,
    targetRace.targetTime,
    targetRace.title,
    uploadedFileCount,
    userId,
  ]);

  const goToStep = useCallback((nextStep: OnboardingStepNumber) => {
    setStep(nextStep);
    replaceOnboardingStepUrl(nextStep);
  }, []);

  const formatOAuthProviderDisplayName = useCallback(
    (rawProvider: string) =>
      rawProvider === "intervals_icu"
        ? "Intervals.icu"
        : rawProvider === "garmin_china"
          ? thirdPartyT("garmin.regions.china.name")
          : rawProvider.charAt(0).toUpperCase() + rawProvider.slice(1),
    [thirdPartyT],
  );

  const invalidateAfterProviderConnect = useCallback(() => {
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.root.userProfile }),
      queryClient.invalidateQueries({ queryKey: queryKeys.user.settings() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.me.accounts() }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.account.intervalsIcu(),
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.account.externalProvider("strava"),
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.account.externalProvider("garmin"),
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.account.externalProvider("suunto"),
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.account.externalProvider("wahoo"),
      }),
    ]);
  }, [queryClient]);

  const showOAuthErrorToast = useCallback(
    (rawProvider: string, reason: string | null | undefined) => {
      const displayName = formatOAuthProviderDisplayName(rawProvider);
      const message = resolveThirdPartyOAuthErrorMessage({
        provider: rawProvider,
        providerName: displayName,
        reason,
        t: thirdPartyT,
      });
      toast.error(message || t("step5.error"));
    },
    [formatOAuthProviderDisplayName, t, thirdPartyT],
  );

  // Desktop OAuth popup completion listener: updates Step 1 connection status
  // and prefill queries in place with zero page navigation flicker.
  useEffect(() => {
    return subscribeOAuthPopupCompletion(
      (message) => {
        const rawProvider = message.provider;
        const analyticsProvider =
          normalizeOnboardingAnalyticsProvider(rawProvider) ?? rawProvider;
        if (message.status === "connected" && rawProvider) {
          setConnectedProviders((prev) =>
            Array.from(new Set([...prev, rawProvider])),
          );
          setSourceMode("provider");
          track("onboarding_provider_connection_succeeded", {
            provider: analyticsProvider,
          });
          toast.success(
            t("v2.oauthConnectedToast", {
              provider: formatOAuthProviderDisplayName(rawProvider),
            }),
          );
          invalidateAfterProviderConnect();
        } else if (message.status === "error") {
          clearPendingThirdPartyOAuthState(rawProvider);
          if (
            message.reason?.trim().toLowerCase() ===
            "training_connection_setup_failed"
          ) {
            invalidateAfterProviderConnect();
          }
          track("onboarding_provider_connection_failed", {
            provider: analyticsProvider,
          });
          showOAuthErrorToast(rawProvider, message.reason);
        }
      },
      { expectedSource: ["onboarding", "account-fallback"] },
    );
  }, [
    formatOAuthProviderDisplayName,
    invalidateAfterProviderConnect,
    showOAuthErrorToast,
    t,
  ]);

  // Top-level same-tab OAuth callback handler (mobile & blocked-popup fallback):
  // lands cleanly on Step 2 on success, bounces to Step 1 with clear error toast on error.
  useEffect(() => {
    if (typeof window === "undefined" || oauthHandledRef.current) return;
    const url = new URL(window.location.href);
    const oauthResult = parseThirdPartyOAuthResult(url.search);
    const connectedParam = url.searchParams.get(
      ONBOARDING_CONNECTED_QUERY_PARAM,
    );
    if (!oauthResult && !connectedParam) return;
    oauthHandledRef.current = true;

    const rawProvider = resolveEffectiveThirdPartyOAuthProvider(
      oauthResult?.provider,
      connectedParam,
    );
    const analyticsProvider =
      normalizeOnboardingAnalyticsProvider(rawProvider) ?? rawProvider;
    const status = oauthResult?.status ?? "connected";

    if (status === "connected" && rawProvider) {
      setConnectedProviders((prev) =>
        Array.from(new Set([...prev, rawProvider])),
      );
      setSourceMode("provider");
      track("onboarding_provider_connection_succeeded", {
        provider: analyticsProvider,
      });
      toast.success(
        t("v2.oauthConnectedToast", {
          provider: formatOAuthProviderDisplayName(rawProvider),
        }),
      );
      invalidateAfterProviderConnect();
      setStep(2);
      url.searchParams.set("step", "profile");
    } else if (oauthResult?.status === "error") {
      clearPendingThirdPartyOAuthState(rawProvider);
      if (
        oauthResult.reason?.trim().toLowerCase() ===
        "training_connection_setup_failed"
      ) {
        invalidateAfterProviderConnect();
      }
      track("onboarding_provider_connection_failed", {
        provider: analyticsProvider,
      });
      showOAuthErrorToast(rawProvider, oauthResult.reason);
      setStep(1);
      url.searchParams.set("step", "data-source");
    }

    clearThirdPartyOAuthResult(url);
    url.searchParams.delete(ONBOARDING_CONNECTED_QUERY_PARAM);
    window.history.replaceState(window.history.state, "", url.toString());
  }, [
    formatOAuthProviderDisplayName,
    invalidateAfterProviderConnect,
    showOAuthErrorToast,
    t,
  ]);

  // Progressive auto-prefill for untouched Step 2 fields from backend profile/settings.
  useEffect(() => {
    const signature = JSON.stringify({
      unit: settingsQuery.data?.UNIT_SYSTEM ?? null,
      tz: profile?.timezone ?? null,
      sports: profile?.preferredSports ?? null,
      birth: profile?.birthDate ?? null,
      weight: profile?.weight ?? null,
      height: profile?.height ?? null,
      maxHr: profile?.maxHeartRate ?? null,
      restHr: profile?.restingHeartRate ?? null,
      runFtp: runProfile?.ftp ?? null,
      cyclingFtp: cyclingProfile?.ftp ?? null,
      displayUnit: unitSystem,
    });
    if (lastPrefillSignatureRef.current === signature) return;
    lastPrefillSignatureRef.current = signature;

    const dirty = dirtyFieldsRef.current;
    let filledCount = 0;

    if (!dirty.unitSystem && settingsQuery.data?.UNIT_SYSTEM) {
      const nextUnit = resolveOnboardingUnitSystem(
        settingsQuery.data.UNIT_SYSTEM,
      );
      setUnitSystem(nextUnit);
      filledCount += 1;
    }

    if (profile) {
      if (profile.timezone) {
        setTimezone(profile.timezone);
      }
      if (
        !dirty.preferredSports &&
        Array.isArray(profile.preferredSports) &&
        profile.preferredSports.length > 0
      ) {
        const valid = profile.preferredSports.filter((s): s is PreferredSport =>
          VALID_PREFERRED_SPORTS.has(s as PreferredSport),
        );
        if (valid.length > 0) {
          setPreferredSports(valid);
          filledCount += 1;
        }
      }
      if (!dirty.birthMonth && profile.birthDate) {
        const match = /^(\d{4}-\d{2})/.exec(String(profile.birthDate));
        if (match) {
          setBirthMonth(match[1]);
          filledCount += 1;
        }
      }
      if (!dirty.weight && profile.weight != null) {
        const displayWeight =
          unitSystem === "imperial"
            ? Number((profile.weight / KILOGRAMS_PER_POUND).toFixed(1))
            : Number(profile.weight.toFixed(1));
        setWeight(String(displayWeight));
        filledCount += 1;
      }
      if (!dirty.height && profile.height != null) {
        const displayHeight =
          unitSystem === "imperial"
            ? Number((profile.height / CENTIMETERS_PER_INCH).toFixed(1))
            : Number(profile.height.toFixed(1));
        setHeight(String(displayHeight));
        filledCount += 1;
      }
      if (!dirty.maxHR && profile.maxHeartRate != null) {
        setMaxHR(formatIntegerInput(profile.maxHeartRate));
        filledCount += 1;
      }
      if (!dirty.restHR && profile.restingHeartRate != null) {
        setRestHR(formatIntegerInput(profile.restingHeartRate));
        filledCount += 1;
      }
    }

    if (!dirty.runFtp && runProfile?.ftp != null) {
      setRunFtp(formatIntegerInput(runProfile.ftp));
      filledCount += 1;
    }
    if (!dirty.cyclingFtp && cyclingProfile?.ftp != null) {
      setCyclingFtp(formatIntegerInput(cyclingProfile.ftp));
      filledCount += 1;
    }

    if (filledCount > 0) {
      setPrefillAppliedCount(filledCount);
      if (!prefillTrackedRef.current && connectedProviders.length > 0) {
        prefillTrackedRef.current = true;
        const primaryProvider =
          normalizeOnboardingAnalyticsProvider(connectedProviders[0]) ?? "none";
        track("onboarding_prefill_applied", {
          prefill_source: primaryProvider,
          field_count: filledCount,
        });
      }
    }
  }, [
    connectedProviders,
    cyclingProfile,
    profile,
    runProfile,
    settingsQuery.data,
    unitSystem,
  ]);

  const handleConnectionStatusChange = useCallback(
    (connected: boolean, providers?: string[]) => {
      if (providers && providers.length > 0) {
        setConnectedProviders((prev) => {
          const next = Array.from(new Set([...prev, ...providers]));
          if (
            next.length === prev.length &&
            next.every((item, idx) => item === prev[idx])
          ) {
            return prev;
          }
          return next;
        });
      }
      if (connected) {
        setSourceMode("provider");
      }
    },
    [],
  );

  const handleUploaded = useCallback(() => {
    setHasUploadedImport(true);
    setUploadedFileCount((count) => count + 1);
    setSourceMode((current) =>
      current === "provider" ? "provider" : "file_upload",
    );
    track("onboarding_import_uploaded", {
      ...getOnboardingStepProperties(step),
      source: "file_upload",
    });
    void invalidateActivityDerivedCaches(queryClient);
    toast.success(t("v2.step1.uploadQueuedToast"));
  }, [queryClient, step, t]);

  const handleSkipDataSource = useCallback(() => {
    setSourceMode("none");
    track("onboarding_step_completed", {
      ...getOnboardingStepProperties(1),
      skipped: true,
      source_mode: "none",
    });
    goToStep(2);
  }, [goToStep]);

  const handleStep1Next = useCallback(() => {
    const resolvedMode: OnboardingSourceMode =
      connectedProviders.length > 0
        ? "provider"
        : hasUploadedImport
          ? "file_upload"
          : "none";
    setSourceMode(resolvedMode);
    track("onboarding_step_completed", {
      ...getOnboardingStepProperties(1),
      skipped: resolvedMode === "none",
      source_mode: resolvedMode,
    });
    goToStep(2);
  }, [connectedProviders.length, goToStep, hasUploadedImport]);

  const handleToggleSport = useCallback((sport: PreferredSport) => {
    dirtyFieldsRef.current.preferredSports = true;
    setPreferredSports((prev) =>
      prev.includes(sport) ? prev.filter((item) => item !== sport) : [...prev, sport],
    );
  }, []);

  const handleUnitSystemChange = useCallback(
    (next: OnboardingUnitSystem) => {
      dirtyFieldsRef.current.unitSystem = true;
      if (next === unitSystem) return;
      const wNum = safeNumber(weight);
      if (wNum != null) {
        const converted =
          next === "imperial"
            ? wNum / KILOGRAMS_PER_POUND
            : wNum * KILOGRAMS_PER_POUND;
        setWeight(String(Number(converted.toFixed(1))));
      }
      const hNum = safeNumber(height);
      if (hNum != null) {
        const converted =
          next === "imperial"
            ? hNum / CENTIMETERS_PER_INCH
            : hNum * CENTIMETERS_PER_INCH;
        setHeight(String(Number(converted.toFixed(1))));
      }
      setUnitSystem(next);
    },
    [height, unitSystem, weight],
  );

  const saveStep2Profile = async () => {
    if (step2SaveInFlightRef.current) return false;
    if (preferredSports.length === 0) {
      toast.error(t("v2.step2.errors.sportRequired"));
      return false;
    }

    const weightRaw = weight.trim();
    const heightRaw = height.trim();
    const maxHrRaw = maxHR.trim();
    const restHrRaw = restHR.trim();
    const runFtpRaw = runFtp.trim();
    const cyclingFtpRaw = cyclingFtp.trim();

    const enteredWeight = safeNumber(weightRaw);
    const enteredHeight = safeNumber(heightRaw);
    const weightKg =
      enteredWeight == null
        ? undefined
        : unitSystem === "imperial"
          ? enteredWeight * KILOGRAMS_PER_POUND
          : enteredWeight;
    const heightCm =
      enteredHeight == null
        ? undefined
        : unitSystem === "imperial"
          ? enteredHeight * CENTIMETERS_PER_INCH
          : enteredHeight;

    if (birthMonth.trim()) {
      const age = birthMonthToAge(birthMonth);
      if (age == null || age < 8 || age > 100) {
        toast.error(t("errors.birthMonth"));
        return false;
      }
    }
    if (weightRaw && (weightKg == null || weightKg < 20 || weightKg > 300)) {
      toast.error(t("errors.weight"));
      return false;
    }
    if (heightRaw && (heightCm == null || heightCm < 80 || heightCm > 260)) {
      toast.error(t("errors.height"));
      return false;
    }

    const maxHrNum = safeNumber(maxHrRaw);
    const restHrNum = safeNumber(restHrRaw);
    if (maxHrRaw && (maxHrNum == null || maxHrNum < 80 || maxHrNum > 240)) {
      toast.error(t("errors.maxHR"));
      return false;
    }
    if (restHrRaw && (restHrNum == null || restHrNum < 30 || restHrNum > 120)) {
      toast.error(t("errors.restHR"));
      return false;
    }
    if (maxHrNum != null && restHrNum != null && maxHrNum - restHrNum < 40) {
      toast.error(t("errors.heartRateGap"));
      return false;
    }

    const runFtpNum = safeNumber(runFtpRaw);
    const cyclingFtpNum = safeNumber(cyclingFtpRaw);
    if (runFtpRaw && (runFtpNum == null || runFtpNum < 50 || runFtpNum > 600)) {
      toast.error(t("errors.ftp"));
      return false;
    }
    if (
      cyclingFtpRaw &&
      (cyclingFtpNum == null || cyclingFtpNum < 50 || cyclingFtpNum > 600)
    ) {
      toast.error(t("errors.ftp"));
      return false;
    }

    step2SaveInFlightRef.current = true;
    setIsSaving(true);
    try {
      const effectiveDate = getLocalTodayDateString(timezone);
      const writes: Array<Promise<unknown>> = [
        updateUserProfile({
          preferredSports,
          ...(!profile?.timezone && timezone.trim()
            ? { timezone: timezone.trim() }
            : {}),
        }),
        updateSetting("unit_system", unitSystem),
      ];

      if (birthMonth.trim() && (dirtyFieldsRef.current.birthMonth || !profile?.birthDate)) {
        writes.push(
          replaceUserBodyMetrics(
            BodyMetricTypes.BIRTHDAY,
            [{ effectiveDate, value: birthMonthToDate(birthMonth) }],
            { preserveOtherDates: true },
          ),
        );
      }
      if (weightKg != null && (dirtyFieldsRef.current.weight || profile?.weight == null)) {
        writes.push(
          replaceUserBodyMetrics(
            BodyMetricTypes.WEIGHT,
            [{ effectiveDate, value: String(Number(weightKg.toFixed(2))) }],
            { preserveOtherDates: true },
          ),
        );
      }
      if (heightCm != null && (dirtyFieldsRef.current.height || profile?.height == null)) {
        writes.push(
          replaceUserBodyMetrics(
            BodyMetricTypes.HEIGHT,
            [{ effectiveDate, value: String(Number(heightCm.toFixed(2))) }],
            { preserveOtherDates: true },
          ),
        );
      }
      if (maxHrNum != null && (dirtyFieldsRef.current.maxHR || profile?.maxHeartRate == null)) {
        writes.push(
          replaceUserFitnessMetricManualHistory(
            "MAX_HR",
            [{ effectiveDate, value: String(Math.round(maxHrNum)) }],
            ApiSportType.UNKNOWN,
            { preserveOtherDates: true },
          ),
        );
      }
      if (restHrNum != null && (dirtyFieldsRef.current.restHR || profile?.restingHeartRate == null)) {
        writes.push(
          replaceUserFitnessMetricManualHistory(
            "RESTING_HR",
            [{ effectiveDate, value: String(Math.round(restHrNum)) }],
            ApiSportType.UNKNOWN,
            { preserveOtherDates: true },
          ),
        );
      }
      if (runFtpNum != null && (dirtyFieldsRef.current.runFtp || runProfile?.ftp == null)) {
        writes.push(
          replaceUserFitnessMetricManualHistory(
            "FTP",
            [{ effectiveDate, value: String(Math.round(runFtpNum)) }],
            ApiSportType.RUN,
            { preserveOtherDates: true },
          ),
        );
      }
      if (
        cyclingFtpNum != null &&
        (dirtyFieldsRef.current.cyclingFtp || cyclingProfile?.ftp == null)
      ) {
        writes.push(
          replaceUserFitnessMetricManualHistory(
            "FTP",
            [{ effectiveDate, value: String(Math.round(cyclingFtpNum)) }],
            ApiSportType.CYCLING,
            { preserveOtherDates: true },
          ),
        );
      }

      await Promise.all(writes);
      await queryClient.invalidateQueries({ queryKey: queryKeys.user.settings() });
      track("onboarding_step_completed", {
        ...getOnboardingStepProperties(2),
        skipped: false,
      });
      goToStep(3);
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : t("errors.save");
      toast.error(message);
      track("onboarding_failed", {
        ...getOnboardingStepProperties(2),
        action: "save_profile",
      });
      return false;
    } finally {
      step2SaveInFlightRef.current = false;
      setIsSaving(false);
    }
  };

  const buildGoalContextPayload = ():
    | { ok: true; goalContext: OnboardingGoalContextInput }
    | { ok: false; error: string } => {
    let parsedRace: OnboardingTargetRaceInput | null = null;
    if (
      primaryGoals.includes("upcoming_race") &&
      (targetRace.title.trim() || targetRace.startDate.trim())
    ) {
      if (!targetRace.title.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(targetRace.startDate.trim())) {
        return {
          ok: false,
          error: t("v2.step3.targetRace.validationError"),
        };
      }
      let distanceMeters: number | null = null;
      if (targetRace.distanceKm.trim()) {
        const km = safeNumber(targetRace.distanceKm);
        if (km == null || km <= 0 || km > 1000) {
          return {
            ok: false,
            error: t("v2.step3.targetRace.distanceError"),
          };
        }
        distanceMeters = Math.round(km * 1000);
      }
      let targetTimeSeconds: number | null = null;
      if (targetRace.targetTime.trim()) {
        const parsed = parseTargetTimeSeconds(targetRace.targetTime);
        if (parsed === "invalid") {
          return {
            ok: false,
            error: t("v2.step3.targetRace.targetTimeError"),
          };
        }
        targetTimeSeconds = parsed;
      }
      parsedRace = {
        title: targetRace.title.trim(),
        sportType: targetRace.sportType,
        startDate: targetRace.startDate.trim(),
        distanceMeters,
        goalType: targetTimeSeconds ? "TARGET_TIME" : "FINISH",
        targetTimeSeconds,
      };
    }

    return {
      ok: true,
      goalContext: {
        primaryGoals,
        ...(freeTextNote.trim() ? { freeTextNote: freeTextNote.trim() } : {}),
        ...(parsedRace ? { targetRace: parsedRace } : {}),
      },
    };
  };

  const continueToHome = useCallback(() => {
    router.replace(getOnboardingNextPathFromLocation() ?? "/");
  }, [router]);

  const completeOnboardingFlow = async (summary: {
    aiEnabled: boolean;
    consentVersion?: string;
  }) => {
    if (completeInFlightRef.current || hasCompletedInSessionRef.current) {
      return;
    }
    const built = buildGoalContextPayload();
    if (!built.ok) {
      toast.error(built.error);
      return;
    }
    completeInFlightRef.current = true;
    setIsSaving(true);
    try {
      const result = await changeIsNewUser.mutateAsync({
        onboardingSourceMode: sourceMode,
        goalContext: built.goalContext,
      });

      hasCompletedInSessionRef.current = true;
      clearOnboardingDraft(userId);
      writeOnboardingHomeHandoff(userId, {
        completedAt: new Date().toISOString(),
        sourceMode,
        connectedProviders,
        uploadedFileCount,
        primaryGoals,
      });

      track("onboarding_memory_seeded", {
        has_goal: primaryGoals.length > 0,
        has_target_race: Boolean(built.goalContext.targetRace),
        has_constraints: false,
        has_free_text: Boolean(freeTextNote.trim()),
      });
      track("onboarding_step_completed", {
        ...getOnboardingStepProperties(3),
        skipped: false,
        granted: summary.aiEnabled,
      });
      track("onboarding_completed", {
        total_steps: ONBOARDING_TOTAL_STEPS,
        completion_method: sourceMode,
        ai_enabled: summary.aiEnabled,
        memory_seeded: Boolean(result?.memorySeeded?.applied),
      });

      toast.success(t("done.toast"));
      setCompletionPayload(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : t("errors.save");
      track("onboarding_failed", {
        ...getOnboardingStepProperties(3),
        action: "complete",
      });
      toast.error(message);
    } finally {
      completeInFlightRef.current = false;
      setIsSaving(false);
    }
  };

  const handleCloudFinish = async (granted: boolean) => {
    if (
      aiConsentInFlightRef.current ||
      completeInFlightRef.current ||
      hasCompletedInSessionRef.current ||
      isSaving
    ) {
      return;
    }
    const built = buildGoalContextPayload();
    if (!built.ok) {
      toast.error(built.error);
      return;
    }
    aiConsentInFlightRef.current = true;
    setIsSaving(true);
    try {
      const savedConsent: AiDataConsentStatus =
        await updateAiConsent.mutateAsync({
          granted,
          source: "ONBOARDING",
          locale,
        });
      await completeOnboardingFlow({
        aiEnabled: savedConsent.granted,
        consentVersion: savedConsent.version,
      });
    } catch (error) {
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : aiConsentT("error"),
      );
      track("onboarding_failed", {
        ...getOnboardingStepProperties(3),
        action: "save_ai_consent",
      });
    } finally {
      aiConsentInFlightRef.current = false;
      setIsSaving(false);
    }
  };

  const handleSelfHostFinish = async (
    result?: SelfHostAiConfigurationResult,
  ) => {
    if (completeInFlightRef.current || hasCompletedInSessionRef.current) {
      return;
    }
    await completeOnboardingFlow({
      aiEnabled: result ? result.enabled : selfHostAiEnabled,
    });
  };

  const handleToggleGoal = useCallback((goal: OnboardingPrimaryGoal) => {
    setPrimaryGoals((prev) => {
      if (prev.includes(goal)) return prev.filter((item) => item !== goal);
      if (prev.length >= 2) return prev;
      return [...prev, goal];
    });
  }, []);

  const acceptCloudDisabled =
    isSaving ||
    updateAiConsent.isPending ||
    aiConsent.isLoading ||
    !aiConsent.data ||
    aiConsent.data.state === "UNAVAILABLE";

  const footerActions = useMemo(() => {
    if (step === 1) {
      const hasAnyData = connectedProviders.length > 0 || hasUploadedImport;
      return (
        <div className="flex items-center justify-end gap-3">
          <Button
            type="button"
            className="h-10 w-full rounded-control px-5 text-body sm:w-auto sm:min-w-36"
            disabled={isSaving}
            onClick={handleStep1Next}
          >
            {hasAnyData ? t("v2.step1.continueWithData") : t("buttons.next")}
            <HugeIcon icon={ArrowRight01Icon} data-icon="inline-end" />
          </Button>
        </div>
      );
    }

    if (step === 2) {
      return (
        <div className="flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="ghost"
            className="h-10 rounded-control px-3 text-body text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            disabled={isSaving}
            onClick={() => goToStep(1)}
          >
            <HugeIcon icon={ArrowLeft01Icon} data-icon="inline-start" />
            {t("buttons.back")}
          </Button>
          <Button
            type="submit"
            form="onboarding-step2-form"
            className="h-10 min-w-32 rounded-control px-5 text-body"
            disabled={isSaving || preferredSports.length === 0}
          >
            {t("buttons.next")}
            {isSaving ? (
              <HugeIcon
                icon={Loading03Icon}
                data-icon="inline-end"
                className="animate-spin"
              />
            ) : (
              <HugeIcon icon={ArrowRight01Icon} data-icon="inline-end" />
            )}
          </Button>
        </div>
      );
    }

    if (isSelfHost) {
      return (
        <div className="flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="ghost"
            className="h-10 rounded-control px-3 text-body text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            disabled={isSaving || isSelfHostAiSaving}
            onClick={() => goToStep(2)}
          >
            <HugeIcon icon={ArrowLeft01Icon} data-icon="inline-start" />
            {t("buttons.back")}
          </Button>
          <Button
            type="submit"
            form="onboarding-step3-form"
            className="h-10 min-w-36 rounded-control px-5 text-body"
            disabled={isSaving || isSelfHostAiSaving}
          >
            {t("v2.step3.selfHostFinish")}
            {isSaving ? (
              <HugeIcon
                icon={Loading03Icon}
                data-icon="inline-end"
                className="animate-spin"
              />
            ) : (
              <HugeIcon icon={Tick02Icon} data-icon="inline-end" />
            )}
          </Button>
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Button
          type="button"
          variant="ghost"
          className="h-10 rounded-control px-3 text-body text-muted-foreground hover:bg-muted/60 hover:text-foreground"
          disabled={isSaving || updateAiConsent.isPending}
          onClick={() => goToStep(2)}
        >
          <HugeIcon icon={ArrowLeft01Icon} data-icon="inline-start" />
          {t("buttons.back")}
        </Button>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
          <Button
            type="button"
            variant="ghost"
            className="h-10 rounded-control px-3 text-body text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            disabled={isSaving || updateAiConsent.isPending}
            onClick={() => void handleCloudFinish(false)}
          >
            {t("v2.step3.declineAiFinish")}
          </Button>
          <Button
            type="submit"
            form="onboarding-step3-form"
            className="h-10 rounded-control px-5 text-body"
            disabled={acceptCloudDisabled}
          >
            {t.has("v2.step3.enableAiTrialFinish")
              ? t("v2.step3.enableAiTrialFinish")
              : t("v2.step3.enableAiFinish")}
            {isSaving || updateAiConsent.isPending ? (
              <HugeIcon
                icon={Loading03Icon}
                data-icon="inline-end"
                className="animate-spin"
              />
            ) : (
              <HugeIcon icon={Tick02Icon} data-icon="inline-end" />
            )}
          </Button>
        </div>
      </div>
    );
  }, [
    acceptCloudDisabled,
    connectedProviders.length,
    goToStep,
    handleCloudFinish,
    handleStep1Next,
    hasUploadedImport,
    isSaving,
    isSelfHost,
    isSelfHostAiSaving,
    preferredSports.length,
    step,
    t,
    updateAiConsent.isPending,
  ]);

  if (
    isNewUserQuery.isSuccess &&
    isNewUserQuery.data === false &&
    !hasCompletedInSessionRef.current &&
    completionPayload === undefined
  ) {
    return null;
  }

  return (
    <div className="flex h-dvh-safe flex-col overflow-hidden bg-background text-foreground tablet:block tablet:h-auto tablet:min-h-dvh-safe tablet:overflow-visible">
      <TopBar hideAccountControls />
      <div className="mx-auto w-full max-w-3xl shrink-0 px-safe-or-4 pb-2 pt-4 sm:px-safe-or-6 tablet:pt-6">
        <TopProgress currentStep={step} t={t} />
      </div>

      <main
        data-onboarding-scroll-region
        className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain tablet:overflow-visible"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col px-safe-or-4 pb-24 pt-4 sm:px-safe-or-6 tablet:pb-6">
          {step === 1 ? (
            <OnboardingImportStep
              onConnectionStatusChange={handleConnectionStatusChange}
              onUploaded={handleUploaded}
              onSkipDataSource={handleSkipDataSource}
            />
          ) : null}

          {step === 2 ? (
            <form
              id="onboarding-step2-form"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                void saveStep2Profile();
              }}
            >
              <OnboardingProfileStep
                connectedProviders={connectedProviders}
                hasUploadedImport={hasUploadedImport}
                prefillAppliedCount={prefillAppliedCount}
                preferredSports={preferredSports}
                unitSystem={unitSystem}
                settingsDisabled={settingsQuery.isLoading}
                birthMonth={birthMonth}
                height={height}
                weight={weight}
                maxHR={maxHR}
                restHR={restHR}
                runFtp={runFtp}
                cyclingFtp={cyclingFtp}
                onToggleSport={handleToggleSport}
                onUnitSystemChange={handleUnitSystemChange}
                onBirthMonthChange={(val) => {
                  dirtyFieldsRef.current.birthMonth = true;
                  setBirthMonth(val);
                }}
                onHeightChange={(val) => {
                  dirtyFieldsRef.current.height = true;
                  setHeight(val);
                }}
                onWeightChange={(val) => {
                  dirtyFieldsRef.current.weight = true;
                  setWeight(val);
                }}
                onMaxHRChange={(val) => {
                  dirtyFieldsRef.current.maxHR = true;
                  setMaxHR(val);
                }}
                onRestHRChange={(val) => {
                  dirtyFieldsRef.current.restHR = true;
                  setRestHR(val);
                }}
                onRunFtpChange={(val) => {
                  dirtyFieldsRef.current.runFtp = true;
                  setRunFtp(val);
                }}
                onCyclingFtpChange={(val) => {
                  dirtyFieldsRef.current.cyclingFtp = true;
                  setCyclingFtp(val);
                }}
                onQuickFitUploaded={handleUploaded}
              />
            </form>
          ) : null}

          {step === 3 ? (
            <form
              id="onboarding-step3-form"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                if (isSelfHost) {
                  void handleSelfHostFinish();
                } else {
                  void handleCloudFinish(true);
                }
              }}
            >
              <OnboardingGoalStep
                primaryGoals={primaryGoals}
                freeTextNote={freeTextNote}
                targetRace={targetRace}
                isSelfHost={isSelfHost}
                selfHostAiEnabled={selfHostAiEnabled}
                aiConsentRecipient={
                  aiConsent.data?.provider
                    ? aiConsent.data.recipient
                    : aiConsentT("recipientUnknown")
                }
                onToggleGoal={handleToggleGoal}
                onFreeTextNoteChange={setFreeTextNote}
                onTargetRaceChange={(patch) => {
                  setTargetRace((prev) => ({ ...prev, ...patch }));
                }}
                onSelfHostAiConfigured={(result) =>
                  void handleSelfHostFinish(result)
                }
                onSelfHostAiPendingChange={setIsSelfHostAiSaving}
              />
            </form>
          ) : null}
        </div>
      </main>

      <div
        data-onboarding-footer
        className="shrink-0 bg-background/90 backdrop-blur tablet:bg-transparent tablet:backdrop-blur-none"
      >
        <div className="mx-auto w-full max-w-3xl px-safe-or-4 pb-safe-or-4 pt-3 sm:px-safe-or-6 tablet:pb-8 tablet:pt-0">
          {footerActions}
        </div>
      </div>

      {completionPayload !== undefined ? (
        <OnboardingCompletionExtension
          payload={completionPayload}
          onContinue={continueToHome}
        />
      ) : null}
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  Activity01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Bicycle01Icon,
  Brain02Icon,
  Calendar03Icon,
  ChartBarLineIcon,
  CloudUploadIcon,
  DashboardSpeed01Icon,
  Dumbbell01Icon,
  HealthIcon,
  Loading03Icon,
  RunningShoesIcon,
  SwimmingIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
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
  fetchAiDataConsentStatus,
  useAiDataConsent,
  useUpdateAiDataConsent,
  type AiDataConsentStatus,
} from "@/api/ai-data-consent";
import { useRuntimeCapabilities } from "@/api/runtime-capabilities";
import { useUserProfile } from "@/hooks/useUserProfile";
import { queryKeys } from "@/lib/query-keys";
import { invalidateActivityDerivedCaches } from "@/lib/query-invalidation";
import {
  useStore,
  type PowerUnit,
  type SportType as StoreSportType,
  type TimeFormat,
} from "@/lib/store";
import { cn } from "@/lib/utils";
import { TopBar } from "@/components/TopBar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  canProceedFromStep2,
  getEstimatedMaxHeartRate,
  getEstimatedRestHeartRate,
  type PreferredSport,
} from "@/app/[locale]/(main)/_home/components/new-user-dialog-model";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import { useIsMobile } from "@/hooks/use-mobile";
import { AiDataConsentDisclosure } from "@/components/ai-consent/AiDataConsentDisclosure";
import { getOnboardingNextPathFromLocation } from "@/lib/auth-callback";
import type { SelfHostAiConfigurationResult } from "@/app/[locale]/(main)/settings/component/SelfHostAiSettings";
import { OnboardingCompletionExtension } from "@deployment/managed-ui";
import { OnboardingAiConsentActions } from "./onboarding-ai-consent-actions";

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
        className="rounded-surface bg-muted/45 p-5 sm:p-6"
      >
        <div className="h-5 w-24 animate-pulse rounded bg-muted" />
        <div className="mt-4 h-8 w-56 max-w-full animate-pulse rounded bg-muted" />
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <div className="h-52 animate-pulse rounded-surface bg-background/70" />
          <div className="h-52 animate-pulse rounded-surface bg-background/70" />
        </div>
      </section>
    ),
  },
);

const SelfHostAiSettings = dynamic(
  () =>
    import("@/app/[locale]/(main)/settings/component/SelfHostAiSettings").then(
      (module) => module.SelfHostAiSettings,
    ),
  { ssr: false },
);

const MonthYearPicker = dynamic(
  () =>
    import("@/app/[locale]/(main)/calendar/components/MonthYearPicker").then(
      (module) => module.default,
    ),
  { ssr: false },
);

const OnboardingBirthMonthPicker = dynamic(() =>
  import("./onboarding-basics-pickers").then(
    (module) => module.OnboardingBirthMonthPicker,
  ),
);
const OnboardingMeasurementPicker = dynamic(() =>
  import("./onboarding-basics-pickers").then(
    (module) => module.OnboardingMeasurementPicker,
  ),
);
const OnboardingNumberPicker = dynamic(() =>
  import("./onboarding-basics-pickers").then(
    (module) => module.OnboardingNumberPicker,
  ),
);

type OnboardingStep = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
type UnitSystem = "metric" | "imperial";
type TranslateFn = ReturnType<typeof useTranslations>;

const FIRST_EFFECTIVE_DATE = "1970-01-01";
const KILOGRAMS_PER_POUND = 0.45359237;
const CENTIMETERS_PER_INCH = 2.54;
const DEFAULT_BIRTH_MONTH = "1995-09";
const CLOUD_TOTAL_STEPS = 8;
const SELF_HOST_TOTAL_STEPS = 8;
const ONBOARDING_STEP_QUERY_PARAM = "step";

const ONBOARDING_STEP_NAMES: Record<OnboardingStep, string> = {
  1: "intro",
  2: "sport",
  3: "display_units",
  4: "basics",
  5: "heart_rate",
  6: "thresholds",
  7: "import",
  8: "ai_data_consent",
  9: "operation_analytics_consent",
};

const ONBOARDING_STEP_SLUGS: Record<OnboardingStep, string> = {
  1: "intro",
  2: "sport",
  3: "display-units",
  4: "basics",
  5: "heart-rate",
  6: "thresholds",
  7: "import",
  8: "ai-data-consent",
  9: "operation-analytics-consent",
};

const ONBOARDING_STEPS_BY_SLUG: Record<string, OnboardingStep> = {
  intro: 1,
  sport: 2,
  "display-units": 3,
  display_units: 3,
  basics: 4,
  "heart-rate": 5,
  heart_rate: 5,
  thresholds: 6,
  import: 7,
  "ai-data-consent": 8,
  ai_data_consent: 8,
  "ai-provider": 8,
  ai_provider: 8,
  "operation-analytics-consent": 8,
  operation_analytics_consent: 8,
};

function isLegacyRemovedStepParam(value: string | null) {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return (
    normalized === "operation-analytics-consent" ||
    normalized === "operation_analytics_consent" ||
    normalized === "9"
  );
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
      // Fall back to UTC date below.
    }
  }
  return now.toISOString().slice(0, 10);
}

function resolveOnboardingEffectiveDate(hasExistingValue: boolean, tz?: string) {
  return hasExistingValue ? getLocalTodayDateString(tz) : FIRST_EFFECTIVE_DATE;
}

function getOnboardingStepProperties(
  step: OnboardingStep,
  totalSteps = CLOUD_TOTAL_STEPS,
) {
  return {
    step_name: ONBOARDING_STEP_NAMES[step],
    step_number: step,
    total_steps: totalSteps,
  };
}

function parseOnboardingStepParam(value: string | null): OnboardingStep | null {
  if (!value) return null;

  const step = ONBOARDING_STEPS_BY_SLUG[value.trim().toLowerCase()];
  if (step) return step;

  const numericStep = Number(value);
  return Number.isInteger(numericStep) &&
    numericStep >= 1 &&
    numericStep <= SELF_HOST_TOTAL_STEPS
    ? (numericStep as OnboardingStep)
    : null;
}

function readOnboardingStepFromLocation() {
  if (typeof window === "undefined") return 1;

  return (
    parseOnboardingStepParam(
      new URLSearchParams(window.location.search).get(
        ONBOARDING_STEP_QUERY_PARAM,
      ),
    ) ?? 1
  );
}

function getOnboardingStepUrl(step: OnboardingStep, selfHost = false) {
  const slug =
    step === 8 && selfHost ? "ai-provider" : ONBOARDING_STEP_SLUGS[step];
  if (typeof window === "undefined") {
    return `/onboarding?${ONBOARDING_STEP_QUERY_PARAM}=${slug}`;
  }

  const url = new URL(window.location.href);
  url.searchParams.set(ONBOARDING_STEP_QUERY_PARAM, slug);
  return url.toString();
}

function replaceOnboardingStepUrl(step: OnboardingStep, selfHost = false) {
  if (typeof window === "undefined") return;

  const nextUrl = getOnboardingStepUrl(step, selfHost);
  if (nextUrl === window.location.href) return;
  window.history.replaceState(window.history.state, "", nextUrl);
}

function formatIntegerInput(value: number | null | undefined) {
  return value != null && Number.isFinite(value)
    ? String(Math.round(value))
    : "";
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

function resolveOnboardingUnitSystem(
  savedValue: string | null | undefined,
): UnitSystem {
  if (savedValue === "metric" || savedValue === "imperial") {
    return savedValue;
  }
  if (typeof navigator === "undefined") return "metric";
  const region = navigator.language.split("-")[1]?.toUpperCase();
  return region === "US" ? "imperial" : "metric";
}

function resolveOnboardingPowerUnit(
  savedValue: string | null | undefined,
): PowerUnit {
  return savedValue === "watts_per_kg" ? "watts_per_kg" : "watts";
}

function resolveOnboardingTimeFormat(
  savedValue: string | null | undefined,
): TimeFormat {
  if (savedValue === "12h" || savedValue === "24h") return savedValue;
  if (typeof window === "undefined") return "24h";
  const hourCycle = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
  }).resolvedOptions().hourCycle;
  return hourCycle === "h11" || hourCycle === "h12" ? "12h" : "24h";
}

function formatWeight(value: number) {
  return String(Number(value.toFixed(1)));
}

function formatHeight(value: number) {
  return String(Number(value.toFixed(1)));
}

function weightInputFromKilograms(weight: number, unitSystem: UnitSystem) {
  return formatWeight(
    unitSystem === "imperial" ? weight / KILOGRAMS_PER_POUND : weight,
  );
}

function heightInputFromCentimeters(height: number, unitSystem: UnitSystem) {
  return formatHeight(
    unitSystem === "imperial" ? height / CENTIMETERS_PER_INCH : height,
  );
}

function convertWeightInput(value: string, from: UnitSystem, to: UnitSystem) {
  if (!value.trim() || from === to) return value;
  const numeric = safeNumber(value);
  if (numeric == null || numeric <= 0) return value;
  const kilograms =
    from === "imperial" ? numeric * KILOGRAMS_PER_POUND : numeric;
  return weightInputFromKilograms(kilograms, to);
}

function convertHeightInput(value: string, from: UnitSystem, to: UnitSystem) {
  if (!value.trim() || from === to) return value;
  const numeric = safeNumber(value);
  if (numeric == null || numeric <= 0) return value;
  const centimeters =
    from === "imperial" ? numeric * CENTIMETERS_PER_INCH : numeric;
  return heightInputFromCentimeters(centimeters, to);
}

function birthDateToMonth(value: string | null | undefined) {
  const month = value?.slice(0, 7) ?? "";
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : "";
}

function birthMonthToAge(value: string, today = new Date()) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return undefined;
  const [year, month] = value.split("-").map(Number);
  let age = today.getFullYear() - year;
  if (today.getMonth() + 1 < month) age -= 1;
  return age >= 0 && age < 120 ? age : undefined;
}

function birthMonthToDate(value: string) {
  return `${value}-01`;
}

function applyPreferredSportFilters(
  preferredSports: PreferredSport[],
  setters: {
    setActivitiesSportType: (sport: StoreSportType) => void;
    setDashboardSportType: (sport: StoreSportType) => void;
    setMapSportType: (sport: StoreSportType) => void;
    setPmcSportType: (sport: StoreSportType) => void;
    setPowerSportType: (sport: StoreSportType) => void;
  },
) {
  const nextSport =
    preferredSports.length === 1 && preferredSports[0] !== "STRENGTH"
      ? (preferredSports[0] as StoreSportType)
      : "all";
  setters.setDashboardSportType(nextSport);
  setters.setActivitiesSportType(nextSport);
  setters.setPowerSportType(nextSport);
  setters.setPmcSportType(nextSport);
  setters.setMapSportType(nextSport);
}

function StepShell({
  children,
  subtitle,
  title,
}: {
  children: React.ReactNode;
  subtitle?: string;
  title: string;
}) {
  return (
    <section className="rounded-surface bg-muted/45 p-4 text-card-foreground sm:p-6">
      <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
        {title}
      </h1>
      {subtitle ? (
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
          {subtitle}
        </p>
      ) : null}
      <div className={cn("mt-4", subtitle ? "sm:mt-6" : "sm:mt-5")}>
        {children}
      </div>
    </section>
  );
}

function Field({
  children,
  description,
  label,
}: {
  children: React.ReactNode;
  description?: string;
  label: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label className="text-foreground">{label}</Label>
      {children}
      {description ? (
        <p className="text-mobile-caption pc:text-xs leading-5 text-muted-foreground">
          {description}
        </p>
      ) : null}
    </div>
  );
}

function TopProgress({
  currentStep,
  totalSteps,
  t,
}: {
  currentStep: OnboardingStep;
  totalSteps: number;
  t: TranslateFn;
}) {
  const progressLabel = t("progress.count", {
    current: currentStep,
    total: totalSteps,
  });

  return (
    <div className="flex min-w-0 w-full flex-col gap-2 sm:items-center">
      <progress
        aria-label={progressLabel}
        className="sr-only"
        max={totalSteps}
        value={currentStep}
      />
      <div
        aria-hidden="true"
        className="flex w-full max-w-[480px] items-center gap-2"
      >
        {Array.from(
          { length: totalSteps },
          (_, index) => (index + 1) as OnboardingStep,
        ).map((step) => (
          <div
            key={step}
            className={cn(
              "h-1.5 min-w-0 flex-1 rounded-full transition-colors",
              step <= currentStep ? "bg-primary" : "bg-muted",
            )}
          />
        ))}
      </div>
      <div className="text-mobile-caption pc:text-xs font-medium text-muted-foreground">
        {progressLabel}
      </div>
    </div>
  );
}

function Navigation({
  backLabel,
  canNext,
  isSaving,
  nextLabel,
  onBack,
  onNext,
  showBack,
}: {
  backLabel: string;
  canNext: boolean;
  isSaving: boolean;
  nextLabel: string;
  onBack: () => void;
  onNext: () => void;
  showBack: boolean;
}) {
  return (
    <div
      className={cn(
        "grid gap-2 tablet:flex",
        showBack
          ? "grid-cols-[minmax(0,1fr)_minmax(0,2fr)] tablet:justify-between"
          : "grid-cols-1 tablet:justify-end",
      )}
    >
      {showBack ? (
        <Button
          variant="outline"
          size="touch-sm"
          className="w-full tablet:w-auto"
          onClick={onBack}
          disabled={isSaving}
        >
          <HugeIcon icon={ArrowLeft01Icon} data-icon="inline-start" />
          {backLabel}
        </Button>
      ) : null}
      <Button
        size="touch-sm"
        className="w-full tablet:w-auto"
        onClick={onNext}
        disabled={!canNext || isSaving}
      >
        {nextLabel}
        {isSaving ? (
          <HugeIcon icon={Loading03Icon} data-icon="inline-end" className="animate-spin" />
        ) : (
          <HugeIcon icon={ArrowRight01Icon} data-icon="inline-end" />
        )}
      </Button>
    </div>
  );
}

function IntroStep({ t }: { t: TranslateFn }) {
  const features = [
    { icon: DashboardSpeed01Icon, key: "load" },
    { icon: HealthIcon, key: "zones" },
    { icon: ChartBarLineIcon, key: "thresholds" },
    { icon: Brain02Icon, key: "ai" },
    { icon: CloudUploadIcon, key: "import" },
    { icon: Activity01Icon, key: "plan" },
  ];

  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col text-foreground">
      <div className="flex max-w-3xl flex-col gap-3">
        <p className="text-sm font-medium text-muted-foreground">
          {t("intro.badge")}
        </p>
        <h1 className="max-w-3xl text-display leading-tight tracking-tight text-foreground sm:text-4xl">
          {t("intro.title")}
        </h1>
        <p className="text-mobile-body leading-6 text-muted-foreground sm:text-base sm:leading-7">
          {t("intro.subtitle")}
        </p>
      </div>

      <div className="mt-5 rounded-surface bg-muted/55 p-4 sm:mt-6 sm:p-6">
        <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2 sm:gap-y-5 lg:grid-cols-3">
          {features.map((feature) => {
            const icon = feature.icon;
            return (
              <div key={feature.key} className="flex items-start gap-3">
                <HugeIcon icon={icon} className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" />
                <div>
                  <div className="text-sm font-semibold text-foreground">
                    {t(`intro.features.${feature.key}.title`)}
                  </div>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    {t(`intro.features.${feature.key}.description`)}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function ChoiceGroup<Value extends string>({
  disabled = false,
  options,
  value,
  onChange,
}: {
  disabled?: boolean;
  options: Array<{ label: string; value: Value }>;
  value: Value;
  onChange: (value: Value) => void;
}) {
  return (
    <div
      className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
      role="radiogroup"
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            disabled={disabled}
            role="radio"
            aria-checked={selected}
            className={cn(
              "min-h-9 rounded-control px-3 py-2 text-body font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
              selected
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function DisplayUnitsStep({
  disabled,
  powerUnit,
  settingsT,
  setPowerUnit,
  setTimeFormat,
  setUnitSystem,
  t,
  timeFormat,
  timezone,
  unitSystem,
}: {
  disabled: boolean;
  powerUnit: PowerUnit;
  settingsT: TranslateFn;
  setPowerUnit: (value: PowerUnit) => void;
  setTimeFormat: (value: TimeFormat) => void;
  setUnitSystem: (value: UnitSystem) => void;
  t: TranslateFn;
  timeFormat: TimeFormat;
  timezone: string;
  unitSystem: UnitSystem;
}) {
  return (
    <StepShell title={t("displayUnits.title")}>
      <div className="grid gap-3 sm:gap-4 lg:grid-cols-3">
        <Field
          label={settingsT("unitSystem")}
          description={settingsT("unitSystemDescription")}
        >
          <ChoiceGroup
            disabled={disabled}
            options={[
              { label: settingsT("metric"), value: "metric" },
              { label: settingsT("imperial"), value: "imperial" },
            ]}
            value={unitSystem}
            onChange={setUnitSystem}
          />
        </Field>
        <Field
          label={settingsT("powerUnit")}
          description={settingsT("powerUnitDescription")}
        >
          <ChoiceGroup
            disabled={disabled}
            options={[
              { label: settingsT("watts"), value: "watts" },
              {
                label: settingsT("wattsPerKilogram"),
                value: "watts_per_kg",
              },
            ]}
            value={powerUnit}
            onChange={setPowerUnit}
          />
        </Field>
        <Field
          label={settingsT("timeFormat")}
          description={settingsT("timeFormatDescription")}
        >
          <ChoiceGroup
            disabled={disabled}
            options={[
              { label: settingsT("timeFormat24h"), value: "24h" },
              { label: settingsT("timeFormat12h"), value: "12h" },
            ]}
            value={timeFormat}
            onChange={setTimeFormat}
          />
        </Field>
      </div>
      <p className="mt-4 rounded-control-lg bg-background/70 px-4 py-3 text-mobile-caption pc:text-xs leading-5 text-muted-foreground">
        {t("displayUnits.timezoneHint", { timezone })}
      </p>
    </StepShell>
  );
}

function SportStep({
  preferredSports,
  setPreferredSports,
  t,
}: {
  preferredSports: PreferredSport[];
  setPreferredSports: (sports: PreferredSport[]) => void;
  t: TranslateFn;
}) {
  const options = [
    { icon: RunningShoesIcon, value: "RUN" as const },
    { icon: Bicycle01Icon, value: "CYCLING" as const },
    { icon: SwimmingIcon, value: "SWIM" as const },
    { icon: Dumbbell01Icon, value: "STRENGTH" as const },
  ];

  return (
    <StepShell title={t("step1.title")} subtitle={t("step1.subtitle")}>
      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        {options.map((option) => {
          const selected = preferredSports.includes(option.value);
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              className={cn(
                "flex min-w-0 flex-col items-start rounded-control-lg p-3 text-left transition-colors sm:p-4",
                selected
                  ? "bg-primary text-primary-foreground"
                  : "bg-background/70 hover:bg-background",
              )}
              onClick={() => {
                setPreferredSports(
                  selected
                    ? preferredSports.filter((sport) => sport !== option.value)
                    : [...preferredSports, option.value],
                );
              }}
            >
              <HugeIcon icon={option.icon} className="size-6 shrink-0" />
              <div className="mt-3 text-sm font-semibold sm:mt-4">
                {t(`step1.sports.${option.value}.title`)}
              </div>
              <p
                className={cn(
                  "mt-1 text-mobile-caption pc:text-xs leading-5",
                  selected
                    ? "text-primary-foreground/70"
                    : "text-muted-foreground",
                )}
              >
                {t(`step1.sports.${option.value}.description`)}
              </p>
            </button>
          );
        })}
      </div>
    </StepShell>
  );
}

function BasicsStep({
  birthMonth,
  height,
  measurementsDisabled,
  setBirthMonth,
  setHeight,
  setWeight,
  t,
  unitSystem,
  weight,
}: {
  birthMonth: string;
  height: string;
  measurementsDisabled: boolean;
  setBirthMonth: (value: string) => void;
  setHeight: (value: string) => void;
  setWeight: (value: string) => void;
  t: TranslateFn;
  unitSystem: UnitSystem;
  weight: string;
}) {
  const isMobile = useIsMobile();
  const [birthMonthPickerOpen, setBirthMonthPickerOpen] = useState(false);
  const birthMonthDate = birthMonth
    ? new Date(
        Number(birthMonth.slice(0, 4)),
        Number(birthMonth.slice(5, 7)) - 1,
        1,
      )
    : new Date(1995, 8, 1);

  return (
    <StepShell title={t("step2.title")}>
      <div className="grid gap-4 tablet:grid-cols-3">
        <Field
          label={t("fields.birthMonth.label")}
          description={t("fields.birthMonth.help")}
        >
          {isMobile ? (
            <OnboardingBirthMonthPicker
              label={t("fields.birthMonth.label")}
              description={t("fields.birthMonth.help")}
              value={birthMonth}
              onChange={setBirthMonth}
            />
          ) : (
            <Popover
              open={birthMonthPickerOpen}
              onOpenChange={setBirthMonthPickerOpen}
            >
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="control"
                  className={cn(
                    "w-full justify-between font-normal",
                    !birthMonth && "text-muted-foreground",
                  )}
                >
                  <span>
                    {birthMonth || t("fields.birthMonth.placeholder")}
                  </span>
                  <HugeIcon icon={Calendar03Icon} className="h-4 w-4 opacity-60" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <MonthYearPicker
                  key={birthMonth || "empty"}
                  value={birthMonthDate}
                  fromYear={new Date().getFullYear() - 100}
                  toYear={new Date().getFullYear() - 8}
                  onChange={(date) => {
                    setBirthMonth(
                      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`,
                    );
                    setBirthMonthPickerOpen(false);
                  }}
                />
              </PopoverContent>
            </Popover>
          )}
        </Field>
        <Field
          label={t("fields.weight.label")}
          description={t("fields.weight.help")}
        >
          {isMobile ? (
            <div className={cn(measurementsDisabled && "pointer-events-none opacity-50")}>
              <OnboardingMeasurementPicker
                kind="weight"
                label={t("fields.weight.label")}
                description={t("fields.weight.help")}
                unitSystem={unitSystem}
                value={weight}
                onChange={setWeight}
              />
            </div>
          ) : (
            <div className="relative">
              <Input
                className="pr-14"
                disabled={measurementsDisabled}
                inputMode="decimal"
                min={unitSystem === "metric" ? 20 : 44.1}
                max={unitSystem === "metric" ? 300 : 661.4}
                type="number"
                value={weight}
                onChange={(event) => setWeight(event.target.value)}
                placeholder={
                  unitSystem === "metric"
                    ? t("fields.weight.placeholder")
                    : "154"
                }
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-medium text-muted-foreground">
                {unitSystem === "metric" ? "kg" : "lb"}
              </span>
            </div>
          )}
        </Field>
        <Field
          label={t("fields.height.label")}
          description={t("fields.height.help")}
        >
          {isMobile ? (
            <div className={cn(measurementsDisabled && "pointer-events-none opacity-50")}>
              <OnboardingMeasurementPicker
                kind="height"
                label={t("fields.height.label")}
                description={t("fields.height.help")}
                unitSystem={unitSystem}
                value={height}
                onChange={setHeight}
              />
            </div>
          ) : (
            <div className="relative">
              <Input
                className="pr-14"
                disabled={measurementsDisabled}
                inputMode="decimal"
                min={unitSystem === "metric" ? 80 : 31.5}
                max={unitSystem === "metric" ? 260 : 102.4}
                type="number"
                value={height}
                onChange={(event) => setHeight(event.target.value)}
                placeholder={
                  unitSystem === "metric"
                    ? t("fields.height.placeholder")
                    : "69"
                }
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-medium text-muted-foreground">
                {unitSystem === "metric" ? "cm" : "in"}
              </span>
            </div>
          )}
        </Field>
      </div>
    </StepShell>
  );
}

function HeartRateStep({
  birthMonth,
  maxHR,
  restHR,
  setMaxHR,
  setRestHR,
  t,
}: {
  birthMonth: string;
  maxHR: string;
  restHR: string;
  setMaxHR: (value: string) => void;
  setRestHR: (value: string) => void;
  t: TranslateFn;
}) {
  const isMobile = useIsMobile();
  const ageNum = useMemo(() => birthMonthToAge(birthMonth), [birthMonth]);
  const estimatedMaxHR = useMemo(
    () => getEstimatedMaxHeartRate(ageNum),
    [ageNum],
  );
  const estimatedRestHR = useMemo(
    () => getEstimatedRestHeartRate(ageNum),
    [ageNum],
  );

  return (
    <StepShell title={t("step3.title")}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t("fields.maxHR.label")}
          description={t("fields.maxHR.help")}
        >
          {isMobile ? (
            <OnboardingNumberPicker
              label={t("fields.maxHR.label")}
              description={t("fields.maxHR.help")}
              unit="bpm"
              min={80}
              max={240}
              initial={190}
              value={maxHR}
              onChange={setMaxHR}
            />
          ) : (
            <Input
              inputMode="numeric"
              min={80}
              max={240}
              type="number"
              value={maxHR}
              onChange={(event) => setMaxHR(event.target.value)}
              placeholder={t("fields.maxHR.placeholder")}
            />
          )}
        </Field>
        <Field
          label={t("fields.restHR.label")}
          description={t("fields.restHR.help")}
        >
          {isMobile ? (
            <OnboardingNumberPicker
              label={t("fields.restHR.label")}
              description={t("fields.restHR.help")}
              unit="bpm"
              min={30}
              max={120}
              initial={60}
              value={restHR}
              onChange={setRestHR}
            />
          ) : (
            <Input
              inputMode="numeric"
              min={30}
              max={120}
              type="number"
              value={restHR}
              onChange={(event) => setRestHR(event.target.value)}
              placeholder={t("fields.restHR.placeholder")}
            />
          )}
        </Field>
      </div>
      <div className="mt-4 rounded-lg bg-background/75 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-sm font-semibold">
              {t("step3.estimate.title")}
            </div>
            <p className="mt-1 text-mobile-caption pc:text-xs leading-5 text-muted-foreground">
              {ageNum
                ? t("step3.estimate.ready", {
                    max: estimatedMaxHR ?? "-",
                    rest: estimatedRestHR ?? "-",
                  })
                : t("step3.estimate.empty")}
            </p>
          </div>
          <Button
            variant="outline"
            disabled={!ageNum}
            onClick={() => {
              if (estimatedMaxHR != null) setMaxHR(String(estimatedMaxHR));
              if (estimatedRestHR != null) setRestHR(String(estimatedRestHR));
            }}
          >
            {t("buttons.applyEstimate")}
          </Button>
        </div>
      </div>
    </StepShell>
  );
}

function ThresholdStep({
  cyclingFtp,
  runFtp,
  setCyclingFtp,
  setRunFtp,
  t,
}: {
  cyclingFtp: string;
  runFtp: string;
  setCyclingFtp: (value: string) => void;
  setRunFtp: (value: string) => void;
  t: TranslateFn;
}) {
  const isMobile = useIsMobile();

  return (
    <StepShell title={t("step4.title")}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t("fields.runFtp.label")}
          description={t("fields.runFtp.help")}
        >
          {isMobile ? (
            <OnboardingNumberPicker
              label={t("fields.runFtp.label")}
              description={t("fields.runFtp.help")}
              unit="W"
              min={50}
              max={600}
              initial={255}
              value={runFtp}
              onChange={setRunFtp}
            />
          ) : (
            <Input
              inputMode="numeric"
              min={50}
              max={600}
              type="number"
              value={runFtp}
              onChange={(event) => setRunFtp(event.target.value)}
              placeholder={t("fields.runFtp.placeholder")}
            />
          )}
        </Field>
        <Field
          label={t("fields.cyclingFtp.label")}
          description={t("fields.cyclingFtp.help")}
        >
          {isMobile ? (
            <OnboardingNumberPicker
              label={t("fields.cyclingFtp.label")}
              description={t("fields.cyclingFtp.help")}
              unit="W"
              min={50}
              max={600}
              initial={255}
              value={cyclingFtp}
              onChange={setCyclingFtp}
            />
          ) : (
            <Input
              inputMode="numeric"
              min={50}
              max={600}
              type="number"
              value={cyclingFtp}
              onChange={(event) => setCyclingFtp(event.target.value)}
              placeholder={t("fields.cyclingFtp.placeholder")}
            />
          )}
        </Field>
      </div>
    </StepShell>
  );
}

function AiConsentStep({
  error,
  recipient,
  t,
}: {
  error: string | null;
  recipient: string;
  t: TranslateFn;
}) {
  return (
    <StepShell title={t("title")}>
      <AiDataConsentDisclosure recipient={recipient} />
      {error ? (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </StepShell>
  );
}

function SelfHostAiStep({
  backLabel,
  busy,
  error,
  onBack,
  onConfigured,
  onPendingChange,
  onSkip,
  t,
}: {
  backLabel: string;
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onConfigured: (result: SelfHostAiConfigurationResult) => void;
  onPendingChange: (pending: boolean) => void;
  onSkip: () => void;
  t: TranslateFn;
}) {
  const settingsT = useTranslations("SelfHostAiSettings");

  return (
    <StepShell title={t("title")} subtitle={t("subtitle")}>
      <SelfHostAiSettings
        surface="onboarding"
        onConfigured={onConfigured}
        onPendingChange={onPendingChange}
        renderActions={({ busy: formBusy, canSubmit }) => (
          <>
            <p className="mt-4 text-xs leading-5 text-muted-foreground">
              {t("dataNotice")}
            </p>
            {error ? (
              <p role="alert" className="mt-4 text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <div className="sticky bottom-0 z-10 -mx-4 mt-5 flex flex-col-reverse gap-2 border-t border-divider bg-background px-4 pb-safe-or-3 pt-3 sm:static sm:mx-0 sm:flex-row sm:items-center sm:justify-between sm:border-t-0 sm:bg-transparent sm:p-0">
              <Button
                type="button"
                variant="outline"
                disabled={busy || formBusy}
                onClick={onBack}
              >
                <HugeIcon icon={ArrowLeft01Icon} className="mr-1 size-4" aria-hidden="true" />
                {backLabel}
              </Button>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || formBusy}
                  onClick={onSkip}
                >
                  {t("skip")}
                </Button>
                <Button type="submit" disabled={busy || formBusy || !canSubmit}>
                  {busy || formBusy ? (
                    <HugeIcon icon={Loading03Icon} className="mr-2 size-4 animate-spin" />
                  ) : null}
                  {settingsT(
                    busy || formBusy ? "onboardingSaving" : "onboardingSave",
                  )}
                </Button>
              </div>
            </div>
          </>
        )}
      />
    </StepShell>
  );
}

export function OnboardingPageClient() {
  const t = useTranslations("OnboardingPage");
  const aiConsentT = useTranslations("AiDataConsent");
  const selfHostAiT = useTranslations("SelfHostAiOnboarding");
  const locale = useLocale();
  const settingsT = useTranslations("settings");
  const router = useRouter();
  const queryClient = useQueryClient();
  const runtimeCapabilities = useRuntimeCapabilities();
  const isSelfHost =
    runtimeCapabilities.data?.deployment === "self-host" ||
    Boolean(process.env.NEXT_PUBLIC_SELF_HOST_MODE);
  const totalSteps = isSelfHost ? SELF_HOST_TOTAL_STEPS : CLOUD_TOTAL_STEPS;
  const [step, setStep] = useState<OnboardingStep>(
    readOnboardingStepFromLocation,
  );
  const isNewUserQuery = useIsNewUser();
  const { mutateAsync: markNotNew } = useChangeIsNewUser(false);
  const aiConsent = useAiDataConsent({ enabled: !isSelfHost });
  const updateAiConsent = useUpdateAiDataConsent();
  const onboardingAllowed = isNewUserQuery.data !== false;
  const { data: profile } = useUserProfile(
    undefined,
    onboardingAllowed && step >= 2,
  );
  const { data: runProfile } = useUserProfile(
    ApiSportType.RUN,
    onboardingAllowed && step >= 6,
  );
  const { data: cyclingProfile } = useUserProfile(
    ApiSportType.CYCLING,
    onboardingAllowed && step >= 6,
  );
  const settingsQuery = useQuery({
    queryKey: queryKeys.user.settings(),
    queryFn: getUserSettings,
    staleTime: USER_SETTINGS_QUERY_STALE_TIME_MS,
    gcTime: USER_SETTINGS_QUERY_GC_TIME_MS,
    enabled: onboardingAllowed && step >= 3,
  });
  const {
    setActivitiesSportType,
    setDashboardSportType,
    setMapSportType,
    setPmcSportType,
    setPowerSportType,
    updateSetting,
  } = useStore();

  const [preferredSports, setPreferredSports] = useState<PreferredSport[]>([]);
  const [birthMonth, setBirthMonth] = useState(DEFAULT_BIRTH_MONTH);
  const [weight, setWeight] = useState("");
  const [height, setHeight] = useState("");
  const [timezone, setTimezone] = useState(defaultTimezone);
  const [unitSystem, setUnitSystem] = useState<UnitSystem>("metric");
  const [powerUnit, setPowerUnit] = useState<PowerUnit>("watts");
  const [timeFormat, setTimeFormat] = useState<TimeFormat>("24h");
  const [settingsHydrated, setSettingsHydrated] = useState(false);
  const [maxHR, setMaxHR] = useState("");
  const [restHR, setRestHR] = useState("");
  const [runFtp, setRunFtp] = useState("");
  const [cyclingFtp, setCyclingFtp] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isSelfHostAiSaving, setIsSelfHostAiSaving] = useState(false);
  const [aiConsentError, setAiConsentError] = useState<string | null>(null);
  const [setupSkipped, setSetupSkipped] = useState(false);
  const [completionMethod, setCompletionMethod] = useState<
    "skip" | "upload_later" | "uploaded" | "connected_provider"
  >("skip");
  const [hasUploadedImport, setHasUploadedImport] = useState(false);
  const [hasConnectedImportProvider, setHasConnectedImportProvider] =
    useState(false);
  const [completionPayload, setCompletionPayload] = useState<unknown>();
  const hasTrackedStartedRef = useRef(false);
  const hasTrackedAiConsentStepRef = useRef(false);
  const hasHydratedSettingsRef = useRef(false);
  const hasHydratedPreferredSportsRef = useRef(false);
  const hasHydratedProfileRef = useRef(false);
  const hasHydratedRunProfileRef = useRef(false);
  const hasHydratedCyclingProfileRef = useRef(false);
  const hasCompletedInSessionRef = useRef(false);
  const aiConsentDecisionInFlightRef = useRef(false);
  const hasContinuedRef = useRef(false);
  const scrollRegionRef = useRef<HTMLElement | null>(null);
  const dirtyFieldsRef = useRef({
    preferredSports: false,
    unitSystem: false,
    powerUnit: false,
    timeFormat: false,
    birthMonth: false,
    weight: false,
    height: false,
    maxHR: false,
    restHR: false,
    runFtp: false,
    cyclingFtp: false,
  });

  useSetPageTitle(t("intro.title"));

  useEffect(() => {
    scrollRegionRef.current?.scrollTo({ top: 0 });
  }, [step]);

  useEffect(() => {
    if (hasTrackedStartedRef.current) return;

    hasTrackedStartedRef.current = true;
    track("onboarding_started", getOnboardingStepProperties(step, totalSteps));
  }, [step, totalSteps]);

  useEffect(() => {
    track(
      "onboarding_step_viewed",
      getOnboardingStepProperties(step, totalSteps),
    );
  }, [step, totalSteps]);

  useEffect(() => {
    if (
      isSelfHost ||
      step !== CLOUD_TOTAL_STEPS ||
      hasTrackedAiConsentStepRef.current ||
      !aiConsent.data
    ) {
      return;
    }
    hasTrackedAiConsentStepRef.current = true;
    track("ai_consent_step_viewed", {
      source: "ONBOARDING",
      version: aiConsent.data.version,
      provider: aiConsent.data.provider,
    });
  }, [aiConsent.data, isSelfHost, step]);

  useEffect(() => {
    if (
      isNewUserQuery.isSuccess &&
      isNewUserQuery.data === false &&
      !hasCompletedInSessionRef.current &&
      completionPayload === undefined &&
      !isSaving
    ) {
      router.replace("/account");
    }
  }, [
    completionPayload,
    isNewUserQuery.data,
    isNewUserQuery.isSuccess,
    isSaving,
    router,
  ]);

  useEffect(() => {
    if (runtimeCapabilities.isLoading || typeof window === "undefined") return;
    const rawStep = new URLSearchParams(window.location.search).get(
      ONBOARDING_STEP_QUERY_PARAM,
    );
    if (step === 9 || isLegacyRemovedStepParam(rawStep)) {
      setStep(8);
      replaceOnboardingStepUrl(8, isSelfHost);
    }
  }, [isSelfHost, runtimeCapabilities.isLoading, step]);

  useEffect(() => {
    const onPopState = () => {
      setStep(readOnboardingStepFromLocation());
    };

    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (!settingsQuery.isSuccess || hasHydratedSettingsRef.current) return;

    hasHydratedSettingsRef.current = true;
    const nextUnitSystem = resolveOnboardingUnitSystem(
      settingsQuery.data?.UNIT_SYSTEM,
    );
    const nextPowerUnit = resolveOnboardingPowerUnit(
      settingsQuery.data?.POWER_UNIT,
    );
    const nextTimeFormat = resolveOnboardingTimeFormat(
      settingsQuery.data?.TIME_FORMAT,
    );
    if (
      !dirtyFieldsRef.current.unitSystem &&
      !dirtyFieldsRef.current.weight &&
      !dirtyFieldsRef.current.height
    ) {
      setUnitSystem(nextUnitSystem);
    }
    if (!dirtyFieldsRef.current.powerUnit) {
      setPowerUnit(nextPowerUnit);
    }
    if (!dirtyFieldsRef.current.timeFormat) {
      setTimeFormat(nextTimeFormat);
    }
    setSettingsHydrated(true);
  }, [settingsQuery.data, settingsQuery.isSuccess]);

  useEffect(() => {
    if (!profile || hasHydratedPreferredSportsRef.current) return;
    hasHydratedPreferredSportsRef.current = true;
    if (!dirtyFieldsRef.current.preferredSports) {
      setPreferredSports((current) =>
        current.length || !profile.preferredSports?.length
          ? current
          : profile.preferredSports,
      );
    }
  }, [profile]);

  useEffect(() => {
    if (!profile || hasHydratedProfileRef.current) return;
    if (!settingsHydrated) return;

    hasHydratedProfileRef.current = true;
    if (!dirtyFieldsRef.current.birthMonth) {
      setBirthMonth((current) => birthDateToMonth(profile.birthDate) || current);
    }
    if (!dirtyFieldsRef.current.weight) {
      setWeight(
        (current) =>
          current ||
          (profile.weight != null
            ? weightInputFromKilograms(profile.weight, unitSystem)
            : ""),
      );
    }
    if (!dirtyFieldsRef.current.height) {
      setHeight(
        (current) =>
          current ||
          (profile.height != null
            ? heightInputFromCentimeters(profile.height, unitSystem)
            : ""),
      );
    }
    setTimezone(profile.timezone || defaultTimezone());
    if (!dirtyFieldsRef.current.maxHR) {
      setMaxHR((current) => current || formatIntegerInput(profile.maxHeartRate));
    }
    if (!dirtyFieldsRef.current.restHR) {
      setRestHR(
        (current) => current || formatIntegerInput(profile.restingHeartRate),
      );
    }
  }, [profile, settingsHydrated, unitSystem]);

  useEffect(() => {
    if (!runProfile || hasHydratedRunProfileRef.current) return;

    hasHydratedRunProfileRef.current = true;
    if (!dirtyFieldsRef.current.runFtp) {
      setRunFtp((current) => current || formatIntegerInput(runProfile.ftp));
    }
  }, [runProfile]);

  useEffect(() => {
    if (!cyclingProfile || hasHydratedCyclingProfileRef.current) return;

    hasHydratedCyclingProfileRef.current = true;
    if (!dirtyFieldsRef.current.cyclingFtp) {
      setCyclingFtp(
        (current) => current || formatIntegerInput(cyclingProfile.ftp),
      );
    }
  }, [cyclingProfile]);

  const goToStep = (nextStep: OnboardingStep) => {
    setStep(nextStep);
    replaceOnboardingStepUrl(nextStep, isSelfHost);
  };

  const continueToHome = useCallback(() => {
    if (hasContinuedRef.current) return;
    hasContinuedRef.current = true;
    setCompletionPayload(undefined);
    router.replace(getOnboardingNextPathFromLocation());
  }, [router]);

  const handlePreferredSportsChange = (nextSports: PreferredSport[]) => {
    dirtyFieldsRef.current.preferredSports = true;
    setPreferredSports(nextSports);
  };

  const handleUnitSystemChange = (nextUnitSystem: UnitSystem) => {
    dirtyFieldsRef.current.unitSystem = true;
    if (nextUnitSystem === unitSystem) return;
    setWeight((current) =>
      convertWeightInput(current, unitSystem, nextUnitSystem),
    );
    setHeight((current) =>
      convertHeightInput(current, unitSystem, nextUnitSystem),
    );
    setUnitSystem(nextUnitSystem);
  };

  const handlePowerUnitChange = (nextPowerUnit: PowerUnit) => {
    dirtyFieldsRef.current.powerUnit = true;
    setPowerUnit(nextPowerUnit);
  };

  const handleTimeFormatChange = (nextTimeFormat: TimeFormat) => {
    dirtyFieldsRef.current.timeFormat = true;
    setTimeFormat(nextTimeFormat);
  };

  const handleBirthMonthChange = (nextValue: string) => {
    dirtyFieldsRef.current.birthMonth = true;
    setBirthMonth(nextValue);
  };

  const handleWeightChange = (nextValue: string) => {
    dirtyFieldsRef.current.weight = true;
    setWeight(nextValue);
  };

  const handleHeightChange = (nextValue: string) => {
    dirtyFieldsRef.current.height = true;
    setHeight(nextValue);
  };

  const handleMaxHRChange = (nextValue: string) => {
    dirtyFieldsRef.current.maxHR = true;
    setMaxHR(nextValue);
  };

  const handleRestHRChange = (nextValue: string) => {
    dirtyFieldsRef.current.restHR = true;
    setRestHR(nextValue);
  };

  const handleRunFtpChange = (nextValue: string) => {
    dirtyFieldsRef.current.runFtp = true;
    setRunFtp(nextValue);
  };

  const handleCyclingFtpChange = (nextValue: string) => {
    dirtyFieldsRef.current.cyclingFtp = true;
    setCyclingFtp(nextValue);
  };

  const canNext = useMemo(() => {
    if (step === 1) return true;
    if (step === 2) return preferredSports.length > 0;
    if (step === 3) return settingsHydrated;
    if (step === 4) return settingsHydrated;
    if (step === 5) return canProceedFromStep2({ maxHR, restHR });
    if (step === 6) return true;
    return false;
  }, [maxHR, preferredSports.length, restHR, settingsHydrated, step]);
  const finishOnboarding = async (
    completedVia: "skip" | "upload_later" | "uploaded" | "connected_provider",
    savedConsent: AiDataConsentStatus,
  ) => {
    try {
      setIsSaving(true);
      const result = await markNotNew();
      hasCompletedInSessionRef.current = true;
      queryClient.invalidateQueries({ queryKey: queryKeys.root.userProfile });
      track("onboarding_completed", {
        ...getOnboardingStepProperties(totalSteps, totalSteps),
        completion_method: completedVia,
        setup_skipped: setupSkipped,
        ai_enabled: savedConsent.granted,
        ai_consent_version: savedConsent.version,
      });
      toast.success(t("done.toast"));
      setCompletionPayload(result);
    } catch (error) {
      track("onboarding_failed", {
        ...getOnboardingStepProperties(step, totalSteps),
        action: "complete",
        completion_method: completedVia,
        error_name: error instanceof Error ? error.name : "UnknownError",
      });
      console.error("Failed to finish onboarding:", error);
      toast.error(error instanceof Error ? error.message : t("errors.save"));
    } finally {
      setIsSaving(false);
    }
  };

  const decideAiConsent = async (granted: boolean) => {
    if (aiConsentDecisionInFlightRef.current) return;
    aiConsentDecisionInFlightRef.current = true;
    setAiConsentError(null);
    setIsSaving(true);
    try {
      const savedConsent = await updateAiConsent.mutateAsync({
        granted,
        source: "ONBOARDING",
        locale,
      });
      track("onboarding_step_completed", {
        ...getOnboardingStepProperties(CLOUD_TOTAL_STEPS, totalSteps),
        granted,
      });
      await finishOnboarding(completionMethod, savedConsent);
    } catch (error) {
      setAiConsentError(
        isSelfHost ? selfHostAiT("error") : aiConsentT("error"),
      );
      track("onboarding_failed", {
        ...getOnboardingStepProperties(step, totalSteps),
        action: "save_ai_consent",
        error_name: error instanceof Error ? error.name : "UnknownError",
      });
    } finally {
      aiConsentDecisionInFlightRef.current = false;
      setIsSaving(false);
    }
  };

  const finishSelfHostAiSetup = async (
    result: SelfHostAiConfigurationResult,
  ) => {
    setAiConsentError(null);
    track("onboarding_step_completed", {
      ...getOnboardingStepProperties(8, totalSteps),
      ai_enabled: result.enabled,
      provider: result.provider,
    });
    await finishOnboarding(completionMethod, result.consent);
  };

  const skipSelfHostAiSetup = async () => {
    setAiConsentError(null);
    setIsSaving(true);
    try {
      const consent = await fetchAiDataConsentStatus();
      if (!consent) throw new Error(selfHostAiT("error"));
      track("onboarding_step_completed", {
        ...getOnboardingStepProperties(8, totalSteps),
        skipped: true,
        ai_enabled: consent.granted,
        provider: consent.provider,
      });
      await finishOnboarding(completionMethod, consent);
    } catch (error) {
      setAiConsentError(selfHostAiT("error"));
      track("onboarding_failed", {
        ...getOnboardingStepProperties(step, totalSteps),
        action: "skip_self_host_ai_setup",
        error_name: error instanceof Error ? error.name : "UnknownError",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const skipToAiConsent = () => {
    setSetupSkipped(true);
    setCompletionMethod("skip");
    track("onboarding_step_completed", {
      ...getOnboardingStepProperties(step, totalSteps),
      skipped: true,
    });
    goToStep(CLOUD_TOTAL_STEPS);
  };

  const saveBasics = async () => {
    const shouldSaveBirthMonth =
      Boolean(birthMonth) &&
      (dirtyFieldsRef.current.birthMonth || !profile?.birthDate);
    const weightRaw = weight.trim();
    const heightRaw = height.trim();
    const shouldSaveWeight =
      Boolean(weightRaw) &&
      (dirtyFieldsRef.current.weight || profile?.weight == null);
    const shouldSaveHeight =
      Boolean(heightRaw) &&
      (dirtyFieldsRef.current.height || profile?.height == null);

    const enteredWeight = safeNumber(weight);
    const enteredHeight = safeNumber(height);
    const weightNum =
      enteredWeight == null
        ? undefined
        : unitSystem === "imperial"
          ? enteredWeight * KILOGRAMS_PER_POUND
          : enteredWeight;
    const heightNum =
      enteredHeight == null
        ? undefined
        : unitSystem === "imperial"
          ? enteredHeight * CENTIMETERS_PER_INCH
          : enteredHeight;

    // Validate every submitted field before issuing any write (OB02).
    if (shouldSaveBirthMonth) {
      const age = birthMonthToAge(birthMonth);
      if (age == null || age < 8 || age > 100) {
        throw new Error(t("errors.birthMonth"));
      }
    }
    if (weightRaw) {
      if (weightNum == null || weightNum < 20 || weightNum > 300) {
        throw new Error(t("errors.weight"));
      }
    }
    if (heightRaw) {
      if (heightNum == null || heightNum < 80 || heightNum > 260) {
        throw new Error(t("errors.height"));
      }
    }

    const promises: Array<Promise<unknown>> = [];
    if (shouldSaveBirthMonth) {
      promises.push(
        replaceUserBodyMetrics(
          BodyMetricTypes.BIRTHDAY,
          [
            {
              effectiveDate: resolveOnboardingEffectiveDate(
                Boolean(profile?.birthDate),
                timezone,
              ),
              value: birthMonthToDate(birthMonth),
            },
          ],
          { preserveOtherDates: true },
        ),
      );
    }
    if (shouldSaveWeight && weightNum != null) {
      promises.push(
        replaceUserBodyMetrics(
          BodyMetricTypes.WEIGHT,
          [
            {
              effectiveDate: resolveOnboardingEffectiveDate(
                profile?.weight != null,
                timezone,
              ),
              value: String(Number(weightNum.toFixed(2))),
            },
          ],
          { preserveOtherDates: true },
        ),
      );
    }
    if (shouldSaveHeight && heightNum != null) {
      promises.push(
        replaceUserBodyMetrics(
          BodyMetricTypes.HEIGHT,
          [
            {
              effectiveDate: resolveOnboardingEffectiveDate(
                profile?.height != null,
                timezone,
              ),
              value: String(Number(heightNum.toFixed(2))),
            },
          ],
          { preserveOtherDates: true },
        ),
      );
    }
    if (!profile?.timezone && timezone.trim()) {
      promises.push(updateUserProfile({ timezone: timezone.trim() }));
    }
    await Promise.all(promises);
  };

  const saveDisplaySettings = async () => {
    await Promise.all([
      updateSetting("unit_system", unitSystem),
      updateSetting("power_unit", powerUnit),
      updateSetting("time_format", timeFormat),
    ]);
    await queryClient.invalidateQueries({
      queryKey: queryKeys.user.settings(),
    });
  };

  const saveHeartRate = async () => {
    const maxNum = safeNumber(maxHR);
    const restNum = safeNumber(restHR);
    if (maxNum == null || maxNum < 80 || maxNum > 240) {
      throw new Error(t("errors.maxHR"));
    }
    if (restNum == null || restNum < 30 || restNum > 120) {
      throw new Error(t("errors.restHR"));
    }
    if (maxNum - restNum < 40) {
      throw new Error(t("errors.heartRateGap"));
    }

    const shouldSaveMax =
      dirtyFieldsRef.current.maxHR || profile?.maxHeartRate == null;
    const shouldSaveRest =
      dirtyFieldsRef.current.restHR || profile?.restingHeartRate == null;
    const promises: Array<Promise<unknown>> = [];
    if (shouldSaveMax) {
      promises.push(
        replaceUserFitnessMetricManualHistory(
          "MAX_HR",
          [
            {
              effectiveDate: resolveOnboardingEffectiveDate(
                profile?.maxHeartRate != null,
                timezone,
              ),
              value: String(maxNum),
            },
          ],
          ApiSportType.UNKNOWN,
          { preserveOtherDates: true },
        ),
      );
    }
    if (shouldSaveRest) {
      promises.push(
        replaceUserFitnessMetricManualHistory(
          "RESTING_HR",
          [
            {
              effectiveDate: resolveOnboardingEffectiveDate(
                profile?.restingHeartRate != null,
                timezone,
              ),
              value: String(restNum),
            },
          ],
          ApiSportType.UNKNOWN,
          { preserveOtherDates: true },
        ),
      );
    }
    await Promise.all(promises);
  };

  const saveThresholds = async () => {
    const runFtpRaw = runFtp.trim();
    const cyclingFtpRaw = cyclingFtp.trim();
    const runFtpNum = safeNumber(runFtp);
    const cyclingFtpNum = safeNumber(cyclingFtp);

    // Reject invalid non-empty optional FTP instead of silently skipping (OB02).
    if (runFtpRaw && (runFtpNum == null || runFtpNum < 50 || runFtpNum > 600)) {
      throw new Error(t("errors.ftp"));
    }
    if (
      cyclingFtpRaw &&
      (cyclingFtpNum == null || cyclingFtpNum < 50 || cyclingFtpNum > 600)
    ) {
      throw new Error(t("errors.ftp"));
    }

    const shouldSaveRunFtp =
      Boolean(runFtpRaw) &&
      runFtpNum != null &&
      (dirtyFieldsRef.current.runFtp || runProfile?.ftp == null);
    const shouldSaveCyclingFtp =
      Boolean(cyclingFtpRaw) &&
      cyclingFtpNum != null &&
      (dirtyFieldsRef.current.cyclingFtp || cyclingProfile?.ftp == null);

    const promises: Array<Promise<unknown>> = [];
    if (shouldSaveRunFtp) {
      promises.push(
        replaceUserFitnessMetricManualHistory(
          "FTP",
          [
            {
              effectiveDate: resolveOnboardingEffectiveDate(
                runProfile?.ftp != null,
                timezone,
              ),
              value: String(runFtpNum),
            },
          ],
          ApiSportType.RUN,
          { preserveOtherDates: true },
        ),
      );
    }
    if (shouldSaveCyclingFtp) {
      promises.push(
        replaceUserFitnessMetricManualHistory(
          "FTP",
          [
            {
              effectiveDate: resolveOnboardingEffectiveDate(
                cyclingProfile?.ftp != null,
                timezone,
              ),
              value: String(cyclingFtpNum),
            },
          ],
          ApiSportType.CYCLING,
          { preserveOtherDates: true },
        ),
      );
    }
    await Promise.all(promises);
  };

  const handleNext = async () => {
    if (!canNext) return;
    try {
      setIsSaving(true);
      if (step === 2) {
        applyPreferredSportFilters(preferredSports, {
          setActivitiesSportType,
          setDashboardSportType,
          setMapSportType,
          setPmcSportType,
          setPowerSportType,
        });
        await updateUserProfile({ preferredSports });
      }
      if (step === 3) await saveDisplaySettings();
      if (step === 4) await saveBasics();
      if (step === 5) await saveHeartRate();
      if (step === 6) await saveThresholds();
      track("onboarding_step_completed", {
        ...getOnboardingStepProperties(step, totalSteps),
        preferred_sports_count: preferredSports.length,
      });
      if (step < 7) {
        goToStep((step + 1) as OnboardingStep);
      }
      if (step >= 2) {
        queryClient.invalidateQueries({ queryKey: queryKeys.root.userProfile });
      }
    } catch (error) {
      track("onboarding_failed", {
        ...getOnboardingStepProperties(step, totalSteps),
        action: "save_step",
        error_name: error instanceof Error ? error.name : "UnknownError",
      });
      console.error("Failed to save onboarding step:", error);
      toast.error(error instanceof Error ? error.message : t("errors.save"));
    } finally {
      setIsSaving(false);
    }
  };

  const onUploaded = () => {
    track(
      "onboarding_import_uploaded",
      getOnboardingStepProperties(7, totalSteps),
    );
    void invalidateActivityDerivedCaches(queryClient);
    setHasUploadedImport(true);
  };

  const footerActions =
    step === 1 ? (
      <div className="flex tablet:justify-end">
        <Button
          size="touch-sm"
          className="w-full sm:w-auto sm:min-w-32"
          disabled={isSaving}
          onClick={() => void handleNext()}
        >
          {t("buttons.getStarted")}
          {isSaving ? (
            <HugeIcon icon={Loading03Icon} data-icon="inline-end" className="animate-spin" />
          ) : (
            <HugeIcon icon={ArrowRight01Icon} data-icon="inline-end" />
          )}
        </Button>
      </div>
    ) : step < CLOUD_TOTAL_STEPS ? (
      <Navigation
        backLabel={t("buttons.back")}
        canNext={step === 7 ? true : canNext}
        isSaving={isSaving}
        nextLabel={
          step === 7
            ? t("buttons.toAiConsent")
            : step === 6
              ? t("buttons.toImport")
              : t("buttons.next")
        }
        onBack={() => goToStep(Math.max(1, step - 1) as OnboardingStep)}
        onNext={() => {
          if (step === 7) {
            const method = hasUploadedImport
              ? "uploaded"
              : hasConnectedImportProvider
                ? "connected_provider"
                : "upload_later";
            setCompletionMethod(method);
            track(
              "onboarding_step_completed",
              getOnboardingStepProperties(7, totalSteps),
            );
            goToStep(8);
            return;
          }
          void handleNext();
        }}
        showBack={step > 2}
      />
    ) : !isSelfHost ? (
      <OnboardingAiConsentActions
        acceptDisabled={
          aiConsent.isLoading ||
          !aiConsent.data ||
          aiConsent.data.state === "UNAVAILABLE"
        }
        backLabel={t("buttons.back")}
        busy={isSaving || updateAiConsent.isPending}
        onAccept={() => void decideAiConsent(true)}
        onBack={() => goToStep(7)}
        onDecline={() => void decideAiConsent(false)}
      />
    ) : null;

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
      <div className="mx-auto w-full max-w-7xl shrink-0 px-safe-or-4 pb-2 pt-3 sm:px-safe-or-6 tablet:pb-0 tablet:pt-6">
        <div className="mx-auto grid w-full max-w-5xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 sm:grid-cols-[1fr_2fr_1fr] sm:gap-4">
          <span aria-hidden="true" className="hidden sm:block" />
          <TopProgress currentStep={step} totalSteps={totalSteps} t={t} />
          <div className="flex justify-end">
            {step < CLOUD_TOTAL_STEPS ? (
              <Button
                variant="ghost"
                size="touch-sm"
                disabled={isSaving}
                onClick={skipToAiConsent}
              >
                {t("buttons.skipSetup")}
              </Button>
            ) : null}
          </div>
        </div>
      </div>
      <main
        ref={scrollRegionRef}
        data-onboarding-scroll-region
        className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain tablet:overflow-visible"
      >
        <div className="mx-auto flex w-full max-w-7xl flex-col px-safe-or-4 pb-4 pt-2 sm:px-safe-or-6 tablet:pb-4 tablet:pt-3">
          <div
            className={cn(
              "flex flex-col",
              step === 1 ? "pt-1 sm:pt-3" : "sm:pt-8",
            )}
          >
            {step === 1 ? (
              <IntroStep t={t} />
            ) : (
              <div className="mx-auto flex w-full max-w-4xl flex-col">
                {step <= 7 ? (
                  <p className="mb-3 text-sm text-muted-foreground sm:mb-4">
                    {t("setupHint")}
                  </p>
                ) : null}
                {step === 2 ? (
                  <SportStep
                    preferredSports={preferredSports}
                    setPreferredSports={handlePreferredSportsChange}
                    t={t}
                  />
                ) : null}
                {step === 3 ? (
                  <DisplayUnitsStep
                    disabled={!settingsHydrated}
                    powerUnit={powerUnit}
                    settingsT={settingsT}
                    setPowerUnit={handlePowerUnitChange}
                    setTimeFormat={handleTimeFormatChange}
                    setUnitSystem={handleUnitSystemChange}
                    t={t}
                    timeFormat={timeFormat}
                    timezone={timezone}
                    unitSystem={unitSystem}
                  />
                ) : null}
                {step === 4 ? (
                  <BasicsStep
                    birthMonth={birthMonth}
                    height={height}
                    measurementsDisabled={!settingsHydrated}
                    setBirthMonth={handleBirthMonthChange}
                    setHeight={handleHeightChange}
                    setWeight={handleWeightChange}
                    t={t}
                    unitSystem={unitSystem}
                    weight={weight}
                  />
                ) : null}
                {(step === 3 || step === 4) && settingsQuery.isError ? (
                  <div
                    role="alert"
                    className="mt-3 flex items-center justify-between gap-3 rounded-control-lg bg-destructive/10 px-4 py-3 text-sm text-destructive"
                  >
                    <span>{t("errors.save")}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void settingsQuery.refetch()}
                    >
                      {t("buttons.retry")}
                    </Button>
                  </div>
                ) : null}
                {step === 5 ? (
                  <HeartRateStep
                    birthMonth={birthMonth}
                    maxHR={maxHR}
                    restHR={restHR}
                    setMaxHR={handleMaxHRChange}
                    setRestHR={handleRestHRChange}
                    t={t}
                  />
                ) : null}
                {step === 6 ? (
                  <ThresholdStep
                    cyclingFtp={cyclingFtp}
                    runFtp={runFtp}
                    setCyclingFtp={handleCyclingFtpChange}
                    setRunFtp={handleRunFtpChange}
                    t={t}
                  />
                ) : null}
                {step === 7 ? (
                  <OnboardingImportStep
                    onConnectionStatusChange={setHasConnectedImportProvider}
                    onUploaded={onUploaded}
                  />
                ) : null}
                {step === 8 ? (
                  isSelfHost ? (
                    <SelfHostAiStep
                      backLabel={t("buttons.back")}
                      busy={
                        isSaving ||
                        isSelfHostAiSaving ||
                        updateAiConsent.isPending
                      }
                      error={aiConsentError}
                      onBack={() => goToStep(7)}
                      onConfigured={(result) =>
                        void finishSelfHostAiSetup(result)
                      }
                      onPendingChange={setIsSelfHostAiSaving}
                      onSkip={() => void skipSelfHostAiSetup()}
                      t={selfHostAiT}
                    />
                  ) : (
                    <AiConsentStep
                      error={aiConsentError}
                      recipient={
                        aiConsent.data?.provider
                          ? aiConsent.data.recipient
                          : aiConsentT("recipientUnknown")
                      }
                      t={aiConsentT}
                    />
                  )
                ) : null}
              </div>
            )}
          </div>
        </div>
      </main>
      {footerActions ? (
        <div
          data-onboarding-footer
          className="shrink-0 border-t border-divider bg-background px-safe-or-4 pb-safe-or-4 pt-3 tablet:border-t-0 tablet:bg-transparent tablet:px-safe-or-6 tablet:pb-6 tablet:pt-0"
        >
          <div
            className={cn(
              "mx-auto w-full",
              step === 1 ? "max-w-5xl" : "max-w-4xl",
            )}
          >
            {footerActions}
          </div>
        </div>
      ) : null}
      {completionPayload !== undefined ? (
        <OnboardingCompletionExtension
          payload={completionPayload}
          onContinue={continueToHome}
        />
      ) : null}
    </div>
  );
}

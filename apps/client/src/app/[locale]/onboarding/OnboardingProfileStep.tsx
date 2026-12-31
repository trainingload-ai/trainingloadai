"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import {
  ArrowDown01Icon,
  Bicycle01Icon,
  CloudUploadIcon,
  Dumbbell01Icon,
  InformationCircleIcon,
  Loading03Icon,
  RunningShoesIcon,
  SwimmingIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import {
  ONBOARDING_EXPERIENCE_LEVELS,
  type OnboardingExperienceLevel,
} from "@shared/onboarding-contract";
import type { PreferredSport } from "@/app/[locale]/(main)/_home/components/new-user-dialog-model";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

const ActivityUploadCard = dynamic(
  () =>
    import("@/components/activities/ActivityUploadCard").then(
      (module) => module.ActivityUploadCard,
    ),
  { ssr: false },
);

export type OnboardingUnitSystem = "metric" | "imperial";

const SPORT_CARDS: Array<{
  value: PreferredSport;
  icon: typeof RunningShoesIcon;
  labelKey: string;
}> = [
  { value: "RUN", icon: RunningShoesIcon, labelKey: "step1.sports.RUN.title" },
  {
    value: "CYCLING",
    icon: Bicycle01Icon,
    labelKey: "step1.sports.CYCLING.title",
  },
  { value: "SWIM", icon: SwimmingIcon, labelKey: "step1.sports.SWIM.title" },
  {
    value: "STRENGTH",
    icon: Dumbbell01Icon,
    labelKey: "step1.sports.STRENGTH.title",
  },
];

function providerDisplayName(provider: string): string {
  switch (provider) {
    case "intervals_icu":
    case "intervals-icu":
      return "Intervals.icu";
    case "strava":
      return "Strava";
    case "garmin":
      return "Garmin";
    case "garmin_china":
    case "garmin-china":
      return "Garmin China";
    case "suunto":
      return "Suunto";
    case "wahoo":
      return "Wahoo";
    default:
      return provider;
  }
}

export function OnboardingProfileStep({
  connectedProviders,
  hasUploadedImport,
  prefillAppliedCount,
  preferredSports,
  experienceLevel,
  unitSystem,
  settingsDisabled,
  birthMonth,
  height,
  weight,
  maxHR,
  restHR,
  runFtp,
  cyclingFtp,
  validationError,
  onToggleSport,
  onExperienceLevelChange,
  onUnitSystemChange,
  onBirthMonthChange,
  onHeightChange,
  onWeightChange,
  onMaxHRChange,
  onRestHRChange,
  onRunFtpChange,
  onCyclingFtpChange,
  onQuickFitUploaded,
}: {
  connectedProviders: string[];
  hasUploadedImport: boolean;
  prefillAppliedCount: number;
  preferredSports: PreferredSport[];
  experienceLevel: OnboardingExperienceLevel;
  unitSystem: OnboardingUnitSystem;
  settingsDisabled: boolean;
  birthMonth: string;
  height: string;
  weight: string;
  maxHR: string;
  restHR: string;
  runFtp: string;
  cyclingFtp: string;
  validationError: string | null;
  onToggleSport: (sport: PreferredSport) => void;
  onExperienceLevelChange: (level: OnboardingExperienceLevel) => void;
  onUnitSystemChange: (unit: OnboardingUnitSystem) => void;
  onBirthMonthChange: (value: string) => void;
  onHeightChange: (value: string) => void;
  onWeightChange: (value: string) => void;
  onMaxHRChange: (value: string) => void;
  onRestHRChange: (value: string) => void;
  onRunFtpChange: (value: string) => void;
  onCyclingFtpChange: (value: string) => void;
  onQuickFitUploaded: () => void;
}) {
  const t = useTranslations("OnboardingPage");
  const [showQuickFitUpload, setShowQuickFitUpload] = useState(false);

  const hasGarmin = connectedProviders.some(
    (p) => p === "garmin" || p === "garmin_china" || p === "garmin-china",
  );
  const asyncSyncProviders = connectedProviders.filter(
    (p) =>
      p === "strava" ||
      p === "suunto" ||
      p === "wahoo" ||
      p === "intervals_icu" ||
      p === "intervals-icu",
  );
  const showGarminHonestBanner = hasGarmin && asyncSyncProviders.length === 0 && !hasUploadedImport;
  const showSyncBanner = asyncSyncProviders.length > 0;
  const syncProviderNames = asyncSyncProviders.map(providerDisplayName).join(", ");

  const hasPrefilledPhysiology = Boolean(
    weight.trim() ||
      height.trim() ||
      maxHR.trim() ||
      restHR.trim() ||
      runFtp.trim() ||
      cyclingFtp.trim(),
  );

  return (
    <section className="rounded-surface border border-border bg-card p-4 text-card-foreground sm:p-6">
      <div className="space-y-3">
        {showSyncBanner ? (
          <div
            role="status"
            aria-live="polite"
            data-testid="onboarding-sync-banner"
            className="flex items-start gap-2.5 rounded-control-lg border border-border bg-muted/50 px-3.5 py-2.5 text-xs leading-5 text-foreground"
          >
            <HugeIcon
              icon={Loading03Icon}
              className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground"
              aria-hidden="true"
            />
            <span>
              {t("v2.step2.syncBanner", { providers: syncProviderNames })}
            </span>
          </div>
        ) : null}

        {showGarminHonestBanner ? (
          <div
            data-testid="onboarding-garmin-honest-banner"
            className="rounded-control-lg border border-border bg-muted/50 p-3.5 text-xs leading-5 text-foreground"
          >
            <div className="flex items-start gap-2.5">
              <HugeIcon
                icon={InformationCircleIcon}
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="font-medium text-foreground">
                  {t("v2.step2.garminNoticeTitle")}
                </p>
                <p className="text-muted-foreground">
                  {t("v2.step2.garminNoticeBody")}
                </p>
                <button
                  type="button"
                  onClick={() => setShowQuickFitUpload((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-control border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                >
                  <HugeIcon icon={CloudUploadIcon} className="size-3.5" aria-hidden="true" />
                  {t("v2.step2.garminQuickUploadButton")}
                </button>
              </div>
            </div>
            {showQuickFitUpload ? (
              <div className="mt-3 border-t border-border pt-3">
                <ActivityUploadCard
                  maxFiles={3}
                  cardTitle={t("step5.upload.title")}
                  description={t("step5.upload.description")}
                  buttonLabel={t("step5.upload.button")}
                  onUploaded={() => {
                    setShowQuickFitUpload(false);
                    onQuickFitUploaded();
                  }}
                  skipProgressAfterUpload
                />
              </div>
            ) : null}
          </div>
        ) : null}

        {prefillAppliedCount > 0 ? (
          <div
            data-testid="onboarding-prefill-badge"
            className="inline-flex items-center gap-1.5 rounded-control border border-border bg-muted/40 px-2.5 py-1 text-xs text-muted-foreground"
          >
            <HugeIcon icon={Tick02Icon} className="size-3.5 text-foreground" aria-hidden="true" />
            <span>{t("v2.step2.prefillBadge")}</span>
          </div>
        ) : null}
      </div>

      <div className="mt-3">
        <h1
          tabIndex={-1}
          data-onboarding-step-heading
          className="text-xl font-semibold tracking-tight text-foreground outline-none sm:text-2xl"
        >
          {t("v2.step2.title")}
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-6 text-muted-foreground">
          {t("v2.step2.subtitle")}
        </p>
      </div>

      <div className="mt-5 space-y-6">
        {/* 1. Primary Sports (multi-select) */}
        <fieldset className="space-y-2.5">
          <legend className="text-sm font-medium text-foreground">
            {t("v2.step2.sportsLabel")}
          </legend>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {SPORT_CARDS.map((sport) => {
              const selected = preferredSports.includes(sport.value);
              return (
                <button
                  key={sport.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onToggleSport(sport.value)}
                  className={cn(
                    "flex min-h-12 items-center gap-2.5 rounded-control-lg border px-3 py-2.5 text-left text-sm font-medium transition-colors",
                    selected
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-background text-foreground hover:bg-muted/60",
                  )}
                >
                  <HugeIcon
                    icon={sport.icon}
                    className="size-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="truncate">{t(sport.labelKey)}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* 2. Experience Level (3-option radio group) */}
        <fieldset className="space-y-2.5">
          <legend className="text-sm font-medium text-foreground">
            {t("v2.step2.experienceLabel")}
          </legend>
          <div className="grid gap-2.5 sm:grid-cols-3">
            {ONBOARDING_EXPERIENCE_LEVELS.map((level) => {
              const selected = experienceLevel === level;
              return (
                <button
                  key={level}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onExperienceLevelChange(level)}
                  className={cn(
                    "flex min-h-12 flex-col items-start justify-center rounded-control-lg border px-3.5 py-2.5 text-left transition-colors",
                    selected
                      ? "border-foreground bg-muted/70 text-foreground"
                      : "border-border bg-background text-foreground hover:bg-muted/40",
                  )}
                >
                  <span className="text-sm font-medium">
                    {t(`v2.step2.experience.${level}.label`)}
                  </span>
                  <span className="mt-0.5 text-xs text-muted-foreground">
                    {t(`v2.step2.experience.${level}.desc`)}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* 3. Unit System (2-option radio group) */}
        <fieldset className="space-y-2.5">
          <legend className="text-sm font-medium text-foreground">
            {t("v2.step2.unitLabel")}
          </legend>
          <div className="grid grid-cols-2 gap-2.5 sm:max-w-md">
            {(["metric", "imperial"] as const).map((unit) => {
              const selected = unitSystem === unit;
              return (
                <button
                  key={unit}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={settingsDisabled}
                  onClick={() => onUnitSystemChange(unit)}
                  className={cn(
                    "flex min-h-12 flex-col items-start justify-center rounded-control-lg border px-3.5 py-2 text-left transition-colors disabled:opacity-60",
                    selected
                      ? "border-foreground bg-muted/70 text-foreground"
                      : "border-border bg-background text-foreground hover:bg-muted/40",
                  )}
                >
                  <span className="text-sm font-medium">
                    {t(`v2.step2.units.${unit}.label`)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t(`v2.step2.units.${unit}.desc`)}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* Optional Physiology Disclosure (deferred/collapsed unless prefilled) */}
        <details
          open={hasPrefilledPhysiology}
          className="group rounded-control-lg border border-border bg-muted/20"
        >
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-medium text-foreground">
            <span>{t("v2.step2.optionalPhysiologyTitle")}</span>
            <HugeIcon
              icon={ArrowDown01Icon}
              className="size-4 text-muted-foreground transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <div className="grid gap-4 border-t border-border px-4 py-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="onboarding-weight">
                {t("v2.step2.weightLabel", {
                  unit: unitSystem === "imperial" ? "lb" : "kg",
                })}
              </Label>
              <Input
                id="onboarding-weight"
                name="weight"
                type="text"
                inputMode="decimal"
                enterKeyHint="next"
                value={weight}
                onChange={(e) => onWeightChange(e.target.value)}
                placeholder={unitSystem === "imperial" ? "150" : "68"}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="onboarding-height">
                {t("v2.step2.heightLabel", {
                  unit: unitSystem === "imperial" ? "in" : "cm",
                })}
              </Label>
              <Input
                id="onboarding-height"
                name="height"
                type="text"
                inputMode="decimal"
                enterKeyHint="next"
                value={height}
                onChange={(e) => onHeightChange(e.target.value)}
                placeholder={unitSystem === "imperial" ? "69" : "175"}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="onboarding-birth-month">
                {t("v2.step2.birthMonthLabel")}
              </Label>
              <Input
                id="onboarding-birth-month"
                name="birthMonth"
                type="month"
                value={birthMonth}
                onChange={(e) => onBirthMonthChange(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1.5">
                <Label htmlFor="onboarding-max-hr">
                  {t("v2.step2.maxHrLabel")}
                </Label>
                <Input
                  id="onboarding-max-hr"
                  name="maxHR"
                  type="text"
                  inputMode="numeric"
                  enterKeyHint="next"
                  value={maxHR}
                  onChange={(e) => onMaxHRChange(e.target.value)}
                  placeholder="188"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="onboarding-rest-hr">
                  {t("v2.step2.restHrLabel")}
                </Label>
                <Input
                  id="onboarding-rest-hr"
                  name="restHR"
                  type="text"
                  inputMode="numeric"
                  enterKeyHint="next"
                  value={restHR}
                  onChange={(e) => onRestHRChange(e.target.value)}
                  placeholder="52"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="onboarding-run-ftp">
                {t("v2.step2.runFtpLabel")}
              </Label>
              <Input
                id="onboarding-run-ftp"
                name="runFtp"
                type="text"
                inputMode="numeric"
                enterKeyHint="next"
                value={runFtp}
                onChange={(e) => onRunFtpChange(e.target.value)}
                placeholder="260"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="onboarding-cycling-ftp">
                {t("v2.step2.cyclingFtpLabel")}
              </Label>
              <Input
                id="onboarding-cycling-ftp"
                name="cyclingFtp"
                type="text"
                inputMode="numeric"
                enterKeyHint="done"
                value={cyclingFtp}
                onChange={(e) => onCyclingFtpChange(e.target.value)}
                placeholder="240"
              />
            </div>
          </div>
        </details>

        {validationError ? (
          <div
            role="alert"
            aria-live="polite"
            className="rounded-control-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
          >
            {validationError}
          </div>
        ) : null}
      </div>
    </section>
  );
}

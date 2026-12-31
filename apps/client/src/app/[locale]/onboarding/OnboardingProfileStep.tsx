"use client";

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
import { LazyFileUploadDialog } from "@/components/activities/LazyFileUploadDialog";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { cn } from "@/lib/utils";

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
  const publicDemo = usePublicDemo();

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
  const showGarminHonestBanner =
    hasGarmin && asyncSyncProviders.length === 0 && !hasUploadedImport;
  const showSyncStatus = asyncSyncProviders.length > 0;
  const syncProviderNames = asyncSyncProviders
    .map(providerDisplayName)
    .join(", ");

  const physiologySummaryParts: string[] = [];
  if (weight.trim()) {
    physiologySummaryParts.push(
      `${weight.trim()} ${unitSystem === "imperial" ? "lb" : "kg"}`,
    );
  }
  if (height.trim()) {
    physiologySummaryParts.push(
      `${height.trim()} ${unitSystem === "imperial" ? "in" : "cm"}`,
    );
  }
  if (restHR.trim()) {
    physiologySummaryParts.push(`RHR ${restHR.trim()}`);
  }
  if (maxHR.trim()) {
    physiologySummaryParts.push(`MaxHR ${maxHR.trim()}`);
  }
  const ftpSummary = cyclingFtp.trim() || runFtp.trim();
  if (ftpSummary) {
    physiologySummaryParts.push(`FTP ${ftpSummary} W`);
  }

  return (
    <section className="text-card-foreground sm:rounded-surface sm:bg-card sm:p-8 sm:shadow-card">
      <div>
        <h1
          tabIndex={-1}
          data-onboarding-step-heading
          className="text-display font-semibold tracking-tight text-foreground outline-none"
        >
          {t("v2.step2.title")}
        </h1>
        <p className="mt-2 text-body text-muted-foreground">
          {t("v2.step2.subtitle")}
        </p>

        {/* Single-line borderless/bg-less status merging sync + auto-prefill */}
        {showSyncStatus || prefillAppliedCount > 0 ? (
          <div
            role="status"
            aria-live="polite"
            data-testid={
              showSyncStatus
                ? "onboarding-sync-banner"
                : "onboarding-prefill-badge"
            }
            className="mt-3 flex items-center gap-2 text-caption text-muted-foreground"
          >
            {showSyncStatus ? (
              <HugeIcon
                icon={Loading03Icon}
                className="size-4 shrink-0 animate-spin text-muted-foreground"
                aria-hidden="true"
              />
            ) : (
              <HugeIcon
                icon={Tick02Icon}
                className="size-4 shrink-0 text-brand-text"
                aria-hidden="true"
              />
            )}
            <span>
              {showSyncStatus && prefillAppliedCount > 0
                ? `${t("v2.step2.syncBanner", { providers: syncProviderNames })} · ${t("v2.step2.prefillBadge")}`
                : showSyncStatus
                  ? t("v2.step2.syncBanner", { providers: syncProviderNames })
                  : t("v2.step2.prefillBadge")}
            </span>
          </div>
        ) : null}

        {showGarminHonestBanner ? (
          <div
            data-testid="onboarding-garmin-honest-banner"
            className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-card bg-muted/45 p-4 text-caption text-foreground"
          >
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <HugeIcon
                icon={InformationCircleIcon}
                className="mt-1 size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-1">
                <p className="font-medium text-foreground">
                  {t("v2.step2.garminNoticeTitle")}
                </p>
                <p className="text-muted-foreground">
                  {t("v2.step2.garminNoticeBody")}
                </p>
              </div>
            </div>
            <LazyFileUploadDialog
              disabled={publicDemo.active}
              maxFiles={3}
              onUploaded={onQuickFitUploaded}
              skipProgressAfterUpload
              trigger={
                <button
                  type="button"
                  disabled={publicDemo.active}
                  className="inline-flex h-8 shrink-0 items-center gap-2 rounded-control bg-secondary px-3 text-caption font-medium text-secondary-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <HugeIcon
                    icon={CloudUploadIcon}
                    className="size-4"
                    aria-hidden="true"
                  />
                  <span>{t("v2.step2.garminQuickUploadButton")}</span>
                </button>
              }
            />
          </div>
        ) : null}
      </div>

      <div className="mt-8 space-y-8">
        {/* 1. Primary Sports (multi-select) */}
        <div
          role="group"
          aria-labelledby="onboarding-sports-label"
          className="flex flex-col gap-3"
        >
          <div
            id="onboarding-sports-label"
            className="text-body font-medium text-foreground"
          >
            {t("v2.step2.sportsLabel")}
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {SPORT_CARDS.map((sport) => {
              const selected = preferredSports.includes(sport.value);
              return (
                <button
                  key={sport.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onToggleSport(sport.value)}
                  className={cn(
                    "relative flex h-12 items-center justify-between gap-2 rounded-control-lg px-4 py-3 text-left text-body font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selected
                      ? "bg-brand-soft text-foreground"
                      : "bg-muted/45 text-foreground hover:bg-muted/70",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <HugeIcon
                      icon={sport.icon}
                      className={cn(
                        "size-4 shrink-0",
                        selected ? "text-brand-text" : "text-muted-foreground",
                      )}
                      aria-hidden="true"
                    />
                    <span className="truncate">{t(sport.labelKey)}</span>
                  </span>
                  {selected ? (
                    <HugeIcon
                      icon={Tick02Icon}
                      className="size-4 shrink-0 text-brand-text"
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Experience Level (3-option radio group) */}
        <div
          role="radiogroup"
          aria-labelledby="onboarding-experience-label"
          className="flex flex-col gap-3"
        >
          <div
            id="onboarding-experience-label"
            className="text-body font-medium text-foreground"
          >
            {t("v2.step2.experienceLabel")}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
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
                    "relative flex flex-col items-start justify-center rounded-control-lg px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selected
                      ? "bg-brand-soft text-foreground"
                      : "bg-muted/45 text-foreground hover:bg-muted/70",
                  )}
                >
                  <span className="flex w-full items-center justify-between gap-2 text-body font-medium">
                    <span>{t(`v2.step2.experience.${level}.label`)}</span>
                    {selected ? (
                      <HugeIcon
                        icon={Tick02Icon}
                        className="size-4 shrink-0 text-brand-text"
                        aria-hidden="true"
                      />
                    ) : null}
                  </span>
                  <span className="mt-1 text-caption text-muted-foreground">
                    {t(`v2.step2.experience.${level}.desc`)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Unit System (Segmented Control — auto-width) */}
        <div
          role="radiogroup"
          aria-labelledby="onboarding-unit-label"
          className="flex flex-col items-start gap-3"
        >
          <div
            id="onboarding-unit-label"
            className="text-body font-medium text-foreground"
          >
            {t("v2.step2.unitLabel")}
          </div>
          <div className="inline-flex rounded-control-lg bg-muted/60 p-1">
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
                    "rounded-control px-4 py-2 text-body font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                    selected
                      ? "bg-card text-foreground shadow-card"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t(`v2.step2.units.${unit}.label`)}
                </button>
              );
            })}
          </div>
        </div>

        {/* 4. Optional Physiology Accordion (default collapsed single row) */}
        <details
          data-testid="onboarding-physiology-accordion"
          className="group rounded-card bg-muted/45 px-4 py-3 sm:px-5"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-1 text-left">
            <div className="min-w-0">
              <div className="text-body font-medium text-foreground">
                {t("v2.step2.optionalPhysiologyTitle")}
              </div>
              {physiologySummaryParts.length > 0 ? (
                <div
                  data-testid="onboarding-physiology-summary-pill"
                  className="mt-1 truncate text-caption text-muted-foreground"
                >
                  {physiologySummaryParts.join(" · ")}
                </div>
              ) : null}
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 text-caption text-muted-foreground">
              <span>{t("v2.step2.editPhysiology")}</span>
              <HugeIcon
                icon={ArrowDown01Icon}
                className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </span>
          </summary>

          <div className="mt-4 grid gap-x-4 gap-y-5 pb-2 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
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
                className="h-10 bg-card text-body"
              />
            </div>

            <div className="flex flex-col gap-2">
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
                className="h-10 bg-card text-body"
              />
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="onboarding-birth-month">
                {t("v2.step2.birthMonthLabel")}
              </Label>
              <Input
                id="onboarding-birth-month"
                name="birthMonth"
                type="text"
                inputMode="numeric"
                maxLength={7}
                enterKeyHint="next"
                value={birthMonth}
                onChange={(e) => onBirthMonthChange(e.target.value)}
                placeholder="1995-09"
                className="h-10 bg-card text-body tabular-nums"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-2">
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
                  className="h-10 bg-card text-body tabular-nums"
                />
              </div>
              <div className="flex flex-col gap-2">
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
                  className="h-10 bg-card text-body tabular-nums"
                />
              </div>
            </div>

            <div className="flex flex-col gap-2">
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
                className="h-10 bg-card text-body tabular-nums"
              />
            </div>

            <div className="flex flex-col gap-2">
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
                className="h-10 bg-card text-body tabular-nums"
              />
            </div>
          </div>
        </details>

        {validationError ? (
          <div
            role="alert"
            aria-live="polite"
            className="rounded-control-lg bg-destructive/10 px-4 py-3 text-body text-destructive"
          >
            {validationError}
          </div>
        ) : null}
      </div>
    </section>
  );
}

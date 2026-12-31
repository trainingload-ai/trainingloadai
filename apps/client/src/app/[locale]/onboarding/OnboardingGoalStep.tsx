"use client";

import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import {
  ArrowDown01Icon,
  Brain02Icon,
  Calendar03Icon,
  InformationCircleIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import {
  ONBOARDING_CONSTRAINT_TAGS,
  ONBOARDING_PRIMARY_GOALS,
  type OnboardingConstraintTag,
  type OnboardingPrimaryGoal,
  type OnboardingTargetRaceSportType,
} from "@shared/onboarding-contract";
import { AiDataConsentDisclosure } from "@/components/ai-consent/AiDataConsentDisclosure";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { SelfHostAiConfigurationResult } from "@/app/[locale]/(main)/settings/component/SelfHostAiSettings";

const SelfHostAiSettings = dynamic(
  () =>
    import("@/app/[locale]/(main)/settings/component/SelfHostAiSettings").then(
      (module) => module.SelfHostAiSettings,
    ),
  { ssr: false },
);

const WEEKLY_DAY_OPTIONS = [1, 2, 3, 4, 5, 6, 7] as const;
const RACE_SPORTS: readonly OnboardingTargetRaceSportType[] = [
  "RUN",
  "CYCLING",
  "SWIM",
  "TRIATHLON",
  "OTHER",
];

export type OnboardingTargetRaceDraft = {
  title: string;
  sportType: OnboardingTargetRaceSportType;
  startDate: string;
  distanceKm: string;
  targetTime: string;
};

export function OnboardingGoalStep({
  primaryGoals,
  weeklyTrainingDays,
  constraints,
  freeTextNote,
  targetRace,
  isSelfHost,
  selfHostAiEnabled,
  aiConsentRecipient,
  aiConsentError,
  validationError,
  onToggleGoal,
  onWeeklyDaysChange,
  onToggleConstraint,
  onFreeTextNoteChange,
  onTargetRaceChange,
  onSelfHostAiConfigured,
  onSelfHostAiPendingChange,
}: {
  primaryGoals: OnboardingPrimaryGoal[];
  weeklyTrainingDays: number;
  constraints: OnboardingConstraintTag[];
  freeTextNote: string;
  targetRace: OnboardingTargetRaceDraft;
  isSelfHost: boolean;
  selfHostAiEnabled: boolean;
  aiConsentRecipient: string;
  aiConsentError: string | null;
  validationError: string | null;
  onToggleGoal: (goal: OnboardingPrimaryGoal) => void;
  onWeeklyDaysChange: (days: number) => void;
  onToggleConstraint: (tag: OnboardingConstraintTag) => void;
  onFreeTextNoteChange: (note: string) => void;
  onTargetRaceChange: (patch: Partial<OnboardingTargetRaceDraft>) => void;
  onSelfHostAiConfigured: (result: SelfHostAiConfigurationResult) => void;
  onSelfHostAiPendingChange: (pending: boolean) => void;
}) {
  const t = useTranslations("OnboardingPage");
  const aiConsentT = useTranslations("AiDataConsent");
  const selfHostAiT = useTranslations("SelfHostAiSettings");
  const showTargetRaceFields = primaryGoals.includes("upcoming_race");

  return (
    <section className="rounded-surface border border-border bg-card p-4 text-card-foreground sm:p-6">
      <div>
        <h1
          tabIndex={-1}
          data-onboarding-step-heading
          className="text-xl font-semibold tracking-tight text-foreground outline-none sm:text-2xl"
        >
          {t("v2.step3.title")}
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm leading-6 text-muted-foreground">
          {t("v2.step3.subtitle")}
        </p>
      </div>

      <div className="mt-5 space-y-6">
        {/* 1. Primary Goals (up to 2) */}
        <fieldset className="space-y-2.5">
          <legend className="text-sm font-medium text-foreground">
            {t("v2.step3.goalsLabel")}
          </legend>
          <p className="text-xs text-muted-foreground">
            {t("v2.step3.goalsHint")}
          </p>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {ONBOARDING_PRIMARY_GOALS.map((goal) => {
              const selected = primaryGoals.includes(goal);
              const disabled = !selected && primaryGoals.length >= 2;
              return (
                <button
                  key={goal}
                  type="button"
                  aria-pressed={selected}
                  disabled={disabled}
                  onClick={() => onToggleGoal(goal)}
                  className={cn(
                    "flex min-h-12 flex-col items-start justify-center rounded-control-lg border px-3.5 py-2.5 text-left transition-colors disabled:opacity-45",
                    selected
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-background text-foreground hover:bg-muted/60",
                  )}
                >
                  <span className="text-sm font-medium">
                    {t(`v2.step3.goals.${goal}.label`)}
                  </span>
                  <span
                    className={cn(
                      "mt-0.5 text-xs",
                      selected
                        ? "text-background/80"
                        : "text-muted-foreground",
                    )}
                  >
                    {t(`v2.step3.goals.${goal}.desc`)}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* Optional Target Race (only when upcoming_race selected) */}
        {showTargetRaceFields ? (
          <fieldset
            data-testid="onboarding-target-race-fields"
            className="space-y-3 rounded-control-lg border border-border bg-muted/25 p-4"
          >
            <legend className="flex items-center gap-1.5 px-1 text-sm font-medium text-foreground">
              <HugeIcon icon={Calendar03Icon} className="size-4" aria-hidden="true" />
              <span>{t("v2.step3.targetRace.title")}</span>
            </legend>
            <p className="text-xs text-muted-foreground">
              {t("v2.step3.targetRace.hint")}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="onboarding-race-title">
                  {t("v2.step3.targetRace.nameLabel")}
                </Label>
                <Input
                  id="onboarding-race-title"
                  name="raceTitle"
                  type="text"
                  maxLength={120}
                  enterKeyHint="next"
                  value={targetRace.title}
                  onChange={(e) =>
                    onTargetRaceChange({ title: e.target.value })
                  }
                  placeholder={t("v2.step3.targetRace.namePlaceholder")}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="onboarding-race-date">
                  {t("v2.step3.targetRace.dateLabel")}
                </Label>
                <Input
                  id="onboarding-race-date"
                  name="raceDate"
                  type="date"
                  value={targetRace.startDate}
                  onChange={(e) =>
                    onTargetRaceChange({ startDate: e.target.value })
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="onboarding-race-sport">
                  {t("v2.step3.targetRace.sportLabel")}
                </Label>
                <select
                  id="onboarding-race-sport"
                  name="raceSport"
                  value={targetRace.sportType}
                  onChange={(e) =>
                    onTargetRaceChange({
                      sportType: e.target
                        .value as OnboardingTargetRaceSportType,
                    })
                  }
                  className="flex h-10 w-full rounded-control border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {RACE_SPORTS.map((sport) => (
                    <option key={sport} value={sport}>
                      {t(`v2.step3.targetRace.sports.${sport}`)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <Label htmlFor="onboarding-race-distance">
                    {t("v2.step3.targetRace.distanceLabel")}
                  </Label>
                  <Input
                    id="onboarding-race-distance"
                    name="raceDistanceKm"
                    type="text"
                    inputMode="decimal"
                    enterKeyHint="next"
                    value={targetRace.distanceKm}
                    onChange={(e) =>
                      onTargetRaceChange({ distanceKm: e.target.value })
                    }
                    placeholder="21.1"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="onboarding-race-target-time">
                    {t("v2.step3.targetRace.targetTimeLabel")}
                  </Label>
                  <Input
                    id="onboarding-race-target-time"
                    name="raceTargetTime"
                    type="text"
                    enterKeyHint="done"
                    value={targetRace.targetTime}
                    onChange={(e) =>
                      onTargetRaceChange({ targetTime: e.target.value })
                    }
                    placeholder="1:45:00"
                  />
                </div>
              </div>
            </div>
          </fieldset>
        ) : null}

        {/* 2. Weekly Training Days */}
        <fieldset className="space-y-2.5">
          <legend className="text-sm font-medium text-foreground">
            {t("v2.step3.weeklyDaysLabel")}
          </legend>
          <div className="grid grid-cols-7 gap-1.5 sm:max-w-md">
            {WEEKLY_DAY_OPTIONS.map((days) => {
              const selected = weeklyTrainingDays === days;
              return (
                <button
                  key={days}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onWeeklyDaysChange(days)}
                  className={cn(
                    "flex min-h-11 items-center justify-center rounded-control border text-sm font-medium tabular-nums transition-colors",
                    selected
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-background text-foreground hover:bg-muted/60",
                  )}
                >
                  {days}
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* 3. Constraints / Injuries */}
        <fieldset className="space-y-2.5">
          <legend className="text-sm font-medium text-foreground">
            {t("v2.step3.constraintsLabel")}
          </legend>
          <div className="flex flex-wrap gap-2">
            {ONBOARDING_CONSTRAINT_TAGS.map((tag) => {
              const selected = constraints.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onToggleConstraint(tag)}
                  className={cn(
                    "min-h-9 rounded-control border px-3 py-1.5 text-xs font-medium transition-colors",
                    selected
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-background text-foreground hover:bg-muted/60",
                  )}
                >
                  {t(`v2.step3.constraints.${tag}`)}
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* 4. Optional Free-Text Note */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="onboarding-free-note">
              {t("v2.step3.noteLabel")}
            </Label>
            <span className="text-xs tabular-nums text-muted-foreground">
              {freeTextNote.length}/400
            </span>
          </div>
          <textarea
            id="onboarding-free-note"
            name="freeTextNote"
            rows={2}
            maxLength={400}
            value={freeTextNote}
            onChange={(e) => onFreeTextNoteChange(e.target.value)}
            placeholder={t("v2.step3.notePlaceholder")}
            className="w-full resize-y rounded-control border border-input bg-background px-3 py-2 text-sm leading-6 text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <HugeIcon icon={Brain02Icon} className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t("v2.step3.memoryNotice")}</span>
          </p>
        </div>

        {/* Deployment-aware completion disclosure (Item 679) */}
        {isSelfHost ? (
          !selfHostAiEnabled ? (
            <details className="group rounded-control-lg border border-border bg-muted/25">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-medium text-foreground">
                <span className="flex items-center gap-2">
                  <HugeIcon
                    icon={InformationCircleIcon}
                    className="size-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span>{selfHostAiT("onboardingTitle")}</span>
                </span>
                <HugeIcon
                  icon={ArrowDown01Icon}
                  className="size-4 text-muted-foreground transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <div className="border-t border-border p-4">
                <SelfHostAiSettings
                  surface="onboarding"
                  onConfigured={onSelfHostAiConfigured}
                  onPendingChange={onSelfHostAiPendingChange}
                />
              </div>
            </details>
          ) : null
        ) : (
          <details
            data-testid="onboarding-ai-consent-box"
            className="group rounded-control-lg border border-border bg-muted/25"
          >
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-xs leading-5 text-muted-foreground">
              <span>
                <strong className="font-medium text-foreground">
                  {aiConsentT("title")}
                </strong>
                {" · "}
                {t("v2.step3.cloudConsentSummary", {
                  recipient: aiConsentRecipient,
                })}
              </span>
              <HugeIcon
                icon={ArrowDown01Icon}
                className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="border-t border-border px-4 py-3">
              <AiDataConsentDisclosure recipient={aiConsentRecipient} />
            </div>
          </details>
        )}

        {validationError || aiConsentError ? (
          <div
            role="alert"
            aria-live="polite"
            className="rounded-control-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
          >
            {validationError ?? aiConsentError}
          </div>
        ) : null}
      </div>
    </section>
  );
}

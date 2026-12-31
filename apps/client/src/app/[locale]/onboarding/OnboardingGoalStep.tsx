"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import {
  ArrowDown01Icon,
  Brain02Icon,
  Calendar03Icon,
  Cancel01Icon,
  InformationCircleIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import {
  ONBOARDING_PRIMARY_GOALS,
  type OnboardingPrimaryGoal,
  type OnboardingTargetRaceSportType,
} from "@shared/onboarding-contract";
import { AiDataConsentDisclosure } from "@/components/ai-consent/AiDataConsentDisclosure";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { SelfHostAiConfigurationResult } from "@/app/[locale]/(main)/settings/component/SelfHostAiSettings";

function parseIsoLocalDate(value: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return undefined;
  }
  return parsed;
}

function formatIsoLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const SelfHostAiSettings = dynamic(
  () =>
    import("@/app/[locale]/(main)/settings/component/SelfHostAiSettings").then(
      (module) => module.SelfHostAiSettings,
    ),
  { ssr: false },
);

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
  freeTextNote,
  targetRace,
  isSelfHost,
  selfHostAiEnabled,
  aiConsentRecipient,
  onToggleGoal,
  onFreeTextNoteChange,
  onTargetRaceChange,
  onSelfHostAiConfigured,
  onSelfHostAiPendingChange,
}: {
  primaryGoals: OnboardingPrimaryGoal[];
  freeTextNote: string;
  targetRace: OnboardingTargetRaceDraft;
  isSelfHost: boolean;
  selfHostAiEnabled: boolean;
  aiConsentRecipient: string;
  onToggleGoal: (goal: OnboardingPrimaryGoal) => void;
  onFreeTextNoteChange: (note: string) => void;
  onTargetRaceChange: (patch: Partial<OnboardingTargetRaceDraft>) => void;
  onSelfHostAiConfigured: (result: SelfHostAiConfigurationResult) => void;
  onSelfHostAiPendingChange: (pending: boolean) => void;
}) {
  const t = useTranslations("OnboardingPage");
  const aiConsentT = useTranslations("AiDataConsent");
  const selfHostAiT = useTranslations("SelfHostAiSettings");
  const [raceDateOpen, setRaceDateOpen] = useState(false);
  const showTargetRaceFields = primaryGoals.includes("upcoming_race");
  const selectedRaceDate = parseIsoLocalDate(targetRace.startDate);
  const currentYear = new Date().getFullYear();
  const calendarStartMonth = new Date(currentYear - 1, 0, 1);
  const calendarEndMonth = new Date(currentYear + 5, 11, 31);

  return (
    <section className="text-card-foreground sm:rounded-surface sm:bg-card sm:p-8 sm:shadow-card">
      <div>
        <h1
          tabIndex={-1}
          data-onboarding-step-heading
          className="text-display font-semibold tracking-tight text-foreground outline-none"
        >
          {t("v2.step3.title")}
        </h1>
        <p className="mt-2 text-body text-muted-foreground">
          {t("v2.step3.subtitle")}
        </p>
      </div>

      <div className="mt-8 space-y-8">
        {/* 1. Primary Goals (up to 2) + Conditional Target Race directly underneath */}
        <div
          role="group"
          aria-labelledby="onboarding-goals-label"
          className="flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div
              id="onboarding-goals-label"
              className="text-body font-medium text-foreground"
            >
              {t("v2.step3.goalsLabel")}
            </div>
            <span className="text-caption text-muted-foreground">
              {t("v2.step3.goalsHint")}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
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
                    "relative flex flex-col items-start justify-center rounded-control-lg px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-45",
                    selected
                      ? "bg-brand-soft text-foreground"
                      : "bg-muted/45 text-foreground hover:bg-muted/70",
                  )}
                >
                  <span className="flex w-full items-center justify-between gap-2 text-body font-medium">
                    <span>{t(`v2.step3.goals.${goal}.label`)}</span>
                    {selected ? (
                      <HugeIcon
                        icon={Tick02Icon}
                        className="size-4 shrink-0 text-brand-text"
                        aria-hidden="true"
                      />
                    ) : null}
                  </span>
                  <span className="mt-1 text-caption text-muted-foreground">
                    {t(`v2.step3.goals.${goal}.desc`)}
                  </span>
                </button>
              );
            })}
          </div>

          {showTargetRaceFields ? (
            <div
              data-testid="onboarding-target-race-fields"
              className="mt-3 rounded-card bg-muted/45 p-4 sm:p-5"
            >
              <div className="flex items-center gap-2 text-body font-medium text-foreground">
                <HugeIcon
                  icon={Calendar03Icon}
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span>{t("v2.step3.targetRace.title")}</span>
              </div>
              <p className="mt-1 text-caption text-muted-foreground">
                {t("v2.step3.targetRace.hint")}
              </p>

              <div className="mt-4 grid gap-x-4 gap-y-5 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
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
                    className="h-10 rounded-control border-0 bg-card text-body"
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="onboarding-race-date">
                    {t("v2.step3.targetRace.dateLabel")}
                  </Label>
                  <Popover open={raceDateOpen} onOpenChange={setRaceDateOpen}>
                    <PopoverTrigger asChild>
                      <button
                        id="onboarding-race-date"
                        type="button"
                        data-testid="onboarding-race-date-trigger"
                        className={cn(
                          "flex h-10 w-full items-center justify-between gap-2 rounded-control border-0 bg-card px-3 text-left text-body font-normal transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          targetRace.startDate
                            ? "tabular-nums text-foreground"
                            : "text-muted-foreground",
                        )}
                      >
                        <span className="truncate">
                          {targetRace.startDate ||
                            t("v2.step3.targetRace.datePlaceholder")}
                        </span>
                        <HugeIcon
                          icon={Calendar03Icon}
                          className="size-4 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      align="start"
                      className="w-auto rounded-card border-0 bg-popover p-0 shadow-floating"
                    >
                      <Calendar
                        mode="single"
                        captionLayout="dropdown"
                        startMonth={calendarStartMonth}
                        endMonth={calendarEndMonth}
                        selected={selectedRaceDate}
                        defaultMonth={selectedRaceDate ?? new Date()}
                        onSelect={(date) => {
                          onTargetRaceChange({
                            startDate: date ? formatIsoLocalDate(date) : "",
                          });
                          setRaceDateOpen(false);
                        }}
                      />
                      {targetRace.startDate ? (
                        <div className="flex justify-end px-3 pb-3">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-8 gap-1 rounded-control px-2 text-caption text-muted-foreground hover:text-foreground"
                            onClick={() => {
                              onTargetRaceChange({ startDate: "" });
                              setRaceDateOpen(false);
                            }}
                          >
                            <HugeIcon
                              icon={Cancel01Icon}
                              className="size-3.5"
                              aria-hidden="true"
                            />
                            <span>{t("v2.step3.targetRace.clearDate")}</span>
                          </Button>
                        </div>
                      ) : null}
                    </PopoverContent>
                  </Popover>
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="onboarding-race-sport">
                    {t("v2.step3.targetRace.sportLabel")}
                  </Label>
                  <Select
                    value={targetRace.sportType}
                    onValueChange={(value) =>
                      onTargetRaceChange({
                        sportType: value as OnboardingTargetRaceSportType,
                      })
                    }
                  >
                    <SelectTrigger
                      id="onboarding-race-sport"
                      data-testid="onboarding-race-sport-trigger"
                      className="h-10 w-full rounded-control border-0 bg-card px-3 text-body text-foreground shadow-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="rounded-card border-0 bg-popover shadow-floating">
                      {RACE_SPORTS.map((sport) => (
                        <SelectItem key={sport} value={sport}>
                          {t(`v2.step3.targetRace.sports.${sport}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="grid grid-cols-2 items-end gap-3">
                  <div className="flex flex-col gap-2">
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
                      className="h-10 rounded-control border-0 bg-card text-body tabular-nums"
                    />
                  </div>
                  <div className="flex flex-col gap-2">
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
                      className="h-10 rounded-control border-0 bg-card text-body tabular-nums"
                    />
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* 2. Optional Free-Text Note */}
        <div className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-2">
            <Label
              htmlFor="onboarding-free-note"
              className="text-body font-medium text-foreground"
            >
              {t("v2.step3.noteLabel")}
            </Label>
            <span className="text-caption tabular-nums text-muted-foreground/60">
              {freeTextNote.length}/400
            </span>
          </div>
          <Textarea
            id="onboarding-free-note"
            name="freeTextNote"
            rows={3}
            maxLength={400}
            value={freeTextNote}
            onChange={(e) => onFreeTextNoteChange(e.target.value)}
            placeholder={t("v2.step3.notePlaceholder")}
            className="min-h-24 resize-y rounded-control border-0 bg-input-surface px-3 py-2 text-body"
          />
          <p className="flex items-center gap-2 text-caption text-muted-foreground">
            <HugeIcon
              icon={Brain02Icon}
              className="size-3.5 shrink-0"
              aria-hidden="true"
            />
            <span>{t("v2.step3.memoryNotice")}</span>
          </p>
        </div>

        {/* 3. Deployment-aware completion disclosure (Item 679) */}
        {isSelfHost ? (
          !selfHostAiEnabled ? (
            <details className="group rounded-card bg-muted/45 px-4 py-3 sm:px-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 text-left">
                <span className="flex items-center gap-2 text-body font-medium text-foreground">
                  <HugeIcon
                    icon={InformationCircleIcon}
                    className="size-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span>{selfHostAiT("onboardingTitle")}</span>
                </span>
                <HugeIcon
                  icon={ArrowDown01Icon}
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <div className="pt-4">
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
            className="group rounded-card bg-muted/45 px-4 py-3 sm:px-5"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 text-left">
              <div className="min-w-0">
                <div className="text-body font-medium text-foreground">
                  {aiConsentT("title")}
                </div>
                <div className="mt-1 text-caption text-muted-foreground">
                  {t("v2.step3.cloudConsentSummary", {
                    recipient: aiConsentRecipient,
                  })}
                </div>
              </div>
              <HugeIcon
                icon={ArrowDown01Icon}
                className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="pt-4">
              <AiDataConsentDisclosure recipient={aiConsentRecipient} />
            </div>
          </details>
        )}
      </div>
    </section>
  );
}

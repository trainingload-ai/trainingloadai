"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Bike,
  Check,
  Footprints,
  Sparkles,
  Watch,
  Waves,
} from "lucide-react";
import type { AiCoachScenarioItem } from "@/lib/ai-coach-hub";
import {
  EndurancePlatformBrandIcon,
  type EndurancePlatformIconId,
} from "./EnduranceHubBrandIcons";
import styles from "./endurance-hub.module.css";
import { cn } from "@/lib/utils";

export type ResolvedAiCoachScenario = AiCoachScenarioItem & {
  resolvedSpecialistHref?: string;
};

type TelemetryPreset = {
  chips: ReadonlyArray<{ label: string; value: string; tone?: "warn" | "ok" }>;
  beforeSession: string;
  afterSession: string;
  watchTargets: ReadonlyArray<{ id: EndurancePlatformIconId; name: string }>;
};

const TELEMETRY_PRESETS: Record<AiCoachScenarioItem["id"], TelemetryPreset> = {
  running: {
    chips: [
      { label: "ATL", value: "+11 / 5d", tone: "warn" },
      { label: "HRV", value: "-14%", tone: "warn" },
      { label: "Drift", value: "+6 bpm", tone: "warn" },
    ],
    beforeSession: "14 km Tempo · Z4",
    afterSession: "45 min Z2 + 4×20s",
    watchTargets: [
      { id: "garmin", name: "Garmin" },
      { id: "coros", name: "COROS" },
    ],
  },
  cycling: {
    chips: [
      { label: "TSB", value: "-24", tone: "warn" },
      { label: "Sleep", value: "61", tone: "warn" },
      { label: "Decoupling", value: "9.2%", tone: "warn" },
    ],
    beforeSession: "5×5 min VO2 · 115%",
    afterSession: "60 min Z2 Endurance",
    watchTargets: [
      { id: "wahoo", name: "Wahoo" },
      { id: "garmin", name: "Garmin" },
    ],
  },
  triathlon: {
    chips: [
      { label: "RHR", value: "+7 bpm", tone: "warn" },
      { label: "Body Battery", value: "< 40", tone: "warn" },
      { label: "Status", value: "70.3 · Sick", tone: "warn" },
    ],
    beforeSession: "Brick Intervals · Z4",
    afterSession: "Easy Swim + Recovery",
    watchTargets: [
      { id: "garmin", name: "Garmin" },
      { id: "suunto", name: "Suunto" },
    ],
  },
};

function SportIcon({
  id,
  className,
}: {
  id: AiCoachScenarioItem["id"];
  className?: string;
}) {
  if (id === "running") return <Footprints aria-hidden="true" className={className} />;
  if (id === "cycling") return <Bike aria-hidden="true" className={className} />;
  return <Waves aria-hidden="true" className={className} />;
}

export function AiCoachScenarioSwitcher({
  scenarios,
  tablistLabel,
  confirmLabel,
  discardLabel,
  pendingTitle,
}: {
  scenarios: ReadonlyArray<ResolvedAiCoachScenario>;
  tablistLabel: string;
  confirmLabel: string;
  discardLabel: string;
  pendingTitle: string;
}) {
  const baseId = useId();
  const [activeId, setActiveId] = useState<AiCoachScenarioItem["id"]>(
    scenarios[0]?.id ?? "running",
  );
  const [confirmedMap, setConfirmedMap] = useState<Record<string, boolean>>({});
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const panelHostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = panelHostRef.current;
    if (!host) return;
    const handleBeforeMatch = (event: Event) => {
      const target = event.target as HTMLElement | null;
      const panel = target?.closest<HTMLElement>("[data-scenario-id]");
      const matchedId = panel?.dataset.scenarioId as
        | AiCoachScenarioItem["id"]
        | undefined;
      if (matchedId) {
        setActiveId(matchedId);
      }
    };
    host.addEventListener("beforematch", handleBeforeMatch);
    return () => host.removeEventListener("beforematch", handleBeforeMatch);
  }, []);

  const selectByIndex = (index: number) => {
    const wrapped = (index + scenarios.length) % scenarios.length;
    const next = scenarios[wrapped];
    if (!next) return;
    setActiveId(next.id);
    const btn = tabRefs.current[wrapped];
    if (btn) {
      btn.focus();
      btn.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  };

  return (
    <div className="mt-10 lg:mt-12">
      {/* Segmented 3-Sport Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label={tablistLabel}
          className={styles.tabList}
        >
          {scenarios.map((scenario, index) => {
            const selected = scenario.id === activeId;
            return (
              <button
                key={scenario.id}
                ref={(el) => {
                  tabRefs.current[index] = el;
                }}
                id={`${baseId}-tab-${scenario.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                className={styles.tabButton}
                onClick={() => setActiveId(scenario.id)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowRight") {
                    event.preventDefault();
                    selectByIndex(index + 1);
                  } else if (event.key === "ArrowLeft") {
                    event.preventDefault();
                    selectByIndex(index - 1);
                  } else if (event.key === "Home") {
                    event.preventDefault();
                    selectByIndex(0);
                  } else if (event.key === "End") {
                    event.preventDefault();
                    selectByIndex(scenarios.length - 1);
                  }
                }}
              >
                <SportIcon id={scenario.id} className="size-4 shrink-0" />
                <span>{scenario.sport}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Single Active Visual Pipeline Stage (Inactive panels remain in SSR DOM with hidden="until-found") */}
      <div ref={panelHostRef} className={cn(styles.tabPanelHost, "mt-7")}>
        {scenarios.map((scenario) => {
          const selected = scenario.id === activeId;
          const preset = TELEMETRY_PRESETS[scenario.id];
          const isConfirmed = Boolean(confirmedMap[scenario.id]);
          const signalStep = scenario.steps[1];
          const draftStep = scenario.steps[2];
          const confirmStep = scenario.steps[3];
          const contextStep = scenario.steps[0];

          return (
            <div
              key={scenario.id}
              role="tabpanel"
              aria-labelledby={`${baseId}-tab-${scenario.id}`}
              data-scenario-id={scenario.id}
              hidden={
                selected
                  ? undefined
                  : ("until-found" as unknown as boolean)
              }
              className={styles.tabPanel}
            >
              {/* Inner wrapper carries surface/padding so hidden="until-found" leaves zero empty strip */}
              <div className={cn(styles.visualCanvas, "p-5 sm:p-7 lg:p-8")}>
                <div className="grid gap-5 lg:grid-cols-[minmax(0,0.88fr)_minmax(0,1.28fr)_minmax(0,0.74fr)] lg:items-stretch">
                  {/* Stage 1: Physiology Signal Input */}
                  <div className={cn(styles.microCard, "flex flex-col p-5")}>
                    <div className="flex items-center justify-between gap-2 text-xs font-semibold text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <Activity
                          aria-hidden="true"
                          className="size-3.5 text-brand-text"
                        />
                        <span>{signalStep?.stage ?? "Signals"}</span>
                      </span>
                      <span className="rounded-badge bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning">
                        {scenario.sport}
                      </span>
                    </div>

                    <div className="mt-4 grid gap-2">
                      {preset.chips.map((chip) => (
                        <div
                          key={chip.label}
                          className="flex items-center justify-between rounded-control bg-surface px-3 py-2 text-xs"
                        >
                          <span className="font-medium text-muted-foreground">
                            {chip.label}
                          </span>
                          <span
                            className={cn(
                              styles.tabular,
                              "font-semibold text-foreground",
                            )}
                          >
                            {chip.value}
                          </span>
                        </div>
                      ))}
                    </div>

                    {contextStep ? (
                      <p className="mt-auto pt-4 text-xs leading-5 text-muted-foreground">
                        {contextStep.detail}
                      </p>
                    ) : null}
                  </div>

                  {/* Stage 2: affectUI Confidence Gate / AI Draft Card */}
                  <div
                    className={cn(
                      styles.microCard,
                      "flex flex-col justify-between p-5 sm:p-6",
                    )}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                          <Sparkles
                            aria-hidden="true"
                            className="size-3.5 text-brand-text"
                          />
                          <span>{pendingTitle}</span>
                        </span>
                        <span
                          className={cn(
                            "rounded-badge px-2 py-0.5 text-[11px] font-semibold",
                            isConfirmed
                              ? "bg-success-soft text-success"
                              : "bg-secondary text-secondary-foreground",
                          )}
                        >
                          {draftStep?.stage ?? "Draft"}
                        </span>
                      </div>

                      <h3 className="font-display mt-3 text-lg font-bold tracking-[-0.02em] text-foreground sm:text-xl">
                        {scenario.title}
                      </h3>
                      <p className="mt-1 text-xs leading-6 text-muted-foreground">
                        {scenario.summary}
                      </p>

                      {/* Compact Visual Diff Pill */}
                      <div className="mt-4 grid gap-2 rounded-control bg-surface p-3 text-xs">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-muted-foreground line-through">
                            {preset.beforeSession}
                          </span>
                          <ArrowRight
                            aria-hidden="true"
                            className="size-3.5 shrink-0 text-muted-foreground"
                          />
                          <span className="font-semibold text-foreground">
                            {preset.afterSession}
                          </span>
                        </div>
                        {draftStep ? (
                          <p className="text-xs leading-5 text-muted-foreground">
                            {draftStep.detail}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    {/* Interactive Confirm Bar */}
                    <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5 border-t border-divider pt-4">
                      <span className="min-w-0 text-[11px] font-medium text-muted-foreground">
                        {signalStep?.detail}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmedMap((prev) => ({
                              ...prev,
                              [scenario.id]: false,
                            }))
                          }
                          className="inline-flex h-8 items-center rounded-control bg-secondary px-3 text-xs font-medium text-secondary-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          {discardLabel}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmedMap((prev) => ({
                              ...prev,
                              [scenario.id]: true,
                            }))
                          }
                          className={cn(
                            "inline-flex h-8 items-center gap-1.5 rounded-control px-3.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                            isConfirmed
                              ? "bg-success-soft text-success"
                              : "bg-primary text-primary-foreground hover:bg-primary/90",
                          )}
                        >
                          <Check aria-hidden="true" className="size-3.5" />
                          <span>{confirmLabel}</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Stage 3: Watch Auto-Push Target + Specialist Link */}
                  <div
                    className={cn(
                      styles.microCard,
                      "flex flex-col justify-between p-5",
                    )}
                  >
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                        <Watch
                          aria-hidden="true"
                          className="size-3.5 text-brand-text"
                        />
                        <span>{confirmStep?.stage ?? "Confirm"}</span>
                      </div>

                      <div className="mt-4 flex flex-wrap gap-2">
                        {preset.watchTargets.map((target) => (
                          <div
                            key={target.id}
                            className="inline-flex items-center gap-2 rounded-control bg-surface px-2.5 py-1.5 text-xs font-semibold text-foreground"
                          >
                            <EndurancePlatformBrandIcon
                              id={target.id}
                              className="size-5"
                            />
                            <span translate="no">{target.name}</span>
                          </div>
                        ))}
                      </div>

                      {confirmStep ? (
                        <p className="mt-4 text-xs leading-5 text-muted-foreground">
                          {confirmStep.detail}
                        </p>
                      ) : null}
                    </div>

                    {scenario.resolvedSpecialistHref && scenario.specialistCta ? (
                      <div className="mt-5 border-t border-divider pt-3.5">
                        <Link
                          href={scenario.resolvedSpecialistHref}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground transition-colors hover:text-brand-text focus-visible:rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          <span>{scenario.specialistCta}</span>
                          <ArrowRight aria-hidden="true" className="size-3.5" />
                        </Link>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

"use client";

import { useState } from "react";
import {
  Activity,
  CalendarCheck2,
  HeartPulse,
  Plus,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { cn } from "@/lib/utils";
import styles from "./mcp-landing.module.css";

const CATEGORY_ICONS = [
  TrendingUp,
  Activity,
  CalendarCheck2,
  HeartPulse,
] as const;

const CATEGORY_TOOL_PILLS = [
  ["review_training", "get_training_day", "project_training_load"],
  ["find_activities", "inspect_activity", "analyze_intervals"],
  ["read_calendar", "preview_workouts", "apply_calendar_change"],
  ["get_athlete_profile", "get_health_summary", "get_connection_status"],
] as const;

function CategoryMiniStage({ index }: { index: number }) {
  const pills = CATEGORY_TOOL_PILLS[index] ?? CATEGORY_TOOL_PILLS[0];
  if (index === 0) {
    return (
      <div
        aria-hidden="true"
        className="flex flex-col items-center justify-center gap-3 rounded-card bg-background/80 p-5 dark:bg-card/80"
      >
        <div className="inline-flex items-center gap-2 rounded-badge bg-foreground px-3.5 py-1.5 font-mono text-[11px] font-medium text-background">
          <TrendingUp className="size-3.5 shrink-0 text-brand" aria-hidden="true" />
          <span translate="no">review_training(7d) → CTL 68 · TSB -6</span>
        </div>
        <div className="flex flex-wrap justify-center gap-1.5">
          {pills.map((tool) => (
            <code
              key={tool}
              translate="no"
              className="rounded-control bg-surface px-2.5 py-1 font-mono text-[11px] text-muted-foreground"
            >
              {tool}
            </code>
          ))}
        </div>
      </div>
    );
  }
  if (index === 1) {
    return (
      <div
        aria-hidden="true"
        className="flex flex-col items-center justify-center gap-3 rounded-card bg-background/80 p-5 dark:bg-card/80"
      >
        <div className="flex w-full max-w-xs items-end justify-between gap-2 px-3 pt-2">
          {[38, 62, 85, 72, 92, 54, 44].map((h, i) => (
            <span
              key={i}
              className={cn(
                "w-full rounded-t-xs",
                i === 4 ? "bg-brand" : "bg-foreground/15",
              )}
              style={{ height: `${Math.round(h * 0.44)}px` }}
            />
          ))}
        </div>
        <div className="flex flex-wrap justify-center gap-1.5">
          {pills.map((tool) => (
            <code
              key={tool}
              translate="no"
              className="rounded-control bg-surface px-2.5 py-1 font-mono text-[11px] text-muted-foreground"
            >
              {tool}
            </code>
          ))}
        </div>
      </div>
    );
  }
  if (index === 2) {
    return (
      <div
        aria-hidden="true"
        className="flex flex-col items-center justify-center gap-3 rounded-card bg-background/80 p-5 dark:bg-card/80"
      >
        <div className="flex w-full max-w-sm items-center justify-between gap-3 rounded-control bg-surface px-3.5 py-2.5 text-xs">
          <span className="inline-flex items-center gap-1.5 font-mono font-medium text-foreground">
            <ShieldCheck className="size-3.5 text-brand-text" />
            <span translate="no">EXTERNAL_AI · preview → confirm</span>
          </span>
          <span className="rounded-compact bg-foreground px-2 py-0.5 text-[10px] font-semibold text-background">
            OK
          </span>
        </div>
        <div className="flex flex-wrap justify-center gap-1.5">
          {pills.map((tool) => (
            <code
              key={tool}
              translate="no"
              className="rounded-control bg-surface px-2.5 py-1 font-mono text-[11px] text-muted-foreground"
            >
              {tool}
            </code>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div
      aria-hidden="true"
      className="flex flex-col items-center justify-center gap-3 rounded-card bg-background/80 p-5 dark:bg-card/80"
    >
      <div className="flex flex-wrap items-center justify-center gap-2 font-mono text-[11px]">
        <span
          translate="no"
          className="rounded-badge bg-surface px-2.5 py-1 font-semibold text-brand-text"
        >
          health:read (opt-in)
        </span>
        <span
          translate="no"
          className="rounded-badge bg-surface px-2.5 py-1 text-muted-foreground"
        >
          OAuth 2.1 PKCE
        </span>
      </div>
      <div className="flex flex-wrap justify-center gap-1.5">
        {pills.map((tool) => (
          <code
            key={tool}
            translate="no"
            className="rounded-control bg-surface px-2.5 py-1 font-mono text-[11px] text-muted-foreground"
          >
            {tool}
          </code>
        ))}
      </div>
    </div>
  );
}

export function McpCapabilityAccordion({
  groups,
}: {
  groups: readonly [string, string][];
}) {
  const [activeIndex, setActiveIndex] = useState(0);

  return (
    <div
      className="mt-14 flex flex-col gap-3.5 lg:flex-row lg:items-stretch"
      data-testid="mcp-capability-accordion"
    >
      {groups.map(([title, detail], index) => {
        const Icon = CATEGORY_ICONS[index] ?? TrendingUp;
        const isActive = index === activeIndex;
        return (
          <div
            key={title}
            className={cn(
              styles.bentoSurface,
              "overflow-hidden transition-[flex-grow,background-color] duration-200",
              isActive ? "lg:flex-[3.4]" : "lg:flex-[0.68]",
            )}
          >
            {/* Desktop collapsed narrow strip (+ on top, icon on bottom — affectUI pattern) */}
            {!isActive ? (
              <button
                type="button"
                aria-expanded={false}
                aria-label={title}
                onClick={() => setActiveIndex(index)}
                className="flex h-full w-full items-center justify-between gap-3 p-5 text-left transition-colors hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring lg:min-h-[248px] lg:flex-col lg:items-center lg:justify-between lg:px-4 lg:py-6"
              >
                <span className="flex items-center gap-2.5 lg:hidden">
                  <Icon
                    className="size-4 shrink-0 text-brand-text"
                    aria-hidden="true"
                  />
                  <span className="font-display text-sm font-bold text-foreground">
                    {title}
                  </span>
                </span>
                <Plus
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span className="hidden flex-col items-center gap-2 lg:flex">
                  <Icon
                    className="size-5 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span className="max-w-[9ch] text-center text-[11px] font-medium leading-tight text-muted-foreground">
                    {title}
                  </span>
                </span>
              </button>
            ) : (
              <div className="flex h-full min-h-[248px] flex-col justify-between gap-5 p-6 sm:p-7">
                <CategoryMiniStage index={index} />
                <div>
                  <h3 className="inline-flex items-center gap-2 font-display text-base font-bold tracking-[-0.015em] text-foreground sm:text-lg">
                    <Icon
                      className="size-4 shrink-0 text-brand-text"
                      aria-hidden="true"
                    />
                    <span>{title}</span>
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-pretty text-muted-foreground">
                    {detail}
                  </p>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

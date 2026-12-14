"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dayjs from "dayjs";
import {
  Activity01Icon,
  Bicycle01Icon,
  Cancel01Icon,
  Dumbbell01Icon,
  RunningShoesIcon,
  SwimmingIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import type { PlanWorkout } from "@/api/plans";
import { CalendarWorkoutComparison } from "@/app/[locale]/(main)/calendar/components/CalendarWorkoutComparison";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { WorkoutRenderer } from "@/components/workout/WorkoutRenderer";
import { cn } from "@/lib/utils";
import { workoutDefinitionStepLines } from "@shared/plan-templates/workout-step-display";
import type { PlanTemplateWorkout } from "./plan-template-dialog-model";

type TemplateInspectorTab = "general" | "workout";

function formatInspectorDate(ymd: string | null, locale: string): string | null {
  if (!ymd) return null;
  const parsed = dayjs(ymd);
  if (!parsed.isValid()) return null;
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(parsed.toDate());
}

export function TemplateWorkoutInspector({
  planWorkout,
  workout,
  projectedDate,
  onClose,
  showCloseButton = true,
}: {
  planWorkout: PlanWorkout;
  workout: PlanTemplateWorkout;
  projectedDate: string | null;
  onClose?: () => void;
  showCloseButton?: boolean;
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const ts = useTranslations("CalendarWorkoutSession");
  const tShared = useTranslations("SharedUI");
  const tCalendar = useTranslations("CalendarExperience");

  const [tab, setTab] = useState<TemplateInspectorTab>("general");
  const bodyScrollRef = useRef<HTMLDivElement | null>(null);
  const [scrolledTop, setScrolledTop] = useState(false);

  const syncScrollTop = (el: HTMLDivElement | null) => {
    const next = Boolean(el && el.scrollTop > 2);
    setScrolledTop((prev) => (prev === next ? prev : next));
  };

  useEffect(() => {
    setTab("general");
  }, [planWorkout.id]);

  useEffect(() => {
    const el = bodyScrollRef.current;
    syncScrollTop(el);
    if (!el) return;
    // Allow wheel/trackpad scrolling inside a portaled popover even while a parent modal Dialog locks body scroll.
    const handleWheel = (event: WheelEvent) => {
      if (el.scrollHeight > el.clientHeight) {
        event.stopPropagation();
      }
    };
    el.addEventListener("wheel", handleWheel, { passive: true });
    return () => {
      el.removeEventListener("wheel", handleWheel);
    };
  }, [tab, planWorkout.id]);

  const stepLines = useMemo(
    () => workoutDefinitionStepLines(workout.definition, locale),
    [locale, workout.definition],
  );
  const hasEnduranceStructure =
    workout.definition.source === "STRUCTURE" &&
    workout.definition.structure.kind === "ENDURANCE";

  const isStrength =
    planWorkout.structure?.kind === "STRENGTH" ||
    planWorkout.sportDefinitionCode === "STRENGTH_TRAINING";
  const sportMeta = isStrength
    ? {
        label: zh ? "力量训练" : "Strength",
        icon: Dumbbell01Icon,
        iconClass: "text-violet-500 dark:text-violet-300",
        pillBg: "bg-violet-500/15 text-violet-700 dark:text-violet-200",
      }
    : planWorkout.sportType === "RUN"
      ? {
          label: zh ? "跑步" : "Run",
          icon: RunningShoesIcon,
          iconClass: "text-orange-500 dark:text-orange-300",
          pillBg: "bg-orange-500/15 text-orange-700 dark:text-orange-200",
        }
      : planWorkout.sportType === "CYCLING"
        ? {
            label: zh ? "骑行" : "Cycling",
            icon: Bicycle01Icon,
            iconClass: "text-sky-500 dark:text-sky-300",
            pillBg: "bg-sky-500/15 text-sky-700 dark:text-sky-200",
          }
        : planWorkout.sportType === "SWIM"
          ? {
              label: zh ? "游泳" : "Swim",
              icon: SwimmingIcon,
              iconClass: "text-cyan-500 dark:text-cyan-300",
              pillBg: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-200",
            }
          : {
              label: zh ? "训练" : "Workout",
              icon: Activity01Icon,
              iconClass: "text-emerald-500 dark:text-emerald-300",
              pillBg:
                "bg-emerald-500/15 text-emerald-700 dark:text-emerald-200",
            };

  const formattedDate = formatInspectorDate(projectedDate, locale);
  const descriptionText =
    workout.notes?.trim() || workout.intensityGuidance?.summary?.trim() || null;

  return (
    <div
      data-template-workout-inspector=""
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-popover text-popover-foreground"
    >
      {showCloseButton && onClose ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-compact"
          className="absolute end-2 top-2 z-20 text-muted-foreground hover:text-foreground"
          aria-label={tShared("close")}
          onClick={onClose}
        >
          <HugeIcon icon={Cancel01Icon} aria-hidden="true" className="size-4" />
        </Button>
      ) : null}

      <Tabs
        value={tab}
        onValueChange={(value) => setTab(value as TemplateInspectorTab)}
        className="flex min-h-0 flex-1 flex-col bg-transparent text-popover-foreground"
      >
        {/* Sticky Header matching CalendarWorkoutInspector */}
        <div
          data-template-inspector-header=""
          className={cn(
            "relative z-10 shrink-0 space-y-3 bg-popover px-4 pb-0 pt-4 transition-shadow duration-150",
            scrolledTop &&
              "shadow-[0_4px_12px_-4px_hsl(var(--black)/0.12)] dark:shadow-[0_4px_12px_-4px_hsl(var(--black)/0.4)]",
          )}
        >
          <div className={cn("flex items-start gap-3", showCloseButton && "pe-8")}>
            <div
              className={cn(
                "mt-1 flex size-9 shrink-0 items-center justify-center rounded-control",
                sportMeta.pillBg,
              )}
            >
              <HugeIcon
                icon={sportMeta.icon}
                aria-hidden="true"
                className={cn("size-4", sportMeta.iconClass)}
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-subheading font-semibold tracking-tight text-foreground">
                  {workout.name}
                </h2>
                {workout.quality ? (
                  <span className="shrink-0 rounded-badge bg-warning-soft px-2 py-0 text-caption font-medium text-warning">
                    {zh ? "重点课" : "Key"}
                  </span>
                ) : null}
              </div>
              <p className="mt-1 truncate text-caption text-muted-foreground">
                {sportMeta.label}
                {formattedDate ? ` · ${formattedDate}` : ""}
              </p>
            </div>
          </div>

          <TabsList
            aria-label={tCalendar("workoutDetails")}
            className="flex h-auto justify-start gap-4 rounded-none bg-transparent p-0"
          >
            {(
              [
                { id: "general", label: ts("overview") },
                { id: "workout", label: ts("workout") },
              ] as const
            ).map((item) => (
              <TabsTrigger
                key={item.id}
                value={item.id}
                className={cn(
                  "relative h-8 gap-2 rounded-none bg-transparent px-1 py-0 text-body font-normal text-muted-foreground shadow-none hover:text-foreground",
                  "data-[state=active]:bg-transparent data-[state=active]:font-medium data-[state=active]:text-foreground data-[state=active]:shadow-none",
                  "after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:rounded-full after:bg-transparent data-[state=active]:after:bg-foreground",
                )}
              >
                <span>{item.label}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        {/* Scrollable Body */}
        <TabsContent
          key={tab}
          ref={bodyScrollRef}
          value={tab}
          onScroll={(event) => syncScrollTop(event.currentTarget)}
          className="mt-0 min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pt-3 [scrollbar-gutter:stable]"
        >
          {tab === "general" ? (
            <div className="space-y-4">
              <div className="rounded-card bg-surface p-3">
                <CalendarWorkoutComparison workout={planWorkout} />
              </div>

              {workout.intensityGuidance ? (
                <div className="grid grid-cols-1 gap-2 rounded-card bg-surface p-3">
                  <div className="flex items-center justify-between gap-2 text-body">
                    <span className="text-caption font-medium text-muted-foreground">
                      {zh ? "建议体感强度 (RPE)" : "Target Effort (RPE)"}
                    </span>
                    <span className="font-medium tabular-nums text-foreground">
                      {workout.intensityGuidance.rpe.display}
                    </span>
                  </div>
                  {workout.intensityGuidance.pace?.display ? (
                    <div className="flex items-center justify-between gap-2 text-body">
                      <span className="text-caption font-medium text-muted-foreground">
                        {zh ? "参考配速区间" : "Reference Pace"}
                      </span>
                      <span className="font-medium tabular-nums text-foreground">
                        {workout.intensityGuidance.pace.display}
                        {workout.intensityGuidance.pace.zoneLabel
                          ? ` · ${workout.intensityGuidance.pace.zoneLabel}`
                          : ""}
                      </span>
                    </div>
                  ) : null}
                  {workout.intensityGuidance.talkTest ? (
                    <div className="space-y-1">
                      <div className="text-caption font-medium text-muted-foreground">
                        {zh ? "说话测试参考" : "Talk Test"}
                      </div>
                      <div className="text-caption leading-5 text-foreground/90">
                        {workout.intensityGuidance.talkTest}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {descriptionText ? (
                <div className="space-y-2">
                  <div className="text-caption font-medium text-muted-foreground">
                    {zh ? "训练目标与说明" : "Description"}
                  </div>
                  <div className="whitespace-pre-wrap rounded-card bg-surface p-3 text-body leading-relaxed text-foreground/90">
                    {descriptionText}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="space-y-3">
              {hasEnduranceStructure ||
              workout.definition.source === "TEXT" ? (
                <div className="rounded-card bg-surface p-3">
                  <WorkoutRenderer
                    workout={planWorkout}
                    density="DETAIL"
                    chartHeight={132}
                    chartCompact
                  />
                </div>
              ) : null}
              {stepLines.length > 0 ? (
                <ol className="space-y-2 rounded-card bg-surface p-3">
                  {stepLines.map((line, index) => (
                    <li
                      key={`${line}-${index}`}
                      className="flex items-start gap-2 text-body leading-5 text-foreground"
                    >
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-caption font-semibold tabular-nums text-muted-foreground">
                        {index + 1}
                      </span>
                      <span className="min-w-0 flex-1">{line}</span>
                    </li>
                  ))}
                </ol>
              ) : !hasEnduranceStructure &&
                workout.definition.source !== "TEXT" ? (
                <div className="rounded-card bg-surface p-3 text-caption text-muted-foreground">
                  {zh ? "暂无结构化课表步骤" : "No structured workout steps"}
                </div>
              ) : null}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

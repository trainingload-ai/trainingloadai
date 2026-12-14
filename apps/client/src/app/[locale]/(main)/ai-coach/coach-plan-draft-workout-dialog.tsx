"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import dayjs from "dayjs";
import { calendarIsoWeekday } from "@shared/plan-calendar";
import { previewMetricsFromStructure } from "@shared/plan-share";
import {
  Activity01Icon,
  ArrowDown01Icon,
  ArrowLeft02Icon,
  Bicycle01Icon,
  Calendar03Icon,
  Dumbbell01Icon,
  RunningShoesIcon,
  SwimmingIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";

import {
  parseWorkoutDefinition,
  type ResolvedWorkoutDefinition,
} from "@/api/workout";
import type { PlanSportType } from "@/api/plans";
import { Link } from "@/i18n/navigation";
import { buildCalendarDateHref } from "@/lib/calendar-navigation";
import { WorkoutRenderer } from "@/components/workout/WorkoutRenderer";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { CoachPlanDraft } from "@/lib/coach-plan-draft";
import {
  buildCoachDraftGlobalSessionOrdinalMap,
  draftWorkoutOrdinalKey,
  normalizeCoachDraftSportType,
} from "@/lib/coach-plan-draft";
import { resolveWorkoutSportLabelKind } from "@/lib/workout-sport-label";
import {
  estimateWorkoutDurationSeconds,
  formatWorkoutDuration,
} from "@/lib/workout-display-utils";
import { useUserZones } from "@/hooks/useUserZones";
import { workoutZoneColorsFromSettings } from "@/components/workout/workout-zone-colors";
import { formatLoadWithUnit } from "@/lib/metric-display";
import { cn } from "@/lib/utils";

type WorkoutRow = CoachPlanDraft["workouts"][number];
type ParsedWorkoutState = {
  key: string;
  workout: WorkoutRow;
  definition: ResolvedWorkoutDefinition | null;
  parseError: string | null;
};
type DraftInspectorTab = "overview" | "workout";

type Props = {
  draft: CoachPlanDraft;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workouts: WorkoutRow[];
  /** Original 1-based plan position, independent of the calendar weekday. */
  weekIndex1: number;
  dayIndex1: number;
  calendarDate?: string;
  allowRemoteWorkoutDetails?: boolean;
  presentation?: "dialog" | "embedded-dialog" | "panel";
  onCloseAutoFocus?: (event: Event) => void;
};

function getSportVisual(
  sport: PlanSportType,
  structureKind?: string,
  sportDefinitionCode?: string,
) {
  const kind = resolveWorkoutSportLabelKind({
    sportType: sport,
    structureKind,
    sportDefinitionCode,
  });
  if (kind === "strength") {
    return {
      icon: Dumbbell01Icon,
      iconClass: "text-violet-500 dark:text-violet-300",
      pillBg: "bg-violet-500/15 text-violet-700 dark:text-violet-200",
    };
  }
  if (kind === "run") {
    return {
      icon: RunningShoesIcon,
      iconClass: "text-orange-500 dark:text-orange-300",
      pillBg: "bg-orange-500/15 text-orange-700 dark:text-orange-200",
    };
  }
  if (kind === "cycling") {
    return {
      icon: Bicycle01Icon,
      iconClass: "text-sky-500 dark:text-sky-300",
      pillBg: "bg-sky-500/15 text-sky-700 dark:text-sky-200",
    };
  }
  if (kind === "swim") {
    return {
      icon: SwimmingIcon,
      iconClass: "text-cyan-500 dark:text-cyan-300",
      pillBg: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-200",
    };
  }
  return {
    icon: Activity01Icon,
    iconClass: "text-emerald-500 dark:text-emerald-300",
    pillBg: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-200",
  };
}

function formatCalendarSubtitleDate(ymd: string | undefined, locale: string) {
  if (!ymd) return null;
  const parsed = dayjs(ymd);
  if (!parsed.isValid()) return ymd;
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(parsed.toDate());
}

function resolveItemMetrics(item: ParsedWorkoutState, locale: string) {
  const structure = item.definition?.structure ?? item.workout.structure;
  const summary = item.definition?.summary ?? item.workout.summary;
  const preview =
    structure && (structure.kind === "ENDURANCE" || structure.kind === "STRENGTH")
      ? previewMetricsFromStructure(structure)
      : null;

  const durationSeconds =
    (typeof summary?.durationSeconds === "number" && summary.durationSeconds > 0
      ? summary.durationSeconds
      : null) ??
    (preview?.durationSeconds && preview.durationSeconds > 0
      ? preview.durationSeconds
      : null) ??
    estimateWorkoutDurationSeconds(item.workout.text);

  const load =
    preview?.previewLoad && preview.previewLoad > 0
      ? preview.previewLoad
      : null;

  return {
    durationLabel:
      durationSeconds && durationSeconds > 0
        ? formatWorkoutDuration(durationSeconds)
        : "—",
    loadLabel: load != null ? formatLoadWithUnit(load, locale) : "—",
  };
}

export function CoachPlanDraftWorkoutDialog({
  draft,
  open,
  onOpenChange,
  workouts,
  weekIndex1,
  dayIndex1,
  calendarDate,
  allowRemoteWorkoutDetails = true,
  presentation = "dialog",
  onCloseAutoFocus,
}: Props) {
  const titleId = useId();
  const locale = useLocale();
  const t = useTranslations("AiCoachPage.planDraft");
  const tWorkspace = useTranslations("AiCoachPage.workspace");
  const tWe = useTranslations("WorkoutEditor");
  const tSports = useTranslations("SportCatalog");
  const ts = useTranslations("CalendarWorkoutSession");
  const { data: userZones } = useUserZones(open && allowRemoteWorkoutDetails);
  const zoneColorsBySport = useMemo(
    () =>
      new Map<string, ReturnType<typeof workoutZoneColorsFromSettings>>(
        (["RUN", "CYCLING", "SWIM"] as const).map((sport) => [
          sport,
          workoutZoneColorsFromSettings(userZones, sport),
        ]),
      ),
    [userZones],
  );
  const globalOrdinalMap = useMemo(
    () => buildCoachDraftGlobalSessionOrdinalMap(draft),
    [draft],
  );
  const [parsedWorkouts, setParsedWorkouts] = useState<ParsedWorkoutState[]>(
    [],
  );
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<DraftInspectorTab>("overview");
  const bodyScrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollEdge, setScrollEdge] = useState({ top: false, bottom: false });

  const syncScrollEdge = useCallback((el: HTMLElement | null) => {
    if (!el) {
      setScrollEdge((prev) =>
        prev.top || prev.bottom ? { top: false, bottom: false } : prev,
      );
      return;
    }
    const top = el.scrollTop > 2;
    const bottom = el.scrollHeight - el.clientHeight - el.scrollTop > 2;
    setScrollEdge((prev) =>
      prev.top === top && prev.bottom === bottom ? prev : { top, bottom },
    );
  }, []);

  useEffect(() => {
    if (open) {
      setActiveTab("overview");
    }
  }, [open, weekIndex1, dayIndex1, calendarDate]);

  useEffect(() => {
    if (!open || workouts.length === 0) {
      setParsedWorkouts([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setParsedWorkouts([]);
    void Promise.all(
      workouts.map(async (workout) => {
        const text = workout.text?.trim() ?? "";
        if (!text) {
          return {
            key: `${workout.weekIndex}-${workout.dayIndex}-${workout.sessionIndex ?? 1}`,
            workout,
            definition: null,
            parseError: null,
          } satisfies ParsedWorkoutState;
        }
        try {
          const definition =
            workout.structure && workout.summary
              ? {
                  kind: workout.structureKind ?? workout.structure.kind,
                  version: workout.dslVersion ?? 1,
                  text,
                  structure: workout.structure,
                  summary: workout.summary,
                  warnings: [],
                }
              : allowRemoteWorkoutDetails
                ? await parseWorkoutDefinition({
                    kind: workout.structureKind ?? "ENDURANCE",
                    version: 1,
                    source: "TEXT",
                    text,
                  })
                : null;
          return {
            key: `${workout.weekIndex}-${workout.dayIndex}-${workout.sessionIndex ?? 1}`,
            workout,
            definition,
            parseError: null,
          } satisfies ParsedWorkoutState;
        } catch (e: unknown) {
          return {
            key: `${workout.weekIndex}-${workout.dayIndex}-${workout.sessionIndex ?? 1}`,
            workout,
            definition: null,
            parseError: e instanceof Error ? e.message : String(e),
          } satisfies ParsedWorkoutState;
        }
      }),
    )
      .then((items) => {
        if (!cancelled) setParsedWorkouts(items);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, workouts, allowRemoteWorkoutDetails]);

  useEffect(() => {
    const el = bodyScrollRef.current;
    syncScrollEdge(el);
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => syncScrollEdge(el));
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [open, activeTab, parsedWorkouts.length, syncScrollEdge]);

  const weekdayKey = String(
    Math.min(
      6,
      Math.max(
        0,
        (calendarDate ? calendarIsoWeekday(calendarDate) : dayIndex1) - 1,
      ),
    ),
  ) as "0" | "1" | "2" | "3" | "4" | "5" | "6";
  const formattedDate = formatCalendarSubtitleDate(calendarDate, locale);
  const datePart = formattedDate ?? t(`weekdayShort.${weekdayKey}`);

  const sessionMultiple = workouts.length > 1;
  const firstWorkout = workouts[0];
  const headerOrdinal = firstWorkout
    ? (globalOrdinalMap.get(draftWorkoutOrdinalKey(firstWorkout)) ??
      firstWorkout.sessionIndex ??
      1)
    : 1;
  const headerSport = firstWorkout
    ? normalizeCoachDraftSportType(firstWorkout.sportType)
    : "RUN";
  const headerVisual = getSportVisual(
    headerSport,
    firstWorkout?.structureKind,
    firstWorkout?.sportDefinitionCode,
  );
  const headerIcon = headerVisual.icon;

  const sportLabel = (
    st: PlanSportType,
    structureKind?: string,
    sportDefinitionCode?: string,
  ) => {
    const kind = resolveWorkoutSportLabelKind({
      sportType: st,
      structureKind,
      sportDefinitionCode,
    });
    if (kind === "strength") return tSports("sports.STRENGTH_TRAINING");
    if (kind === "stretching") return tSports("sports.STRETCHING");
    if (kind === "cycling") return tWe("fields.sportType.options.cycling");
    if (kind === "swim") return tWe("fields.sportType.options.swim");
    if (kind === "run") return tWe("fields.sportType.options.run");
    return tSports("families.UNKNOWN");
  };

  const sessionLabel = sessionMultiple
    ? t("workoutDialogSessionCount", { count: workouts.length })
    : tWe("title.sessionLabel", { session: headerOrdinal });
  const heading =
    (!sessionMultiple ? firstWorkout?.name?.trim() : null) ||
    `${tWe("title.weekLabel", { week: weekIndex1 })} · ${sessionLabel}`;
  const subtitle = [
    sportLabel(
      headerSport,
      firstWorkout?.structureKind,
      firstWorkout?.sportDefinitionCode,
    ),
    datePart,
    tWe("title.weekLabel", { week: weekIndex1 }),
    sessionMultiple ? sessionLabel : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const calendarHref = calendarDate ? buildCalendarDateHref(calendarDate) : null;

  function renderWorkoutChart(
    { definition, parseError }: ParsedWorkoutState,
    sport: PlanSportType,
  ) {
    if (parseError) {
      return <p className="text-body text-destructive">{parseError}</p>;
    }
    if (!definition) {
      return (
        <p className="py-4 text-center text-body text-muted-foreground">
          {t("workoutDialogNoChart")}
        </p>
      );
    }
    return (
      <WorkoutRenderer
        workout={{
          structureKind: definition.kind,
          structure: definition.structure,
          summary: definition.summary,
          blocks:
            definition.structure.kind === "ENDURANCE"
              ? definition.structure.blocks
              : null,
          text: definition.text,
          sportType: sport,
        }}
        density="DETAIL"
        chartHeight={132}
        chartCompact
        zoneColors={zoneColorsBySport.get(sport)}
      />
    );
  }

  const displayItems: ParsedWorkoutState[] =
    parsedWorkouts.length > 0
      ? parsedWorkouts
      : workouts.map((workout) => ({
          key: `${workout.weekIndex}-${workout.dayIndex}-${workout.sessionIndex ?? 1}`,
          workout,
          definition:
            workout.structure && workout.summary
              ? {
                  kind: workout.structureKind ?? workout.structure.kind,
                  version: workout.dslVersion ?? 1,
                  text: workout.text?.trim() ?? "",
                  structure: workout.structure,
                  summary: workout.summary,
                  warnings: [],
                }
              : null,
          parseError: null,
        }));

  const inspectorBody = (
    <Tabs
      value={activeTab}
      onValueChange={(value) => setActiveTab(value as DraftInspectorTab)}
      className="flex min-h-0 flex-1 flex-col bg-popover text-popover-foreground"
    >
      {/* Sticky Header */}
      <div
        data-coach-workout-dialog-header=""
        className={cn(
          "relative z-10 shrink-0 space-y-3 bg-popover px-6 pb-0 pt-5 transition-shadow duration-150",
          scrollEdge.top &&
            "shadow-[0_4px_12px_-4px_hsl(var(--black)/0.12)] dark:shadow-[0_4px_12px_-4px_hsl(var(--black)/0.4)]",
        )}
      >
        {presentation === "panel" ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="-ms-2 w-fit gap-2 px-2 text-muted-foreground"
            autoFocus
            onClick={() => onOpenChange(false)}
          >
            <HugeIcon icon={ArrowLeft02Icon} className="size-4" aria-hidden="true" />
            {t("workoutDialogBackToCalendar")}
          </Button>
        ) : null}

        <div
          className={cn(
            "flex items-start gap-3",
            presentation !== "panel" && "pe-8",
          )}
        >
          <div
            className={cn(
              "mt-1 flex size-9 shrink-0 items-center justify-center rounded-control",
              headerVisual.pillBg,
            )}
          >
            <HugeIcon
              icon={headerIcon}
              aria-hidden="true"
              className={cn("size-4", headerVisual.iconClass)}
            />
          </div>
          <div className="min-w-0 flex-1">
            {presentation === "panel" ? (
              <h2
                id={titleId}
                className="wrap-anywhere text-subheading font-semibold tracking-tight text-foreground"
              >
                {heading}
              </h2>
            ) : (
              <DialogTitle className="wrap-anywhere text-subheading font-semibold tracking-tight text-foreground">
                {heading}
              </DialogTitle>
            )}
            {presentation === "panel" ? (
              <p
                id={`${titleId}-context`}
                className="mt-1 text-caption text-muted-foreground"
              >
                {subtitle}
              </p>
            ) : (
              <DialogDescription className="mt-1 text-caption text-muted-foreground">
                {subtitle}
              </DialogDescription>
            )}
          </div>
        </div>

        <TabsList className="flex h-auto justify-start gap-4 rounded-none bg-transparent p-0">
          {(
            [
              { id: "overview", label: ts("overview") },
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

      {/* Scrollable Tab Body */}
      <TabsContent
        key={activeTab}
        ref={bodyScrollRef}
        value={activeTab}
        onScroll={(event) => syncScrollEdge(event.currentTarget)}
        className="mt-0 min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-4 pt-3 [scrollbar-gutter:stable]"
      >
        {displayItems.length === 0 ? (
          <div className="flex min-h-[120px] items-center justify-center rounded-card bg-surface p-4 text-body text-muted-foreground">
            {loading ? t("workoutDialogLoading") : t("workoutDialogNoChart")}
          </div>
        ) : activeTab === "overview" ? (
          <div className="space-y-4">
            {displayItems.map((item) => {
              const sport = normalizeCoachDraftSportType(
                item.workout.sportType,
              );
              const visual = getSportVisual(
                sport,
                item.workout.structureKind,
                item.workout.sportDefinitionCode,
              );
              const sessionIcon = visual.icon;
              const globalOrdinal =
                globalOrdinalMap.get(draftWorkoutOrdinalKey(item.workout)) ??
                item.workout.sessionIndex ??
                1;
              const metrics = resolveItemMetrics(item, locale);
              const notes = item.workout.notes?.trim();

              return (
                <div key={item.key} className="space-y-3">
                  {sessionMultiple ? (
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "flex size-6 shrink-0 items-center justify-center rounded-control",
                          visual.pillBg,
                        )}
                      >
                        <HugeIcon
                          icon={sessionIcon}
                          aria-hidden="true"
                          className={cn("size-3", visual.iconClass)}
                        />
                      </span>
                      <span className="truncate text-body font-semibold text-foreground">
                        {item.workout.name?.trim() ||
                          tWe("title.sessionLabel", { session: globalOrdinal })}
                      </span>
                      <span className="shrink-0 text-caption text-muted-foreground">
                        {sportLabel(
                          sport,
                          item.workout.structureKind,
                          item.workout.sportDefinitionCode,
                        )}
                      </span>
                    </div>
                  ) : null}

                  {/* Planned metrics card */}
                  <div className="grid grid-cols-2 gap-3 rounded-card bg-surface p-4">
                    <div className="space-y-1">
                      <div className="text-caption font-medium text-muted-foreground">
                        {ts("duration")}
                      </div>
                      <div className="text-body font-semibold tabular-nums text-foreground">
                        {metrics.durationLabel}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="text-caption font-medium text-muted-foreground">
                        {ts("load")}
                      </div>
                      <div className="text-body font-semibold tabular-nums text-foreground">
                        {metrics.loadLabel}
                      </div>
                    </div>
                  </div>

                  {/* Training goal & notes card */}
                  <div className="space-y-2">
                    <h3 className="text-caption font-medium text-muted-foreground">
                      {t("workoutDialogNotes")}
                    </h3>
                    <div className="whitespace-pre-wrap wrap-anywhere rounded-card bg-surface p-4 text-body leading-relaxed text-foreground/90">
                      {notes || t("workoutDialogNotesEmpty")}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-4">
            {loading && parsedWorkouts.length === 0 ? (
              <div
                role="status"
                className="flex min-h-[120px] items-center justify-center rounded-card bg-surface p-4 text-body text-muted-foreground"
              >
                {t("workoutDialogLoading")}
              </div>
            ) : (
              displayItems.map((item) => {
                const sport = normalizeCoachDraftSportType(
                  item.workout.sportType,
                );
                const text = item.workout.text?.trim();
                const globalOrdinal =
                  globalOrdinalMap.get(draftWorkoutOrdinalKey(item.workout)) ??
                  item.workout.sessionIndex ??
                  1;

                return (
                  <div key={item.key} className="space-y-3">
                    {sessionMultiple ? (
                      <div className="text-body font-semibold text-foreground">
                        {item.workout.name?.trim() ||
                          tWe("title.sessionLabel", { session: globalOrdinal })}
                      </div>
                    ) : null}

                    <div className="space-y-2">
                      <h3 className="text-caption font-medium text-muted-foreground">
                        {t("workoutDialogIntensity")}
                      </h3>
                      <div className="min-w-0 overflow-hidden rounded-card bg-surface p-4">
                        {renderWorkoutChart(item, sport)}
                      </div>
                    </div>

                    {text ? (
                      <Collapsible>
                        <CollapsibleTrigger asChild>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="group -ms-2 h-8 gap-2 px-2 text-caption text-muted-foreground"
                          >
                            <HugeIcon
                              icon={ArrowDown01Icon}
                              aria-hidden="true"
                              className="size-4 transition-transform group-data-[state=open]:rotate-180"
                            />
                            {t("workoutDialogDsl")}
                          </Button>
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                          <pre className="mt-2 whitespace-pre-wrap wrap-anywhere rounded-card bg-surface p-4 font-mono text-caption leading-relaxed text-foreground/90">
                            {text}
                          </pre>
                        </CollapsibleContent>
                      </Collapsible>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        )}
      </TabsContent>

      {/* Sticky Footer */}
      {presentation !== "panel" ? (
        <div
          data-coach-workout-dialog-footer=""
          className={cn(
            "relative z-10 flex shrink-0 flex-wrap items-center justify-end gap-2 bg-popover px-6 py-4 transition-shadow duration-150",
            scrollEdge.bottom &&
              "shadow-[0_-6px_14px_-6px_hsl(var(--black)/0.14)] dark:shadow-[0_-6px_14px_-6px_hsl(var(--black)/0.42)]",
          )}
        >
          {calendarHref ? (
            <Button
              asChild
              type="button"
              variant="secondary"
              size="sm"
              className="gap-2 font-medium"
            >
              <Link href={calendarHref} onClick={() => onOpenChange(false)}>
                <HugeIcon icon={Calendar03Icon} aria-hidden="true" className="size-4" />
                <span>{tWorkspace("openCalendar")}</span>
              </Link>
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="font-medium"
            onClick={() => onOpenChange(false)}
          >
            {t("workoutDialogClose")}
          </Button>
        </div>
      ) : null}
    </Tabs>
  );

  if (presentation === "panel") {
    if (!open) return null;
    return (
      <section
        aria-labelledby={titleId}
        className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-card bg-popover shadow-card"
      >
        {inspectorBody}
      </section>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        desktopLayout="workspace"
        showFallbackTitle={false}
        onCloseAutoFocus={onCloseAutoFocus}
        className="flex max-h-[85dvh] w-full flex-col gap-0 overflow-hidden rounded-t-popover bg-popover p-0 pb-safe pc:max-w-[560px] pc:rounded-overlay pc:p-0 pc:pb-0"
      >
        <div
          aria-hidden="true"
          className="mx-auto mb-1 mt-3 h-1 w-9 shrink-0 rounded-full bg-muted-foreground/25 pc:hidden"
        />
        {inspectorBody}
      </DialogContent>
    </Dialog>
  );
}

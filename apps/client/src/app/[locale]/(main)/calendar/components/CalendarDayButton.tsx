"use client";

import React from "react";
import dynamic from "next/dynamic";
import type { Dayjs } from "dayjs";
import {
  Activity01Icon,
  Add01Icon,
  BandageIcon,
  Bicycle01Icon,
  Clock01Icon,
  Moon02Icon,
  MountainIcon,
  Note01Icon,
  RunningShoesIcon,
  SwimmingIcon,
  ThermometerIcon,
  TreePalmIcon,
} from "@hugeicons/core-free-icons";
import { STRENGTH_SPORT_ICON } from "@/components/icons/sport-icon";
import {
  HugeIcon,
  type HugeIconData,
  type HugeIconProps,
} from "@/components/ui/huge-icon";
import { getActivitySportVisual } from "@shared/activity-visual";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { WorkoutEditorPayload } from "@/components/plan/WorkoutEditorSheet";
import { CalendarActivityInspector } from "./CalendarActivityInspector";
import { groupCalendarDaySessions } from "./calendar-workout-session";
import type { Activity } from "@/api/activities";
import type { PlanWorkout } from "@/api/plans";
import type {
  CalendarDayMarker,
  CalendarDayMarkerType,
} from "@/api/calendar-markers";
import {
  getPlanWorkoutDisplayKind,
  getPlanWorkoutStatusLabel,
} from "@/components/plan/detail/plan-detail-utils";
import type {
  CalendarCardDensity,
  PendingCalendarChange,
} from "@/components/coach-panel/coach-workspace-bridge";
import {
  getLocalizedActivityTitle,
  type ActivityTitleTranslator,
} from "@/lib/activity-title";
import { disambiguateDuplicateActivityTitles } from "@shared/activity-title";
import { formatLoadWithUnit } from "@/lib/metric-display";
import { cn } from "@/lib/utils";
import {
  TodayDot,
  todayColumnBgClassName,
  todayDateLabelClassName,
} from "@/components/ui/today-highlight";
import {
  CalendarDateActionMenu,
  CalendarDateContextMenu,
  CalendarWorkoutContextMenu,
  type CalendarCreateKind,
} from "./calendar-context-actions";
import {
  CALENDAR_WORKOUT_DRAG,
  type CalendarProposalMark,
  canMoveCalendarWorkout,
} from "./calendar-move-model";
import { calendarProposalStyle } from "./calendar-proposal-appearance";
import {
  calendarDropDayClass,
  type CalendarDropAppearance,
} from "./calendar-workout-drop";
import { CalendarWorkoutPreview } from "./CalendarWorkoutPreview";
import {
  calendarActivityClassName,
  calendarExternalWorkoutStatusClassName,
  calendarMarkerColors,
  calendarWorkoutStatusClassName,
} from "./calendar-colors";
import { resolveExternalWorkoutOriginVisual } from "./external-workout-origin";
import { calendarMonthFirstDayLabel } from "./calendar-weekday-labels";

const CalendarWorkoutDialog = dynamic(
  () =>
    import("./CalendarWorkoutDialog").then(
      (module) => module.CalendarWorkoutDialog,
    ),
  { ssr: false },
);

export type CalendarWorkoutInspectorConfig = {
  readOnly?: boolean;
  preferInitialWorkout?: boolean;
  isDraftAddition?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  onOpen?: (trigger?: HTMLElement | null) => void;
  onEdit?: (trigger?: HTMLElement | null) => void;
  onSaveEdit?: (
    workout: PlanWorkout,
    payload: WorkoutEditorPayload,
  ) => Promise<void>;
  closeOnSaveEdit?: boolean;
  saveLabel?: string;
  onDelete?: () => void | Promise<void | boolean>;
  confirmDelete?: boolean;
  hideDelete?: boolean;
  onMove?: (trigger?: HTMLElement | null) => void;
  onUndo?: () => void;
  undoLabel?: string;
  undoAriaLabel?: string;
  undoDisabled?: boolean;
  onAskCoach?: (prompt: string) => void;
};

export type CalendarWorkoutPresentation = {
  revealed?: boolean;
  caption?: string;
  mark?: CalendarProposalMark;
  readOnly?: boolean;
  contextMenu?: (trigger: React.ReactElement) => React.ReactElement;
  inspector?: CalendarWorkoutInspectorConfig;
};

type MarkerIconComponent = React.ComponentType<Omit<HugeIconProps, "icon">>;

function createMarkerIcon(icon: HugeIconData): MarkerIconComponent {
  return function CalendarMarkerIcon(props: Omit<HugeIconProps, "icon">) {
    return <HugeIcon icon={icon} {...props} />;
  };
}

export const DAY_MARKER_META: Record<
  CalendarDayMarkerType,
  { zh: string; en: string; icon: MarkerIconComponent; className: string }
> = {
  REST: {
    zh: "休息日",
    en: "Rest Day",
    icon: createMarkerIcon(Moon02Icon),
    className: calendarMarkerColors.REST.surface,
  },
  SICK: {
    zh: "疾病",
    en: "Sick",
    icon: createMarkerIcon(ThermometerIcon),
    className: calendarMarkerColors.SICK.surface,
  },
  INJURED: {
    zh: "受伤",
    en: "Injured",
    icon: createMarkerIcon(BandageIcon),
    className: calendarMarkerColors.INJURED.surface,
  },
  VACATION: {
    zh: "假期",
    en: "Vacation",
    icon: createMarkerIcon(TreePalmIcon),
    className: calendarMarkerColors.VACATION.surface,
  },
  AVAILABILITY: {
    zh: "可用时间",
    en: "Available",
    icon: createMarkerIcon(Clock01Icon),
    className: calendarMarkerColors.AVAILABILITY.surface,
  },
  NOTE: {
    zh: "备注",
    en: "Note",
    icon: createMarkerIcon(Note01Icon),
    className: calendarMarkerColors.NOTE.surface,
  },
};

type CalendarDayButtonProps = {
  date: Dayjs;
  isPast: boolean;
  isToday: boolean;
  isSelected: boolean;
  isInDragRange?: boolean;
  isHighlighted?: boolean;
  selectedRangeCount?: number;
  dayMarker?: CalendarDayMarker;
  cardDensity?: CalendarCardDensity;
  pendingChanges?: PendingCalendarChange[];
  activities?: Activity[];
  planWorkouts?: PlanWorkout[];
  competitionLaneCount?: number;
  tss?: number;
  onSelect: () => boolean | void;
  onPointerDownCell?: (dateKey: string, event: React.PointerEvent) => void;
  onPointerEnterCell?: (dateKey: string) => void;
  onSelectWorkout?: (workout: PlanWorkout) => void;
  workoutDrag?: {
    acceptsDropEvent: boolean;
    appearance?: CalendarDropAppearance;
    onStart: (workout: PlanWorkout) => void;
    onHover: () => void;
    onLeave: () => void;
    onDrop: (workoutId: string) => void;
  };
  presentWorkout?: (workout: PlanWorkout) => CalendarWorkoutPresentation;
  onCreate?: (kind: CalendarCreateKind) => void;
  onSetMarker?: (type: CalendarDayMarkerType | null) => void;
  onEditMarker?: () => void;
  onDeleteMarker?: () => void;
  onAskCoach?: () => void;
  onAskCoachActivity?: (activity: Activity) => void;
  onDeleteActivity?: (activity: Activity) => void;
  onSelectActivity?: (activity: Activity) => void;
  createWorkoutOnly?: boolean;
  onRequestMove?: (workout: PlanWorkout, trigger?: HTMLElement | null) => void;
  getMoveWorkout?: (workout: PlanWorkout) => PlanWorkout | undefined;
};

function isCoachSurfaceEvent(event: Event): boolean {
  const detail = (event as CustomEvent<{ originalEvent?: Event }>).detail;
  const original = detail?.originalEvent;
  const path =
    typeof original?.composedPath === "function"
      ? original.composedPath()
      : typeof event.composedPath === "function"
        ? event.composedPath()
        : [];
  for (const node of path) {
    if (node instanceof Element && node.hasAttribute("data-coach-surface")) {
      return true;
    }
  }
  const target = original?.target ?? event.target;
  return (
    target instanceof Element && Boolean(target.closest("[data-coach-surface]"))
  );
}

/** Keep calendar popovers inside the main workspace so opening the coach side panel repositions rather than covers them. */
function useCalendarPopoverBoundary(
  open: boolean,
  triggerRef: React.RefObject<HTMLButtonElement | null>,
) {
  const [boundary, setBoundary] = React.useState<HTMLElement | null>(null);

  React.useLayoutEffect(() => {
    if (!open) {
      setBoundary(null);
      return;
    }
    const nextBoundary =
      triggerRef.current?.closest<HTMLElement>(
        "[data-calendar-popover-boundary]",
      ) ?? null;
    setBoundary(nextBoundary);
    if (!nextBoundary || typeof ResizeObserver === "undefined") return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        window.dispatchEvent(new Event("resize"));
      });
    });
    observer.observe(nextBoundary);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [open, triggerRef]);

  return boundary;
}

/** Preserve keyboard focus without taking it back from a newly selected card. */
function useCalendarPopoverFocus() {
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const interactedOutside = React.useRef(false);
  return {
    triggerRef,
    onPointerDownOutside: (event: Event) => {
      if (isCoachSurfaceEvent(event)) event.preventDefault();
    },
    onFocusOutside: (event: Event) => {
      if (isCoachSurfaceEvent(event)) event.preventDefault();
    },
    onInteractOutside: (event: Event) => {
      if (isCoachSurfaceEvent(event)) {
        event.preventDefault();
        return;
      }
      if (!event.defaultPrevented) interactedOutside.current = true;
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      if (!interactedOutside.current)
        triggerRef.current?.focus({ preventScroll: true });
      interactedOutside.current = false;
    },
  };
}

function WorkoutDialogCard({
  workout,
  activity,
  trigger,
  onMove,
  readOnly = false,
  contextMenu,
  inspector,
}: {
  workout: PlanWorkout;
  activity?: Activity;
  trigger: React.ReactElement<React.HTMLAttributes<HTMLElement>>;
  onMove?: (workout: PlanWorkout, trigger?: HTMLElement | null) => void;
  readOnly?: boolean;
  contextMenu?: (trigger: React.ReactElement) => React.ReactElement;
  inspector?: CalendarWorkoutInspectorConfig;
}) {
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLElement | null>(null);

  const interactiveTrigger = React.cloneElement(trigger, {
    onClick: (event: React.MouseEvent<HTMLElement>) => {
      trigger.props.onClick?.(event);
      triggerRef.current = event.currentTarget;
      if (inspector?.onOpen) {
        inspector.onOpen(event.currentTarget);
        return;
      }
      setOpen(true);
    },
  });

  const wrappedTrigger = contextMenu ? (
    contextMenu(interactiveTrigger)
  ) : readOnly ? (
    interactiveTrigger
  ) : (
    <CalendarWorkoutContextMenu
      workout={workout}
      onMove={onMove}
      onDelete={inspector?.onDelete}
      confirmDelete={inspector?.confirmDelete}
      trigger={interactiveTrigger}
    />
  );

  if (inspector?.onOpen) {
    return wrappedTrigger;
  }

  return (
    <>
      {wrappedTrigger}
      {open ? (
        <CalendarWorkoutDialog
          open
          onOpenChange={setOpen}
          workout={workout}
          preferInitialWorkout={inspector?.preferInitialWorkout}
          isDraftAddition={inspector?.isDraftAddition}
          activity={activity}
          readOnly={inspector?.readOnly ?? readOnly}
          canEditOverride={inspector?.canEdit}
          canDeleteOverride={inspector?.canDelete}
          onSaveEdit={inspector?.onSaveEdit}
          closeOnSaveEdit={inspector?.closeOnSaveEdit}
          saveLabel={inspector?.saveLabel}
          onDeleteWorkout={inspector?.onDelete}
          confirmDelete={inspector?.confirmDelete}
          hideDelete={inspector?.hideDelete}
          onMoveWorkout={
            inspector?.onMove
              ? () => {
                  const triggerEl = triggerRef.current;
                  setOpen(false);
                  inspector.onMove?.(triggerEl);
                }
              : onMove
                ? () => {
                    const triggerEl = triggerRef.current;
                    setOpen(false);
                    onMove(workout, triggerEl);
                  }
                : undefined
          }
          onUndoWorkout={
            inspector?.onUndo
              ? () => {
                  inspector.onUndo?.();
                  setOpen(false);
                }
              : undefined
          }
          undoLabel={inspector?.undoLabel}
          undoAriaLabel={inspector?.undoAriaLabel}
          undoDisabled={inspector?.undoDisabled}
          onAskCoach={inspector?.onAskCoach}
          onDeleted={() => setOpen(false)}
          onCloseAutoFocus={(event) => {
            if (triggerRef.current?.isConnected) {
              event.preventDefault();
              triggerRef.current.focus({ preventScroll: true });
            }
          }}
        />
      ) : null}
    </>
  );
}

function ActivityPopoverCard({
  activity,
  trigger,
}: {
  activity: Activity;
  trigger: React.ReactElement;
}) {
  const [open, setOpen] = React.useState(false);
  const [detailOpen, setDetailOpen] = React.useState(false);
  const {
    triggerRef,
    onPointerDownOutside,
    onFocusOutside,
    onInteractOutside,
    onCloseAutoFocus,
  } = useCalendarPopoverFocus();
  const collisionBoundary = useCalendarPopoverBoundary(open, triggerRef);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next && detailOpen) return;
        setOpen(next);
      }}
    >
      <PopoverTrigger ref={triggerRef} asChild>
        {trigger}
      </PopoverTrigger>
      <PopoverContent
        animated={false}
        side="right"
        align="start"
        sideOffset={8}
        collisionBoundary={collisionBoundary}
        collisionPadding={16}
        sticky="always"
        onPointerDownOutside={onPointerDownOutside}
        onFocusOutside={onFocusOutside}
        onInteractOutside={onInteractOutside}
        onCloseAutoFocus={onCloseAutoFocus}
        onEscapeKeyDown={(event) => {
          // Radix sees Escape in document capture before the editor's handler.
          if (event.target instanceof Element && event.target.closest("[data-activity-title-editor]")) {
            event.preventDefault();
          }
        }}
        onClick={(e) => e.stopPropagation()}
        className="flex h-[46rem] max-h-[min(76dvh,var(--radix-popover-content-available-height))] w-[390px] flex-col overflow-hidden rounded-popover bg-popover p-0 text-popover-foreground shadow-popover"
      >
        <CalendarActivityInspector
          activity={activity}
          onClose={() => setOpen(false)}
          onDeleted={() => setOpen(false)}
          onDetailOpenChange={setDetailOpen}
        />
      </PopoverContent>
    </Popover>
  );
}

export function formatStandaloneCalendarActivitySummary(
  act: {
    activityName?: string | null;
    sportType?: string;
    subSportType?: string | null;
    sportDefinitionCode?: string;
    startTime?: string | Date | null;
    timezone?: string | null;
    timerTime?: number;
    duration?: number;
    elapsedTime?: number;
    distance?: number;
    load?: number | null;
    tss?: number | null;
    trainingLoad?: number | null;
  },
  locale: string,
  translateActivityTitle?: ActivityTitleTranslator,
) {
  const zh = locale.startsWith("zh");
  const visual = getActivitySportVisual(
    (act.sportType ?? "UNKNOWN") as Parameters<typeof getActivitySportVisual>[0],
    act.sportDefinitionCode ??
      act.subSportType ??
      (act.sportType === "WALKING" || act.sportType === "HIKING"
        ? act.sportType
        : null),
  );
  const isStrength =
    visual === "strength" ||
    act.sportDefinitionCode === "STRENGTH_TRAINING" ||
    act.sportType === "STRENGTH" ||
    /力量|核心|推拉/.test(act.activityName ?? "");

  const sportStyle = isStrength
    ? { label: zh ? "力量" : "Strength", icon: STRENGTH_SPORT_ICON }
    : visual === "walking"
      ? { label: zh ? "步行" : "Walk", icon: RunningShoesIcon }
      : visual === "run"
        ? { label: zh ? "跑步" : "Run", icon: RunningShoesIcon }
        : visual === "cycling"
          ? { label: zh ? "骑行" : "Bike", icon: Bicycle01Icon }
          : visual === "swim"
            ? { label: zh ? "游泳" : "Swim", icon: SwimmingIcon }
            : visual === "hiking"
              ? { label: zh ? "徒步" : "Hike", icon: MountainIcon }
              : { label: zh ? "活动" : "Activity", icon: Activity01Icon };

  const durSec =
    Number(act.timerTime ?? act.duration ?? act.elapsedTime ?? 0) || 0;
  let durText: string | null = null;
  if (durSec > 0) {
    const totalMinutes = Math.max(1, Math.round(durSec / 60));
    if (totalMinutes >= 60) {
      const hours = Math.floor(totalMinutes / 60);
      const mins = totalMinutes % 60;
      durText = mins > 0 ? `${hours}h${mins}m` : `${hours}h`;
    } else {
      durText = `${totalMinutes}m`;
    }
  }
  const distM = Number(act.distance ?? 0) || 0;
  const distText =
    distM >= 1000
      ? `${(distM / 1000).toFixed(distM >= 10000 ? 1 : 2)}km`
      : distM > 0
        ? `${Math.round(distM)}m`
        : null;
  const loadVal = Number(act.load ?? act.tss ?? act.trainingLoad ?? 0) || 0;
  const loadText = loadVal > 0 ? formatLoadWithUnit(loadVal, locale) : null;
  const displayTitle = translateActivityTitle
    ? getLocalizedActivityTitle(act, translateActivityTitle, sportStyle.label)
    : act.activityName?.trim() || sportStyle.label;
  return { sportStyle, durText, distText, loadText, displayTitle };
}

export function CalendarDayButton({
  date,
  isPast,
  isToday,
  isSelected,
  isInDragRange = false,
  isHighlighted = false,
  selectedRangeCount = 1,
  dayMarker,
  cardDensity = "expanded",
  pendingChanges = [],
  activities = [],
  planWorkouts = [],
  competitionLaneCount = 0,
  tss,
  onSelect,
  onPointerDownCell,
  onPointerEnterCell,
  onSelectWorkout,
  workoutDrag,
  presentWorkout,
  onCreate,
  onSetMarker,
  onEditMarker,
  onDeleteMarker,
  onAskCoach,
  onAskCoachActivity,
  onDeleteActivity,
  onSelectActivity,
  createWorkoutOnly,
  onRequestMove,
  getMoveWorkout,
}: CalendarDayButtonProps) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const t = useTranslations("CalendarExperience");
  const tPlan = useTranslations("V2PlanDetailPage");
  const tActivityTitle = useTranslations("ActivityTitle");

  const pendingByWorkoutId = new Map<string, PendingCalendarChange>();
  const pendingAdds: PendingCalendarChange[] = [];
  for (const ch of pendingChanges) {
    if (ch.workoutId) pendingByWorkoutId.set(ch.workoutId, ch);
    else if (ch.action === "add") pendingAdds.push(ch);
  }

  const { sessions, standaloneActivities } = groupCalendarDaySessions(
    planWorkouts,
    activities,
  );
  const standaloneSummaries = disambiguateDuplicateActivityTitles(
    standaloneActivities.map((act) => {
      const actRecord = act as unknown as {
        activityName?: string | null;
        titleSource?: string | null;
        sportType?: string;
        subSportType?: string | null;
        sportDefinitionCode?: string;
        startTime?: string | Date | null;
        timezone?: string | null;
        timerTime?: number;
        duration?: number;
        elapsedTime?: number;
        distance?: number;
        load?: number | null;
        tss?: number | null;
        trainingLoad?: number | null;
      };
      const summary = formatStandaloneCalendarActivitySummary(
        actRecord,
        locale,
        tActivityTitle,
      );
      return {
        act,
        ...summary,
        startTime: actRecord.startTime,
        timezone: actRecord.timezone,
      };
    }),
  );

  const renderWorkout = (workout: PlanWorkout, activity?: Activity) => {
    const title = workout.name?.trim() || t("plannedTraining");
    const status = getPlanWorkoutDisplayKind(workout);
    const presentation = presentWorkout?.(workout);
    const mark = presentation?.mark;
    const pendingChange = pendingByWorkoutId.get(workout.id);
    const source = getMoveWorkout ? getMoveWorkout(workout) : workout;
    const externalOriginVisual = resolveExternalWorkoutOriginVisual(workout);
    const draggable = Boolean(
      !presentation?.readOnly && workoutDrag && canMoveCalendarWorkout(source),
    );
    const interaction = {
      "data-calendar-workout": workout.id,
      draggable,
      onDragStart:
        draggable && workoutDrag && source
          ? (event: React.DragEvent<HTMLElement>) => {
              event.dataTransfer.setData(CALENDAR_WORKOUT_DRAG, source.id);
              event.dataTransfer.effectAllowed = "move";
              event.currentTarget.focus({ preventScroll: true });
              workoutDrag.onStart(source);
            }
          : undefined,
      onClick: (event: React.MouseEvent<HTMLElement>) => {
        event.stopPropagation();
      },
    };
    const dragClass = draggable && "cursor-grab active:cursor-grabbing";
    const card = (
      <button
        {...interaction}
        type="button"
        data-calendar-change={mark?.side}
        data-calendar-action={mark?.action}
        data-calendar-workout-id={workout.id.replace(
          /^(original:|candidate:)/,
          "",
        )}
        data-calendar-revealed={presentation?.revealed || undefined}
        style={calendarProposalStyle(mark, "card")}
        aria-label={
          presentation?.caption ? `${title} · ${presentation.caption}` : title
        }
        aria-description={
          mark ? undefined : getPlanWorkoutStatusLabel(tPlan, status)
        }
        className={cn(
          "group/workout pointer-events-auto relative flex min-w-0 flex-col gap-1 overflow-hidden rounded-control text-start transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:brightness-110",
          cardDensity === "compact"
            ? "p-1 @min-[100px]/calendar-cell:px-2 @min-[100px]/calendar-cell:py-1"
            : "p-1 @min-[100px]/calendar-cell:p-2",
          externalOriginVisual && "pl-3 @min-[100px]/calendar-cell:pl-3",
          !mark &&
            (externalOriginVisual
              ? calendarExternalWorkoutStatusClassName(status)
              : calendarWorkoutStatusClassName(status)),
          presentation?.revealed &&
            "ring-2 ring-primary ring-offset-1 ring-offset-background",
          pendingChange?.action === "remove" && "bg-rose-500/[0.10] opacity-85",
          pendingChange?.action === "update" && "bg-amber-500/[0.10]",
          dragClass,
        )}
      >
        {externalOriginVisual ? (
          <span
            aria-hidden="true"
            data-workout-origin-rail={externalOriginVisual.id}
            className={cn(
              "pointer-events-none absolute inset-y-1 left-1 w-[3px] rounded-full",
              externalOriginVisual.railClassName,
            )}
          />
        ) : null}
        <CalendarWorkoutPreview
          workout={workout}
          activity={activity}
          title={title}
          caption={presentation?.caption}
          captionTone={mark?.action === "delete" ? "destructive" : undefined}
          density={cardDensity}
          pendingAction={pendingChange?.action}
          draggable={draggable}
        />
      </button>
    );
    return (
      <WorkoutDialogCard
        workout={workout}
        activity={activity}
        trigger={card}
        onMove={onRequestMove}
        readOnly={presentation?.readOnly}
        contextMenu={presentation?.contextMenu}
        inspector={presentation?.inspector}
      />
    );
  };

  const dateKey = date.format("YYYY-MM-DD");
  const isFirstOfMonth = date.date() === 1;
  const period = isToday ? "today" : isPast ? "past" : "future";
  const dropHandlers = {
    "data-calendar-date": dateKey,
    "data-calendar-period": period,
    "data-workout-drop": workoutDrag?.appearance,
    onDragOver: workoutDrag?.acceptsDropEvent
      ? (event: React.DragEvent<HTMLElement>) => {
          if (!event.dataTransfer.types.includes(CALENDAR_WORKOUT_DRAG)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          workoutDrag.onHover();
        }
      : undefined,
    onDragLeave:
      workoutDrag?.appearance === "target"
        ? (event: React.DragEvent<HTMLElement>) => {
            const next = event.relatedTarget;
            if (next instanceof Node && event.currentTarget.contains(next))
              return;
            workoutDrag.onLeave();
          }
        : undefined,
    onDrop: workoutDrag?.acceptsDropEvent
      ? (event: React.DragEvent<HTMLElement>) => {
          const workoutId = event.dataTransfer.getData(CALENDAR_WORKOUT_DRAG);
          if (!workoutId) return;
          event.preventDefault();
          workoutDrag.onDrop(workoutId);
        }
      : undefined,
  };
  const dropClass =
    workoutDrag?.appearance && calendarDropDayClass[workoutDrag.appearance];
  const hasDateMenu = Boolean(onCreate || onSetMarker);
  const withDateMenu = (cell: React.ReactElement) =>
    hasDateMenu ? (
      <CalendarDateContextMenu
        trigger={cell}
        onCreate={onCreate}
        workoutOnly={createWorkoutOnly}
        onSetMarker={onSetMarker}
        onAskCoach={onAskCoach}
        hasMarker={Boolean(dayMarker)}
        selectedDayCount={selectedRangeCount}
      />
    ) : (
      cell
    );

  const markerMeta = dayMarker ? DAY_MARKER_META[dayMarker.type] : null;
  const MarkerIcon = markerMeta?.icon;

  const dayCell = (
    <div
      {...dropHandlers}
      tabIndex={hasDateMenu ? -1 : undefined}
      onPointerDown={(event) => {
        if (event.button !== 0 || event.ctrlKey || event.metaKey) return;
        const target = event.target;
        // Portalled inspectors and cards must bubble to the dismiss layer, not select a day.
        if (
          !(target instanceof Element) ||
          !event.currentTarget.contains(target)
        )
          return;
        if (
          target.closest(
            "[data-calendar-workout], [data-calendar-activity], [data-calendar-date-add]",
          )
        )
          return;
        onPointerDownCell?.(dateKey, event);
      }}
      onPointerEnter={() => {
        onPointerEnterCell?.(dateKey);
      }}
      className={cn(
        "group relative flex min-h-[116px] min-w-0 flex-col items-center rounded-control p-1 text-center transition-[background-color,box-shadow] duration-200 ease-out md:min-h-[176px] md:items-stretch md:px-2 md:py-2 md:text-left",
        "touch-manipulation select-none text-foreground ring-inset",
        isInDragRange
          ? "bg-brand/14 dark:bg-brand/18"
          : isToday
            ? todayColumnBgClassName
            : isPast
              ? "bg-background hover:bg-muted/45 dark:bg-card/55 dark:hover:bg-card/85"
              : "bg-card hover:bg-muted/60 dark:hover:bg-surface-pressed/75",
        isSelected &&
          !isHighlighted &&
          "ring-2 ring-inset ring-brand/70 bg-brand-soft/30 dark:bg-brand-soft/20",
        isHighlighted && "ring-2 ring-inset ring-brand animate-pulse",
        dropClass,
      )}
      data-calendar-selected={isSelected ? "true" : undefined}
    >
      <button
        type="button"
        aria-label={dateKey}
        aria-current={isToday ? "date" : undefined}
        aria-pressed={isSelected}
        onClick={() => {
          onSelect();
        }}
        className="absolute inset-0 rounded-[inherit] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      />
      <div className="pointer-events-none relative z-10 flex w-full items-center justify-between gap-1">
        <div className="flex min-w-0 items-center gap-1">
          <span
            data-calendar-date-label=""
            className={cn(
              "truncate text-caption tracking-tight transition-colors duration-200 ease-out md:text-body",
              isToday
                ? todayDateLabelClassName
                : cn(
                  isFirstOfMonth || isSelected ? "font-semibold" : "font-medium",
                  isSelected
                    ? "text-brand-text"
                    : !isPast
                      ? "text-foreground"
                      : "text-muted-foreground",
                  ),
            )}
          >
            {isToday
              ? zh
                ? "今天"
                : "Today"
              : isFirstOfMonth
                ? calendarMonthFirstDayLabel(dateKey, locale)
                : date.format("D")}
          </span>
          {isToday ? <TodayDot /> : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {hasDateMenu ? (
            <CalendarDateActionMenu
              onCreate={onCreate}
              workoutOnly={createWorkoutOnly}
              onSetMarker={onSetMarker}
              hasMarker={Boolean(dayMarker)}
              selectedDayCount={selectedRangeCount}
              trigger={
                <button
                  type="button"
                  data-calendar-date-add={dateKey}
                  aria-label={t("interactions.dayMenuTrigger", {
                    date: dateKey,
                  })}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => event.stopPropagation()}
                  className={cn(
                    "pointer-events-auto inline-flex size-5 shrink-0 items-center justify-center rounded-micro text-muted-foreground transition-opacity duration-150",
                    "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100 focus-visible:opacity-100",
                    "hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  )}
                >
                  <HugeIcon icon={Add01Icon} className="size-3.5" aria-hidden="true" />
                </button>
              }
            />
          ) : null}
          {tss !== undefined ? (
            <div
              className={cn(
                "text-caption font-medium tabular-nums",
                tss > 0
                  ? "text-load"
                  : !isPast
                    ? "text-muted-foreground/70"
                    : "text-muted-foreground/45",
              )}
            >
              {tss > 0 ? Math.round(tss) : "--"}
            </div>
          ) : null}
        </div>
      </div>

      <div className="@container/calendar-cell pointer-events-none relative z-10 flex w-full min-w-0 flex-col">
        <div
          className="mt-1 flex flex-1 flex-col gap-1"
          style={
            competitionLaneCount > 0
              ? { paddingTop: competitionLaneCount * 22 }
              : undefined
          }
        >
          {markerMeta && MarkerIcon ? (
            <>
              <div
                className="hidden h-6 shrink-0 md:block"
                aria-hidden="true"
              />
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onEditMarker?.();
                }}
                title={dayMarker?.note || (zh ? markerMeta.zh : markerMeta.en)}
                className={cn(
                  "pointer-events-auto flex w-full items-center gap-2 rounded-control px-2 py-1 text-left text-caption font-medium transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden",
                  markerMeta.className,
                )}
              >
                <MarkerIcon className="size-3 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {dayMarker?.note?.split("\n")[0] ||
                    (zh ? markerMeta.zh : markerMeta.en)}
                </span>
              </button>
            </>
          ) : null}

          {sessions.map(({ workout, activity }) => (
            <React.Fragment key={workout.id}>
              {renderWorkout(workout, activity)}
            </React.Fragment>
          ))}

          {pendingAdds.map((added) => (
            <div
              key={added.id}
              className="flex flex-col gap-1 overflow-hidden rounded-control bg-success-soft p-2 text-left"
            >
              <div className="-mx-2 -mt-2 mb-1 bg-success px-2 py-1 text-caption font-medium text-white">
                {zh ? "新增" : "Add"}
              </div>
              <div className="truncate text-caption font-medium text-foreground">
                {added.title}
              </div>
              {added.durationMinutes ? (
                <div className="text-caption tabular-nums text-muted-foreground">
                  {added.durationMinutes}m
                </div>
              ) : null}
            </div>
          ))}

          {standaloneSummaries.map(
            ({
              act,
              sportStyle,
              durText,
              distText,
              loadText,
              displayTitle,
              disambiguationTime,
            }) => {
              return (
                <ActivityPopoverCard
                  key={act.hashId || act.id}
                  activity={act}
                  trigger={
                    <button
                      type="button"
                      data-calendar-activity={act.hashId || act.id}
                      onClick={(e) => e.stopPropagation()}
                      title={[
                        disambiguationTime,
                        displayTitle,
                        durText,
                        distText,
                        loadText,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      className={cn(
                        "@container/calendar-card pointer-events-auto flex w-full min-w-0 flex-col gap-1 overflow-hidden rounded-control text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        cardDensity === "compact"
                          ? "p-1 @min-[100px]/calendar-cell:px-2 @min-[100px]/calendar-cell:py-1"
                          : "p-1 @min-[100px]/calendar-cell:p-2",
                        calendarActivityClassName,
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2 @max-[84px]/calendar-card:gap-1">
                        <HugeIcon
                          icon={sportStyle.icon}
                          className="size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        {disambiguationTime ? (
                          <span
                            data-calendar-activity-disambiguation-time=""
                            className="shrink-0 text-caption tabular-nums text-muted-foreground"
                          >
                            {disambiguationTime}
                          </span>
                        ) : null}
                        <span className="min-w-0 flex-1 truncate text-caption font-medium text-foreground">
                          {displayTitle}
                        </span>
                      </div>
                      {durText || distText || loadText ? (
                        <div
                          className={cn(
                            "min-w-0 text-caption leading-5 tabular-nums text-muted-foreground @min-[100px]/calendar-card:pl-5",
                            cardDensity === "compact"
                              ? "flex items-center gap-x-2 overflow-hidden"
                              : "flex flex-wrap items-center gap-x-2 @max-[84px]/calendar-card:block @max-[84px]/calendar-card:truncate",
                          )}
                        >
                          {durText ? (
                            <span className="shrink-0 font-medium text-foreground/85">
                              {durText}
                            </span>
                          ) : null}
                          {distText ? (
                            <span className="shrink-0 @max-[84px]/calendar-card:hidden">
                              {distText}
                            </span>
                          ) : null}
                          {loadText ? (
                            <span className="min-w-0 truncate @max-[112px]/calendar-card:hidden">
                              {loadText}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </button>
                  }
                />
              );
            },
          )}
        </div>
      </div>
    </div>
  );
  return withDateMenu(dayCell);
}

"use client";

import { useRef, useState, type ReactElement } from "react";
import {
  Bandage,
  CalendarPlus,
  Check,
  Eraser,
  Flag,
  LayoutGrid,
  Moon,
  Palmtree,
  Sparkles,
  StickyNote,
  Thermometer,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { PlanWorkout } from "@/api/plans";
import type { CalendarDayMarkerType } from "@/api/calendar-markers";
import { usePlanWorkoutDetail } from "@/api/usePlans";
import { useWorkoutDetailCommands } from "@/components/plan/use-workout-detail-commands";
import { WorkoutDetailActions } from "@/components/plan/workout-detail-actions";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  coachWorkspaceBridge,
  useCoachWorkspaceBridge,
  type CalendarCardDensity,
} from "@/components/coach-panel/coach-workspace-bridge";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { canMoveCalendarWorkout } from "./calendar-move-model";
import { calendarCompetitionIconClassName, calendarMarkerColors } from "./calendar-colors";

export type CalendarCreateKind = "workout" | "competition";

export function CalendarWorkoutContextMenu({
  workout,
  trigger,
  onMove,
}: {
  workout: PlanWorkout;
  trigger: ReactElement;
  onMove?: (workout: PlanWorkout, trigger?: HTMLElement | null) => void;
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const t = useTranslations("CalendarExperience");
  const coachPanel = useCoachPanel();
  const { cardDensity } = useCoachWorkspaceBridge();
  const [open, setOpen] = useState(false);
  const { data: details } = usePlanWorkoutDetail(
    workout.planId ?? undefined,
    workout.id,
    open && Boolean(workout.planId) && !workout.capabilities,
  );
  const course = details ?? workout;
  const commands = useWorkoutDetailCommands(course);
  return (
    <WorkoutDetailActions
      {...commands}
      contextTrigger={trigger}
      onContextOpenChange={setOpen}
      onMove={
        onMove && canMoveCalendarWorkout(course)
          ? (element) => onMove(course, element)
          : undefined
      }
      extraContextItems={
        <ContextMenuGroup>
          <ContextMenuItem
            onSelect={() => {
              const title = course.name?.trim() || (zh ? "训练课" : "Workout");
              coachPanel.openWithPrompt({
                prompt: zh
                  ? `请帮我调整 ${course.scheduledDate ?? ""} 的训练课「${title}」。`
                  : `Please help me adjust workout "${title}" on ${course.scheduledDate ?? ""}.`,
              });
            }}
          >
            <Sparkles className="size-3.5 text-brand" aria-hidden="true" />
            <span>{zh ? "用 AI 编辑" : "Edit with AI"}</span>
          </ContextMenuItem>
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <LayoutGrid className="size-3.5" aria-hidden="true" />
              <span>{zh ? "自定义卡片视图" : "Card view"}</span>
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="w-48">
              <ContextMenuLabel className="text-caption text-muted-foreground">
                {zh ? "全部卡片" : "All cards"}
              </ContextMenuLabel>
              {DENSITY_OPTIONS.map((opt) => (
                <ContextMenuItem
                  key={opt}
                  onSelect={() => coachWorkspaceBridge.setCardDensity(opt)}
                  className="flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium">
                      {t(`cardDensity.${opt}.label`)}
                    </div>
                    <div className="text-caption text-muted-foreground">
                      {t(`cardDensity.${opt}.description`)}
                    </div>
                  </div>
                  {cardDensity === opt ? (
                    <Check className="mt-1 size-3.5 shrink-0 text-brand" />
                  ) : null}
                </ContextMenuItem>
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
        </ContextMenuGroup>
      }
    />
  );
}

const MARKER_MENU_ITEMS: ReadonlyArray<{
  type: Exclude<CalendarDayMarkerType, "AVAILABILITY">;
  zh: string;
  en: string;
  icon: typeof Moon;
  colorClass: string;
}> = [
  { type: "SICK", zh: "疾病", en: "Sick", icon: Thermometer, colorClass: calendarMarkerColors.SICK.icon },
  { type: "INJURED", zh: "受伤", en: "Injured", icon: Bandage, colorClass: calendarMarkerColors.INJURED.icon },
  { type: "REST", zh: "休息日", en: "Rest Day", icon: Moon, colorClass: calendarMarkerColors.REST.icon },
  { type: "VACATION", zh: "假期", en: "Vacation", icon: Palmtree, colorClass: calendarMarkerColors.VACATION.icon },
  { type: "NOTE", zh: "备注", en: "Note", icon: StickyNote, colorClass: calendarMarkerColors.NOTE.icon },
];

const DENSITY_OPTIONS: readonly CalendarCardDensity[] = ["expanded", "medium", "compact"];

export function CalendarDateContextMenu({
  trigger,
  onCreate,
  onAdjustSchedule,
  onSetMarker,
  onAskCoach,
  hasMarker = false,
  selectedDayCount = 1,
  workoutOnly,
}: {
  trigger: ReactElement;
  onCreate: (kind: CalendarCreateKind) => void;
  onAdjustSchedule?: () => void;
  onSetMarker?: (type: CalendarDayMarkerType | null) => void;
  onAskCoach?: () => void;
  hasMarker?: boolean;
  selectedDayCount?: number;
  workoutOnly?: boolean;
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const t = useTranslations("CalendarExperience");
  const scheduleT = useTranslations("CalendarSchedule");
  const tMove = useTranslations("CalendarMove");
  const { cardDensity } = useCoachWorkspaceBridge();
  const element = useRef<HTMLSpanElement>(null);
  const openingDialog = useRef(false);

  const create = (kind: CalendarCreateKind) => {
    openingDialog.current = true;
    onCreate(kind);
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild ref={element}>
        {trigger}
      </ContextMenuTrigger>
      <ContextMenuContent
        className="w-52"
        onClick={(event) => event.stopPropagation()}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (!openingDialog.current)
            element.current?.focus({ preventScroll: true });
          openingDialog.current = false;
        }}
      >
        <ContextMenuLabel className="text-caption font-medium text-muted-foreground">
          {selectedDayCount > 1
            ? zh
              ? `已选 ${selectedDayCount} 天`
              : `${selectedDayCount} days selected`
            : zh
              ? "添加到日历"
              : "Add to calendar"}
        </ContextMenuLabel>
        <ContextMenuGroup>
          <ContextMenuItem onSelect={() => create("workout")}>
            <CalendarPlus className="size-3.5" aria-hidden="true" />
            {t("createWorkoutButton")}
          </ContextMenuItem>
        </ContextMenuGroup>

        {onSetMarker || !workoutOnly ? (
          <>
            <ContextMenuSeparator />
            <ContextMenuLabel className="text-caption font-medium text-muted-foreground">
              {zh ? "日程安排" : "Schedule Status"}
            </ContextMenuLabel>
            <ContextMenuGroup>
              {!workoutOnly ? <ContextMenuItem onSelect={() => create("competition")}>
                <Flag className={`size-3.5 ${calendarCompetitionIconClassName}`} aria-hidden="true" />
                {scheduleT("types.COMPETITION")}
              </ContextMenuItem> : null}
              {onSetMarker ? MARKER_MENU_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <ContextMenuItem
                    key={item.type}
                    onSelect={() => onSetMarker(item.type)}
                  >
                    <Icon className={`size-3.5 ${item.colorClass}`} aria-hidden="true" />
                    <span>{zh ? item.zh : item.en}</span>
                  </ContextMenuItem>
                );
              }) : null}
              {onSetMarker && (hasMarker || selectedDayCount > 1) ? (
                <ContextMenuItem onSelect={() => onSetMarker(null)}>
                  <Eraser className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  <span>{zh ? "清除日期标记" : "Clear day marker"}</span>
                </ContextMenuItem>
              ) : null}
            </ContextMenuGroup>
          </>
        ) : null}

        <ContextMenuSeparator />
        <ContextMenuGroup>
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <LayoutGrid className="size-3.5" aria-hidden="true" />
              <span>{zh ? "自定义卡片视图" : "Card view"}</span>
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="w-48">
              <ContextMenuLabel className="text-caption text-muted-foreground">
                {zh ? "全部卡片" : "All cards"}
              </ContextMenuLabel>
              {DENSITY_OPTIONS.map((opt) => (
                <ContextMenuItem
                  key={opt}
                  onSelect={() => coachWorkspaceBridge.setCardDensity(opt)}
                  className="flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium">
                      {t(`cardDensity.${opt}.label`)}
                    </div>
                    <div className="text-caption text-muted-foreground">
                      {t(`cardDensity.${opt}.description`)}
                    </div>
                  </div>
                  {cardDensity === opt ? (
                    <Check className="mt-1 size-3.5 shrink-0 text-brand" />
                  ) : null}
                </ContextMenuItem>
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
        </ContextMenuGroup>
      </ContextMenuContent>
    </ContextMenu>
  );
}

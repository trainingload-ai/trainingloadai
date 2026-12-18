"use client";

import { useRef, useState, type ReactElement } from "react";
import {
  BandageIcon,
  BubbleChatIcon,
  CalendarAdd01Icon,
  EraserIcon,
  Flag01Icon,
  GridViewIcon,
  Moon02Icon,
  Note01Icon,
  ThermometerIcon,
  Tick02Icon,
  TreePalmIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon, type HugeIconData } from "@/components/ui/huge-icon";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  coachWorkspaceBridge,
  useCoachWorkspaceBridge,
  type CalendarCardDensity,
} from "@/components/coach-panel/coach-workspace-bridge";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { canMoveCalendarWorkout, isReadOnlyWorkoutOrigin } from "./calendar-move-model";
import { getThirdPartyProviderDisplayName } from "@/components/icons/third-party-provider-logo";
import { calendarCompetitionIconClassName, calendarMarkerColors } from "./calendar-colors";

export type CalendarCreateKind = "workout" | "competition";

function CardDensitySubMenu({
  zh,
  cardDensity,
}: {
  zh: boolean;
  cardDensity: CalendarCardDensity;
}) {
  const t = useTranslations("CalendarExperience");
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger>
        <HugeIcon icon={GridViewIcon} className="size-3.5" aria-hidden="true" />
        <span>{zh ? "自定义卡片视图" : "Card view"}</span>
      </ContextMenuSubTrigger>
      <ContextMenuSubContent className="w-60">
        <ContextMenuLabel className="text-caption text-muted-foreground">
          {zh ? "全部卡片" : "All cards"}
        </ContextMenuLabel>
        {DENSITY_OPTIONS.map((opt) => (
          <ContextMenuItem
            key={opt}
            onSelect={() => coachWorkspaceBridge.setCardDensity(opt)}
            className="h-auto items-start justify-between gap-2 py-2"
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="text-body font-medium leading-5 text-foreground">
                {t(`cardDensity.${opt}.label`)}
              </div>
              <div className="text-caption leading-4 text-muted-foreground">
                {t(`cardDensity.${opt}.description`)}
              </div>
            </div>
            {cardDensity === opt ? (
              <HugeIcon
                icon={Tick02Icon}
                className="mt-1 size-4 shrink-0 text-brand"
                aria-hidden="true"
              />
            ) : (
              <span className="size-4 shrink-0" aria-hidden="true" />
            )}
          </ContextMenuItem>
        ))}
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
}

export function CalendarWorkoutContextMenu({
  workout,
  trigger,
  onMove,
  onDelete,
  confirmDelete,
}: {
  workout: PlanWorkout;
  trigger: ReactElement;
  onMove?: (workout: PlanWorkout, trigger?: HTMLElement | null) => void;
  onDelete?: () => void | Promise<boolean | void>;
  confirmDelete?: boolean;
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const tCalendar = useTranslations("CalendarExperience");
  const coachPanel = useCoachPanel();
  const { cardDensity } = useCoachWorkspaceBridge();
  const [open, setOpen] = useState(false);
  const { data: details } = usePlanWorkoutDetail(
    workout.planId ?? undefined,
    workout.id,
    open && Boolean(workout.planId) && !workout.capabilities,
  );
  const course = details ?? workout;
  const isReadOnlyOrigin = isReadOnlyWorkoutOrigin(course);
  const thirdPartyProviderName =
    course.origin === "THIRD_PARTY"
      ? getThirdPartyProviderDisplayName(course.sourceProvider)
      : null;
  const deleteDescription =
    course.origin === "THIRD_PARTY"
      ? thirdPartyProviderName
        ? tCalendar("workoutOrigin.thirdPartyDeleteDescription", {
            provider: thirdPartyProviderName,
          })
        : tCalendar("workoutOrigin.thirdPartyDeleteDescriptionGeneric")
      : undefined;
  const commands = useWorkoutDetailCommands(course);
  return (
    <WorkoutDetailActions
      {...commands}
      onDelete={onDelete ?? commands.onDelete}
      confirmDelete={confirmDelete ?? true}
      deleteDescription={deleteDescription}
      contextTrigger={trigger}
      onContextOpenChange={setOpen}
      onMove={
        onMove && !isReadOnlyOrigin && canMoveCalendarWorkout(course)
          ? (element) => onMove(course, element)
          : undefined
      }
      extraContextItems={
        <ContextMenuGroup>
          {!isReadOnlyOrigin ? (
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
              <HugeIcon icon={BubbleChatIcon} className="size-3.5 text-brand" aria-hidden="true" />
              <span>{zh ? "用 AI 编辑" : "Edit with AI"}</span>
            </ContextMenuItem>
          ) : null}
          <CardDensitySubMenu zh={zh} cardDensity={cardDensity} />
        </ContextMenuGroup>
      }
    />
  );
}

const MARKER_MENU_ITEMS: ReadonlyArray<{
  type: Exclude<CalendarDayMarkerType, "AVAILABILITY">;
  zh: string;
  en: string;
  icon: HugeIconData;
  colorClass: string;
}> = [
  { type: "SICK", zh: "疾病", en: "Sick", icon: ThermometerIcon, colorClass: calendarMarkerColors.SICK.icon },
  { type: "INJURED", zh: "受伤", en: "Injured", icon: BandageIcon, colorClass: calendarMarkerColors.INJURED.icon },
  { type: "REST", zh: "休息日", en: "Rest Day", icon: Moon02Icon, colorClass: calendarMarkerColors.REST.icon },
  { type: "VACATION", zh: "假期", en: "Vacation", icon: TreePalmIcon, colorClass: calendarMarkerColors.VACATION.icon },
  { type: "NOTE", zh: "备注", en: "Note", icon: Note01Icon, colorClass: calendarMarkerColors.NOTE.icon },
];

const DENSITY_OPTIONS: readonly CalendarCardDensity[] = ["expanded", "medium", "compact"];

function DropdownCardDensitySubMenu({
  zh,
  cardDensity,
}: {
  zh: boolean;
  cardDensity: CalendarCardDensity;
}) {
  const t = useTranslations("CalendarExperience");
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <HugeIcon icon={GridViewIcon} className="size-3.5" aria-hidden="true" />
        <span>{zh ? "自定义卡片视图" : "Card view"}</span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-60">
        <DropdownMenuLabel className="text-caption text-muted-foreground">
          {zh ? "全部卡片" : "All cards"}
        </DropdownMenuLabel>
        {DENSITY_OPTIONS.map((opt) => (
          <DropdownMenuItem
            key={opt}
            onSelect={() => coachWorkspaceBridge.setCardDensity(opt)}
            className="h-auto items-start justify-between gap-2 py-2"
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="text-body font-medium leading-5 text-foreground">
                {t(`cardDensity.${opt}.label`)}
              </div>
              <div className="text-caption leading-4 text-muted-foreground">
                {t(`cardDensity.${opt}.description`)}
              </div>
            </div>
            {cardDensity === opt ? (
              <HugeIcon
                icon={Tick02Icon}
                className="mt-1 size-4 shrink-0 text-brand"
                aria-hidden="true"
              />
            ) : (
              <span className="size-4 shrink-0" aria-hidden="true" />
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

export function CalendarDateActionMenu({
  trigger,
  onCreate,
  onSetMarker,
  hasMarker = false,
  selectedDayCount = 1,
  workoutOnly,
}: {
  trigger: ReactElement;
  onCreate?: (kind: CalendarCreateKind) => void;
  onSetMarker?: (type: CalendarDayMarkerType | null) => void;
  hasMarker?: boolean;
  selectedDayCount?: number;
  workoutOnly?: boolean;
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const t = useTranslations("CalendarExperience");
  const scheduleT = useTranslations("CalendarSchedule");
  const { cardDensity } = useCoachWorkspaceBridge();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={4}
        className="w-52"
        onClick={(event) => event.stopPropagation()}
      >
        {onCreate ? (
          <>
            <DropdownMenuLabel className="text-caption font-medium text-muted-foreground">
              {selectedDayCount > 1
                ? zh
                  ? `已选 ${selectedDayCount} 天`
                  : `${selectedDayCount} days selected`
                : zh
                  ? "添加到日历"
                  : "Add to calendar"}
            </DropdownMenuLabel>
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={() => onCreate("workout")}>
                <HugeIcon icon={CalendarAdd01Icon} className="size-3.5" aria-hidden="true" />
                {t("createWorkoutButton")}
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </>
        ) : null}

        {onSetMarker || (onCreate && !workoutOnly) ? (
          <>
            {onCreate ? <DropdownMenuSeparator /> : null}
            <DropdownMenuLabel className="text-caption font-medium text-muted-foreground">
              {selectedDayCount > 1 && !onCreate
                ? zh
                  ? `已选 ${selectedDayCount} 天`
                  : `${selectedDayCount} days selected`
                : zh
                  ? "日程安排"
                  : "Schedule Status"}
            </DropdownMenuLabel>
            <DropdownMenuGroup>
              {onCreate && !workoutOnly ? (
                <DropdownMenuItem onSelect={() => onCreate("competition")}>
                  <HugeIcon
                    icon={Flag01Icon}
                    className={`size-3.5 ${calendarCompetitionIconClassName}`}
                    aria-hidden="true"
                  />
                  {scheduleT("types.COMPETITION")}
                </DropdownMenuItem>
              ) : null}
              {onSetMarker
                ? MARKER_MENU_ITEMS.map((item) => (
                    <DropdownMenuItem
                      key={item.type}
                      onSelect={() => onSetMarker(item.type)}
                    >
                      <HugeIcon
                        icon={item.icon}
                        className={`size-3.5 ${item.colorClass}`}
                        aria-hidden="true"
                      />
                      <span>{zh ? item.zh : item.en}</span>
                    </DropdownMenuItem>
                  ))
                : null}
              {onSetMarker && (hasMarker || selectedDayCount > 1) ? (
                <DropdownMenuItem onSelect={() => onSetMarker(null)}>
                  <HugeIcon
                    icon={EraserIcon}
                    className="size-3.5 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span>{zh ? "清除日期标记" : "Clear day marker"}</span>
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuGroup>
          </>
        ) : null}

        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownCardDensitySubMenu zh={zh} cardDensity={cardDensity} />
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function CalendarDateContextMenu({
  trigger,
  onCreate,
  onSetMarker,
  onAskCoach,
  hasMarker = false,
  selectedDayCount = 1,
  workoutOnly,
}: {
  trigger: ReactElement;
  onCreate?: (kind: CalendarCreateKind) => void;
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
    if (!onCreate) return;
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
        {onCreate ? (
          <>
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
                <HugeIcon icon={CalendarAdd01Icon} className="size-3.5" aria-hidden="true" />
                {t("createWorkoutButton")}
              </ContextMenuItem>
            </ContextMenuGroup>
          </>
        ) : null}

        {onSetMarker || (onCreate && !workoutOnly) ? (
          <>
            {onCreate ? <ContextMenuSeparator /> : null}
            <ContextMenuLabel className="text-caption font-medium text-muted-foreground">
              {selectedDayCount > 1 && !onCreate
                ? zh
                  ? `已选 ${selectedDayCount} 天`
                  : `${selectedDayCount} days selected`
                : zh
                  ? "日程安排"
                  : "Schedule Status"}
            </ContextMenuLabel>
            <ContextMenuGroup>
              {onCreate && !workoutOnly ? <ContextMenuItem onSelect={() => create("competition")}>
                <HugeIcon icon={Flag01Icon} className={`size-3.5 ${calendarCompetitionIconClassName}`} aria-hidden="true" />
                {scheduleT("types.COMPETITION")}
              </ContextMenuItem> : null}
              {onSetMarker ? MARKER_MENU_ITEMS.map((item) => (
                <ContextMenuItem
                  key={item.type}
                  onSelect={() => onSetMarker(item.type)}
                >
                  <HugeIcon icon={item.icon} className={`size-3.5 ${item.colorClass}`} aria-hidden="true" />
                  <span>{zh ? item.zh : item.en}</span>
                </ContextMenuItem>
              )) : null}
              {onSetMarker && (hasMarker || selectedDayCount > 1) ? (
                <ContextMenuItem onSelect={() => onSetMarker(null)}>
                  <HugeIcon icon={EraserIcon} className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  <span>{zh ? "清除日期标记" : "Clear day marker"}</span>
                </ContextMenuItem>
              ) : null}
            </ContextMenuGroup>
          </>
        ) : null}

        <ContextMenuSeparator />
        <ContextMenuGroup>
          <CardDensitySubMenu zh={zh} cardDensity={cardDensity} />
        </ContextMenuGroup>
      </ContextMenuContent>
    </ContextMenu>
  );
}

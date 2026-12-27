"use client";

import * as React from "react";
import { StrengthSetTypeBadge } from "./strength-set-type-badge";
import {
  Add01Icon,
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Cancel01Icon,
  Delete02Icon,
  Loading03Icon,
  MoreHorizontalIcon,
  Unlink01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { enUS, zhCN } from "date-fns/locale";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  logStrengthActivity,
  type LogStrengthActivityResponse,
} from "@/api/activity";
import { PlanWorkoutListRow } from "@/components/plan/plan-workout-list-row";
import {
  getPlanWorkoutDisplayKind,
  getPlanWorkoutStatusLabel,
} from "@/components/plan/detail/plan-detail-utils";
import { formatWorkoutDuration } from "@/lib/workout-display-utils";
import { Skeleton } from "@/components/ui/skeleton";
import {
  MobileTopBar,
  MobileTopBarAction,
  mobileSheetCloseActionClassName,
} from "@/components/mobile-app/components/MobileTopBar";
import {
  useStrengthLogCourseAssociation,
  type PlannedStrengthLogSource,
} from "./use-strength-log-course-association";
export type { PlannedStrengthLogSource } from "./use-strength-log-course-association";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogDismissButton,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { useIsMobile, usePcViewport } from "@/hooks/use-mobile";
import { StrengthExerciseThumbnail } from "../strength-library/strength-exercise-thumbnail";
import {
  StrengthExercisePreviewDialog,
  type StrengthExercisePreviewTarget,
} from "../strength-library/strength-exercise-preview-dialog";
import { StrengthWorkoutExercisePicker } from "../strength-library/strength-workout-exercise-picker";
import { DesktopTimeSelectPopover } from "./desktop-time-select-popover";
import { useStore } from "@/lib/store";
import { clockIntlOptions } from "@/lib/time-format";
import {
  StrengthLogValueSheet,
  type StrengthLogValueDraft,
} from "./strength-log-value-sheet";
import {
  builtInStrengthExerciseCode,
  findBuiltInStrengthExercise,
} from "@shared/strength-exercise-catalog";
import {
  getStrengthExerciseKey,
  getStrengthExerciseCode,
} from "@/lib/strength-catalog";
import { cn } from "@/lib/utils";
import type {
  ActivityStrengthExerciseV1,
  ActivityStrengthSetV1,
} from "@shared/strength-activity";
import type {
  StrengthExerciseIrV1,
  StrengthLoadV1,
  StrengthSetType,
} from "@shared/strength-workout-ir";

import {
  type ExerciseLoadMode,
  type ExerciseMetricMode,
} from "@/lib/strength-exercise-presets";

type DraftSet = {
  key: string;
  plannedSetGroupId?: string;
  loadMode?: ExerciseLoadMode;
  offsetDirection?: "ADDED" | "ASSISTED";
  metricMode?: ExerciseMetricMode;
  setType: StrengthSetType;
  weight: string;
  amount: string;
  plannedWeightHint?: string;
  plannedAmountHint?: string;
};

type DraftExercise = {
  key: string;
  exerciseCode?: string;
  name: string;
  equipmentCode?: string;
  notes?: string;
  loadMode: ExerciseLoadMode;
  metricMode: ExerciseMetricMode;
  sets: DraftSet[];
};

export interface LogStrengthActivityDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plannedWorkout?: PlannedStrengthLogSource | null;
  onLogged?: (result: LogStrengthActivityResponse) => void;
  embedded?: boolean;
  onDismiss?: () => void;
}

function makeKey(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function parseYmdToLocalDate(ymd: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return undefined;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function formatLocalDateToYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function todayDateInputValue() {
  return formatLocalDateToYmd(new Date());
}

function defaultStartTimeValue() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function inferLoadModeFromIr(
  load: StrengthLoadV1,
  openLabel: string,
  defaultUnit: "KG" | "LB" = "KG",
): {
  loadMode: ExerciseLoadMode;
  weight: string;
  weightHint?: string;
  offsetDirection?: "ADDED" | "ASSISTED";
} {
  if (load.kind === "ABSOLUTE") {
    const val = String(load.value);
    return {
      loadMode: load.unit === "LB" ? "LB" : "KG",
      weight: val,
      weightHint: val,
    };
  }
  if (load.kind === "PERCENT_1RM") {
    return {
      loadMode: defaultUnit,
      weight: "",
      weightHint: `${load.value}% 1RM`,
    };
  }
  if (load.kind === "BODYWEIGHT") {
    return { loadMode: "BODYWEIGHT", weight: "" };
  }
  if (load.kind === "BODYWEIGHT_OFFSET") {
    const val = String(load.value);
    return {
      loadMode: load.unit === "LB" ? "LB" : "KG",
      weight: val,
      weightHint: load.direction === "ASSISTED" ? `-${val}` : `+${val}`,
      offsetDirection: load.direction,
    };
  }
  return { loadMode: defaultUnit, weight: "", weightHint: openLabel };
}

function draftExerciseFromIr(
  exercise: StrengthExerciseIrV1,
  openLabel: string,
  defaultUnit: "KG" | "LB" = "KG",
): DraftExercise {
  const sets: DraftSet[] = [];
  let exerciseLoadMode: ExerciseLoadMode | null = null;
  let exerciseMetricMode: ExerciseMetricMode = "REPS";

  for (const group of exercise.setGroups) {
    const { loadMode, weight, weightHint, offsetDirection } =
      inferLoadModeFromIr(group.load, openLabel, defaultUnit);
    if (!exerciseLoadMode) exerciseLoadMode = loadMode;
    if (group.prescription.kind === "TIME") {
      exerciseMetricMode = "TIME";
    }
    const amount =
      group.prescription.kind === "TIME"
        ? String(group.prescription.durationSeconds)
        : group.prescription.repsMin === group.prescription.repsMax &&
            !group.prescription.amrap
          ? String(group.prescription.repsMin)
          : "";
    const amountHint =
      group.prescription.kind === "TIME"
        ? `${group.prescription.durationSeconds}s`
        : group.prescription.repsMin === group.prescription.repsMax
          ? `${group.prescription.repsMin}${group.prescription.amrap ? "+" : ""}`
          : `${group.prescription.repsMin}-${group.prescription.repsMax}${group.prescription.amrap ? "+" : ""}`;

    for (let i = 0; i < Math.max(1, group.setCount); i += 1) {
      sets.push({
        key: makeKey("set"),
        plannedSetGroupId: group.id,
        loadMode,
        offsetDirection,
        metricMode: group.prescription.kind === "TIME" ? "TIME" : "REPS",
        setType: group.setType,
        weight,
        amount,
        plannedWeightHint: weightHint,
        plannedAmountHint: amountHint,
      });
    }
  }

  return {
    key: makeKey("ex"),
    exerciseCode: exercise.exerciseCode,
    name: exercise.name,
    equipmentCode: exercise.equipmentCode,
    notes: exercise.notes,
    loadMode:
      sets.length > 0 && sets.every((set) => set.loadMode === "BODYWEIGHT")
        ? "BODYWEIGHT"
        : (sets.find((set) => set.loadMode !== "BODYWEIGHT")?.loadMode ??
          exerciseLoadMode ??
          defaultUnit),
    metricMode: exerciseMetricMode,
    sets:
      sets.length > 0
        ? sets
        : [
            {
              key: makeKey("set"),
              setType: "WORK",
              weight: "",
              amount: "",
            },
          ],
  };
}

function buildInitialExercises(
  planned: PlannedStrengthLogSource | null | undefined,
  openLabel = "Open",
  defaultUnit: "KG" | "LB" = "KG",
): DraftExercise[] {
  return planned?.structure?.kind === "STRENGTH"
    ? planned.structure.exercises.map((exercise) =>
        draftExerciseFromIr(exercise, openLabel, defaultUnit),
      )
    : [];
}

function toStrengthLoad(
  loadMode: ExerciseLoadMode,
  weight: string,
  offsetDirection?: "ADDED" | "ASSISTED",
): StrengthLoadV1 {
  if (loadMode === "BODYWEIGHT") {
    return { kind: "BODYWEIGHT" };
  }
  const parsed = Number(weight);
  if (Number.isFinite(parsed) && parsed >= 0 && weight.trim() !== "") {
    if (offsetDirection)
      return {
        kind: "BODYWEIGHT_OFFSET",
        value: parsed,
        unit: loadMode,
        direction: offsetDirection,
      };
    return {
      kind: "ABSOLUTE",
      value: parsed,
      unit: loadMode,
    };
  }
  return { kind: "OPEN" };
}

export function LogStrengthActivityDialog({
  open,
  onOpenChange,
  plannedWorkout,
  onLogged,
  embedded = false,
  onDismiss,
}: LogStrengthActivityDialogProps) {
  const t = useTranslations("LogStrengthActivityDialog");
  const isMobile = useIsMobile();
  const desktop = usePcViewport() === true;
  const timeFormat = useStore((state) => state.timeFormat);
  const defaultWeightUnit: "KG" | "LB" =
    useStore((state) => state.systemUnit) === "imperial" ? "LB" : "KG";
  const tShared = useTranslations("SharedUI");
  const tError = useTranslations("ErrorBoundary");
  const tSports = useTranslations("SportCatalog");
  const locale = useLocale();
  const secondsUnit =
    new Intl.NumberFormat(locale, {
      style: "unit",
      unit: "second",
      unitDisplay: "narrow",
    })
      .formatToParts(1)
      .find((part) => part.type === "unit")?.value ?? t("unit.sec");
  const dateLocale = locale.startsWith("zh") ? zhCN : enUS;
  const titleId = React.useId();

  const [activityName, setActivityName] = React.useState("");
  const [dateStr, setDateStr] = React.useState(todayDateInputValue);
  const [timeStr, setTimeStr] = React.useState(defaultStartTimeValue);
  const [datePickerOpen, setDatePickerOpen] = React.useState(false);
  const [valueDraft, setValueDraft] =
    React.useState<StrengthLogValueDraft | null>(null);
  const [durationMinutes, setDurationMinutes] = React.useState("45");
  const [sessionRpe, setSessionRpe] = React.useState("");
  const [exercises, setExercises] = React.useState<DraftExercise[]>(() =>
    buildInitialExercises(plannedWorkout, t("load.open"), defaultWeightUnit),
  );
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [previewExercise, setPreviewExercise] =
    React.useState<StrengthExercisePreviewTarget | null>(null);
  const previewTriggerRef = React.useRef<HTMLButtonElement | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const valueTriggerRef = React.useRef<HTMLElement | null>(null);
  const openValuePicker = (draft: StrengthLogValueDraft) => {
    valueTriggerRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setValueDraft(draft);
  };
  const edited = React.useRef({
    name: false,
    duration: false,
    rpe: false,
    exercises: false,
  });
  const autoPickerOpened = React.useRef(false);
  const chooseCourseRef = React.useRef<HTMLButtonElement>(null);
  const courseFocus = React.useRef<"title" | "unlinked" | null>(null);
  const titleEditorRef = React.useRef<HTMLDivElement>(null);
  const pageHeadingRef = React.useRef<HTMLHeadingElement>(null);
  const courseErrorRef = React.useRef<HTMLDivElement>(null);
  const association = useStrengthLogCourseAssociation({
    open,
    date: dateStr,
    initial: plannedWorkout,
    onLinked: (source) => {
      if (!edited.current.name && !activityName.trim() && source.name?.trim())
        setActivityName(source.name.trim());
      const duration = source.structure?.durationSeconds;
      if (!edited.current.duration && duration && duration > 0)
        setDurationMinutes(String(Math.max(1, Math.round(duration / 60))));
      const rpe = source.structure?.plannedSessionRpe;
      if (!edited.current.rpe && rpe != null && !sessionRpe.trim())
        setSessionRpe(String(rpe));
      if (!edited.current.exercises) {
        setExercises(
          buildInitialExercises(
            { ...source },
            t("load.open"),
            defaultWeightUnit,
          ),
        );
        setPickerOpen(false);
      }
    },
    onUnlinked: () => {
      edited.current = {
        name: true,
        duration: true,
        rpe: true,
        exercises: true,
      };
      setExercises((previous) =>
        previous.map((exercise) => ({
          ...exercise,
          sets: exercise.sets.map(({ plannedSetGroupId: _id, ...set }) => set),
        })),
      );
      if (exercises.length === 0) {
        autoPickerOpened.current = true;
        setPickerOpen(true);
      }
    },
  });
  const activePlanned = association.course;
  const initializedForm = React.useRef<string | null>(null);
  const addExerciseRef = React.useRef<HTMLButtonElement | null>(null);
  const logScrollRef = React.useRef<HTMLDivElement | null>(null);
  const addedExerciseRef = React.useRef<HTMLDivElement | null>(null);
  const pendingAddedKey = React.useRef<string | null>(null);
  const savedScrollTop = React.useRef(0);
  const openExercisePicker = () => {
    savedScrollTop.current = logScrollRef.current?.scrollTop ?? 0;
    setPickerOpen(true);
  };
  const closeExercisePicker = () => {
    setPickerOpen(false);
  };

  React.useEffect(() => {
    if (!open) {
      initializedForm.current = null;
      return;
    }
    const formKey = plannedWorkout?.workoutId ?? "free";
    if (initializedForm.current === formKey) return;
    initializedForm.current = formKey;
    edited.current = {
      name: false,
      duration: false,
      rpe: false,
      exercises: false,
    };
    autoPickerOpened.current = false;
    courseFocus.current = null;
    setActivityName(plannedWorkout?.name?.trim() || "");
    const plannedDay = plannedWorkout?.scheduledDate?.slice(0, 10);
    setDateStr(
      plannedDay && /^\d{4}-\d{2}-\d{2}$/.test(plannedDay)
        ? plannedDay
        : todayDateInputValue(),
    );
    setTimeStr(defaultStartTimeValue());
    const plannedDurSec = plannedWorkout?.structure?.durationSeconds;
    setDurationMinutes(
      plannedDurSec && plannedDurSec > 0
        ? String(Math.max(1, Math.round(plannedDurSec / 60)))
        : "45",
    );
    const plannedRpe = plannedWorkout?.structure?.plannedSessionRpe;
    setSessionRpe(plannedRpe != null ? String(plannedRpe) : "");
    const initial = buildInitialExercises(
      plannedWorkout,
      t("load.open"),
      defaultWeightUnit,
    );
    setExercises(initial);
    // Resolve the course before opening a free-form exercise chooser.
    setPickerOpen(false);
    setPreviewExercise(null);
    setErrorMessage(null);
  }, [open, plannedWorkout, t, defaultWeightUnit]);

  React.useEffect(() => {
    if (open && embedded)
      pageHeadingRef.current?.focus({ preventScroll: true });
  }, [open, embedded, isMobile]);

  React.useEffect(() => {
    if (
      open &&
      association.ready &&
      !activePlanned &&
      !association.choosing &&
      association.candidates.length === 0 &&
      !edited.current.exercises &&
      !autoPickerOpened.current &&
      exercises.length === 0
    ) {
      autoPickerOpened.current = true;
      setPickerOpen(true);
    }
  }, [
    open,
    association.ready,
    activePlanned,
    association.choosing,
    association.candidates.length,
    exercises.length,
  ]);

  React.useEffect(() => {
    if (!courseFocus.current || association.busy || association.choosing)
      return;
    let target: HTMLElement | null = null;
    if (
      courseFocus.current === "unlinked" &&
      !activePlanned &&
      !association.choosing
    )
      target = chooseCourseRef.current ?? addExerciseRef.current;
    else if (courseFocus.current === "title")
      target =
        association.phase === "error"
          ? (courseErrorRef.current?.querySelector<HTMLButtonElement>(
              "button:not([disabled])",
            ) ?? null)
          : (titleEditorRef.current?.querySelector<
              HTMLInputElement | HTMLTextAreaElement
            >("input, textarea") ?? pageHeadingRef.current);
    if (target) {
      courseFocus.current = null;
      target.focus({ preventScroll: true });
    }
  }, [
    activePlanned,
    association.busy,
    association.choosing,
    association.phase,
    association.declined,
    association.candidates.length,
  ]);
  const retryCourse = () => {
    courseFocus.current = "title";
    association.retry();
  };

  const unlinkCourse = () => {
    courseFocus.current = "unlinked";
    association.skip();
  };

  const restoreExercisePickerFocus = () => {
    if (pendingAddedKey.current && addedExerciseRef.current) {
      addedExerciseRef.current.scrollIntoView?.({ block: "nearest" });
      addedExerciseRef.current.focus({ preventScroll: true });
      pendingAddedKey.current = null;
    } else {
      if (logScrollRef.current)
        logScrollRef.current.scrollTop = savedScrollTop.current;
      addExerciseRef.current?.focus({ preventScroll: true });
    }
  };

  const totalSets = exercises.reduce((sum, ex) => sum + ex.sets.length, 0);

  const updateExercise = (
    exKey: string,
    updater: (ex: DraftExercise) => DraftExercise,
  ) => {
    edited.current.exercises = true;
    setExercises((prev) =>
      prev.map((ex) => (ex.key === exKey ? updater(ex) : ex)),
    );
  };

  const handleSelectExercise = (preset: StrengthExerciseIrV1) => {
    edited.current.exercises = true;
    const exercise = draftExerciseFromIr(
      preset,
      t("load.open"),
      defaultWeightUnit,
    );
    pendingAddedKey.current = exercise.key;
    setExercises((prev) => [...prev, exercise]);
    setPickerOpen(false);
    setErrorMessage(null);
  };

  const removeExercise = (exKey: string) => {
    edited.current.exercises = true;
    setExercises((prev) => prev.filter((ex) => ex.key !== exKey));
  };

  const addSet = (exKey: string) => {
    updateExercise(exKey, (ex) => {
      const last = ex.sets[ex.sets.length - 1];
      const nextSet: DraftSet = last
        ? {
            ...last,
            key: makeKey("set"),
            setType: last.setType === "WARMUP" ? "WORK" : last.setType,
            weight: last.weight,
            amount: last.amount,
            plannedWeightHint: last.plannedWeightHint,
            plannedAmountHint: last.plannedAmountHint,
          }
        : {
            key: makeKey("set"),
            setType: "WORK",
            weight: "",
            amount: ex.metricMode === "TIME" ? "60" : "8",
          };
      return { ...ex, sets: [...ex.sets, nextSet] };
    });
  };

  const removeSet = (exKey: string, setKey: string) => {
    updateExercise(exKey, (ex) => {
      const remaining = ex.sets.filter((s) => s.key !== setKey);
      return { ...ex, sets: remaining };
    });
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    if (association.blocked) return;

    const parsedMinutes = Number(durationMinutes);
    if (
      !Number.isFinite(parsedMinutes) ||
      parsedMinutes <= 0 ||
      parsedMinutes > 1440
    ) {
      setErrorMessage(t("errors.invalidDuration"));
      return;
    }

    const validExercises = exercises.filter(
      (ex) => ex.name.trim().length > 0 && ex.sets.length > 0,
    );
    if (validExercises.length === 0) {
      setErrorMessage(t("errors.exerciseRequired"));
      return;
    }

    const startDate = new Date(`${dateStr}T${timeStr || "18:00"}:00`);
    if (Number.isNaN(startDate.getTime())) {
      setErrorMessage(t("errors.invalidDate"));
      return;
    }

    const durationSeconds = Math.round(parsedMinutes * 60);
    const finishedAtIso = new Date(
      startDate.getTime() + durationSeconds * 1000,
    ).toISOString();

    const parsedRpe = sessionRpe.trim() ? Number(sessionRpe) : undefined;
    if (
      parsedRpe !== undefined &&
      (!Number.isFinite(parsedRpe) || parsedRpe < 1 || parsedRpe > 10)
    ) {
      setErrorMessage(t("errors.invalidRpe"));
      return;
    }

    const payloadExercises: ActivityStrengthExerciseV1[] = validExercises.map(
      (ex) => {
        const matchedBuiltin = findBuiltInStrengthExercise({
          name: ex.name.trim(),
        });
        const matchedKey = matchedBuiltin
          ? null
          : getStrengthExerciseKey({ name: ex.name.trim() });
        const exerciseCode =
          ex.exerciseCode ||
          (matchedBuiltin
            ? builtInStrengthExerciseCode(matchedBuiltin)
            : matchedKey
              ? getStrengthExerciseCode(matchedKey)
              : undefined);
        const mappedSets: ActivityStrengthSetV1[] = ex.sets.map((set, idx) => {
          const parsedAmount = set.amount.trim()
            ? Math.max(0, Math.round(Number(set.amount)))
            : undefined;
          return {
            plannedSetGroupId: set.plannedSetGroupId,
            setIndex: idx,
            setType: set.setType,
            completedReps:
              (set.metricMode ?? ex.metricMode) === "REPS" &&
              parsedAmount != null &&
              Number.isFinite(parsedAmount)
                ? parsedAmount
                : undefined,
            completedDurationSeconds:
              (set.metricMode ?? ex.metricMode) === "TIME" &&
              parsedAmount != null &&
              Number.isFinite(parsedAmount)
                ? parsedAmount
                : undefined,
            load: toStrengthLoad(
              set.loadMode ?? ex.loadMode,
              set.weight,
              set.offsetDirection,
            ),
            completedAt: finishedAtIso,
            source: "MANUAL",
          };
        });

        return {
          exerciseCode,
          name: ex.name.trim(),
          equipmentCode: ex.equipmentCode,
          notes: ex.notes,
          sets: mappedSets,
        };
      },
    );

    const timezone =
      typeof Intl !== "undefined"
        ? Intl.DateTimeFormat().resolvedOptions().timeZone
        : undefined;

    setSubmitting(true);
    try {
      const result = await logStrengthActivity({
        activityName: activityName.trim() || undefined,
        startedAt: startDate.toISOString(),
        timezone,
        durationSeconds,
        sessionRpe: parsedRpe,
        planId: activePlanned?.planId ?? undefined,
        workoutId: activePlanned?.workoutId ?? undefined,
        exercises: payloadExercises,
      });
      if (!result) {
        setErrorMessage(t("errors.submitFailed"));
        return;
      }
      toast.success(t("toast.saved"));
      onOpenChange(false);
      onLogged?.(result);
    } catch {
      setErrorMessage(t("errors.submitFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  const openSetValue = (
    exercise: DraftExercise,
    set: DraftSet,
    kind: "weight" | "reps" | "seconds",
  ) => {
    openValuePicker({
      kind,
      exerciseKey: exercise.key,
      setKey: set.key,
      unit: set.loadMode ?? exercise.loadMode,
      value: Math.max(
        0,
        Number(
          kind === "weight"
            ? set.weight
            : set.amount || set.plannedAmountHint?.match(/^\d+/)?.[0],
        ) || 0,
      ),
    });
  };
  const commitValue = (clear?: boolean) => {
    if (!valueDraft) return;
    const value = clear ? "" : String(valueDraft.value);
    if (valueDraft.kind === "time")
      setTimeStr(
        `${String(Math.floor(valueDraft.value / 60)).padStart(2, "0")}:${String(valueDraft.value % 60).padStart(2, "0")}`,
      );
    else if (valueDraft.kind === "duration") {
      edited.current.duration = true;
      setDurationMinutes(String(Math.max(1, Math.min(1440, valueDraft.value))));
    } else if (valueDraft.kind === "rpe") {
      edited.current.rpe = true;
      setSessionRpe(clear || valueDraft.value === 0 ? "" : value);
    } else
      updateExercise(valueDraft.exerciseKey!, (ex) => ({
        ...ex,
        sets: ex.sets.map((set) =>
          set.key === valueDraft.setKey
            ? {
                ...set,
                [valueDraft.kind === "weight" ? "weight" : "amount"]: value,
              }
            : set,
        ),
      }));
    setValueDraft(null);
  };
  const selectedDate = parseYmdToLocalDate(dateStr);
  const dateLabel = selectedDate
    ? new Intl.DateTimeFormat(locale, {
        year: "numeric",
        month: "long",
        day: "numeric",
      }).format(selectedDate)
    : dateStr;
  const [clockHour, clockMinute] = timeStr.split(":").map(Number);
  const timeLabel = new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    ...clockIntlOptions(timeFormat),
  }).format(new Date(2026, 0, 1, clockHour || 0, clockMinute || 0));
  const Title = isMobile ? DrawerTitle : DialogTitle;
  const titleField = (
    <div ref={titleEditorRef} className="space-y-2">
      <label
        htmlFor={`${titleId}-name`}
        className="hidden text-xs text-muted-foreground pc:block"
      >
        {t("fields.name")}
      </label>
      {isMobile ? (
        <input
          id={`${titleId}-name`}
          name="strengthActivityTitle"
          type="text"
          value={activityName}
          onChange={(e) => {
            edited.current.name = true;
            setActivityName(e.target.value);
          }}
          placeholder={
            activePlanned ? t("titlePlanned") : t("fields.namePlaceholder")
          }
          aria-label={t("fields.name")}
          className="min-h-9 min-w-0 w-full bg-transparent text-base font-semibold text-foreground placeholder:text-muted-foreground focus:outline-none"
        />
      ) : (
        <Input
          id={`${titleId}-name`}
          name="strengthActivityTitle"
          type="text"
          className="pc:h-9! pc:bg-card! pc:hover:bg-card! pc:text-sm!"
          value={activityName}
          onChange={(e) => {
            edited.current.name = true;
            setActivityName(e.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing)
              event.preventDefault();
          }}
          placeholder={
            activePlanned ? t("titlePlanned") : t("fields.namePlaceholder")
          }
        />
      )}
    </div>
  );
  const pageTitle = (
    <Title
      ref={pageHeadingRef}
      {...(isMobile || embedded ? { id: titleId } : {})}
      tabIndex={-1}
      className={cn(
        "focus:outline-none",
        desktop
          ? "w-full min-w-0 text-center text-base font-semibold"
          : "truncate",
      )}
    >
      {t("titleFree")}
    </Title>
  );
  const content = (
    <form
      onSubmit={(event) => {
        if (pickerOpen || association.choosing) {
          event.preventDefault();
          return;
        }
        void handleSubmit(event);
      }}
      className="flex min-h-0 flex-1 flex-col overflow-clip"
    >
      {!desktop ? (
        <MobileTopBar
          placement="sheet"
          titleAs="div"
          className="tablet:block"
          title={pageTitle}
          leading={
            embedded ? (
              <MobileTopBarAction
                data-vaul-no-drag
                aria-label={t("back")}
                disabled={submitting}
                onClick={() => onOpenChange(false)}
              >
                <HugeIcon icon={ArrowLeft01Icon} aria-hidden="true" />
              </MobileTopBarAction>
            ) : undefined
          }
          trailing={
            <MobileTopBarAction
              data-vaul-no-drag
              onPointerDown={(event) => event.stopPropagation()}
              onPointerUp={(event) => event.stopPropagation()}
              aria-label={tShared("close")}
              disabled={submitting}
              onClick={onDismiss ?? (() => onOpenChange(false))}
              className={mobileSheetCloseActionClassName}
            >
              <HugeIcon icon={Cancel01Icon} aria-hidden="true" />
            </MobileTopBarAction>
          }
        />
      ) : (
        <DialogHeader className="relative flex min-h-14 shrink-0 items-center justify-center px-14 pc:items-start pc:justify-start">
          {embedded ? (
            <button
              type="button"
              aria-label={t("back")}
              onClick={() => onOpenChange(false)}
              className="absolute left-2 top-1 grid size-11 place-items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            >
              <HugeIcon icon={ArrowLeft01Icon} className="size-5" />
            </button>
          ) : null}
          {pageTitle}
          <DialogDismissButton
            aria-label={t("cancel")}
            disabled={submitting}
            onClick={onDismiss ?? (() => onOpenChange(false))}
            className="right-2 top-1"
          />
        </DialogHeader>
      )}
      <>
        <div
          key="log-form"
          ref={desktop ? undefined : logScrollRef}
          className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 pc:grid pc:grid-cols-[17rem_minmax(0,1fr)] pc:grid-rows-[minmax(0,1fr)] pc:space-y-0 pc:overflow-hidden pc:p-0"
        >
          <div
            data-slot="strength-log-sidebar"
            className="space-y-3 pb-4 pc:flex pc:min-h-0 pc:flex-col pc:overflow-y-auto pc:overscroll-contain pc:bg-surface pc:p-4"
          >
            {desktop || !activePlanned ? titleField : null}
            <div
              data-slot="strength-log-course-section"
              className="space-y-2"
            >
              {desktop ||
              activePlanned ||
              association.phase === "error" ||
              association.candidates.length > 0 ||
              association.choosing ? (
                <span className="block text-xs text-muted-foreground">
                  {t("linkedCourse")}
                </span>
              ) : null}
              {activePlanned ? (
                <>
                  <div
                    className="space-y-1 rounded-control bg-card px-3 py-2"
                    aria-label={t("linkedCourse")}
                    role="group"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                        {activePlanned.name?.trim() ||
                          t("fields.namePlaceholder")}
                      </h3>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={unlinkCourse}
                        className="inline-flex shrink-0 items-center gap-1 rounded-control px-1 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      >
                        <HugeIcon
                          icon={Unlink01Icon}
                          aria-hidden="true"
                          className="size-3"
                        />
                        {t("unlinkPlanned")}
                      </button>
                    </div>
                    {(() => {
                      const courseDuration = formatWorkoutDuration(
                        activePlanned.structure?.durationSeconds ??
                          activePlanned.durationSeconds ??
                          undefined,
                      );
                      const courseMeta = [
                        tSports("sports.STRENGTH_TRAINING"),
                        courseDuration === "--" ? null : courseDuration,
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      return (
                        <p className="truncate text-caption text-muted-foreground">
                          {courseMeta}
                        </p>
                      );
                    })()}
                  </div>
                  {association.phase === "error" ? (
                    <div
                      ref={courseErrorRef}
                      className="flex items-center justify-between gap-2 rounded-control bg-destructive-soft px-3 py-2 text-xs"
                    >
                      <span
                        role="alert"
                        className="min-w-0 truncate text-destructive"
                      >
                        {tError("loadFailed")}
                      </span>
                      <button
                        type="button"
                        onClick={retryCourse}
                        className="shrink-0 rounded-control px-1 font-medium text-destructive underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {tError("retry")}
                      </button>
                    </div>
                  ) : association.busy ? (
                    <p
                      role="status"
                      className="flex items-center gap-2 text-xs text-muted-foreground"
                    >
                      <HugeIcon
                        icon={Loading03Icon}
                        aria-hidden="true"
                        className="size-3 animate-spin"
                      />
                      {tShared("loadingEllipsis")}
                    </p>
                  ) : null}
                </>
              ) : association.phase === "loading" && !association.declined ? (
                <div
                  role="status"
                  className="flex h-9 items-center gap-2 rounded-control bg-card px-3 text-xs text-muted-foreground"
                >
                  <HugeIcon
                    icon={Loading03Icon}
                    aria-hidden="true"
                    className="size-3 shrink-0 animate-spin"
                  />
                  <span className="truncate">{tShared("loadingEllipsis")}</span>
                </div>
              ) : association.phase === "error" && !association.declined ? (
                <div
                  ref={courseErrorRef}
                  className="space-y-1 rounded-control bg-card px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      role="alert"
                      className="min-w-0 truncate text-xs text-destructive"
                    >
                      {tError("loadFailed")}
                    </span>
                    <button
                      type="button"
                      onClick={retryCourse}
                      className="shrink-0 rounded-control px-1 text-xs font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {tError("retry")}
                    </button>
                  </div>
                  <div className="flex items-center">
                    <button
                      type="button"
                      onClick={unlinkCourse}
                      className="rounded-control text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {t("skipCourse")}
                    </button>
                  </div>
                </div>
              ) : association.candidates.length ||
                association.choosing ||
                association.phase === "error" ? (
                <button
                  ref={chooseCourseRef}
                  type="button"
                  onClick={() => {
                    autoPickerOpened.current = true;
                    association.showChoices();
                  }}
                  className="flex h-9 w-full items-center justify-between gap-2 rounded-control bg-card px-3 text-sm text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="truncate">{t("chooseCourse")}</span>
                  <HugeIcon
                    icon={ArrowRight01Icon}
                    className="size-3 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                </button>
              ) : desktop ? (
                <div className="flex h-9 items-center rounded-control bg-card/60 px-3 text-xs text-muted-foreground">
                  <span className="truncate">{t("noCourses")}</span>
                </div>
              ) : null}
            </div>

            <div className="space-y-1 pc:space-y-3">
              {activePlanned ? (
                desktop ? (
                  <div className="space-y-2">
                    <span className="block text-xs text-muted-foreground">
                      {t("fields.date")}
                    </span>
                    <div className="flex h-9 w-full items-center justify-between gap-2 rounded-control bg-card px-3 text-sm tabular-nums text-muted-foreground">
                      <span className="truncate">{dateLabel}</span>
                    </div>
                  </div>
                ) : (
                  <LogMetadataRow label={t("fields.date")} value={dateLabel} />
                )
              ) : (
                <div className={desktop ? "space-y-2" : undefined}>
                  {desktop ? (
                    <span className="block text-xs text-muted-foreground">
                      {t("fields.date")}
                    </span>
                  ) : null}
                  <Popover
                    modal
                    open={datePickerOpen}
                    onOpenChange={setDatePickerOpen}
                  >
                    <PopoverTrigger asChild>
                      {desktop ? (
                        <button
                          type="button"
                          aria-label={t("fields.date")}
                          className="flex h-9 w-full items-center justify-between gap-2 rounded-control bg-card px-3 text-sm text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <span className="truncate tabular-nums">
                            {dateLabel}
                          </span>
                          <HugeIcon
                            icon={ArrowDown01Icon}
                            className="size-3 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          />
                        </button>
                      ) : (
                        <button
                          type="button"
                          aria-label={t("fields.date")}
                          className="flex min-h-9 w-full items-center justify-between gap-3 text-sm"
                        >
                          <span className="text-muted-foreground">
                            {t("fields.date")}
                          </span>
                          <span className="ms-auto">{dateLabel}</span>
                          <HugeIcon
                            icon={ArrowRight01Icon}
                            className="size-3 text-muted-foreground"
                            aria-hidden="true"
                          />
                        </button>
                      )}
                    </PopoverTrigger>
                    <PopoverContent
                      align="start"
                      className="w-auto p-0"
                      onEscapeKeyDown={(event) => event.stopPropagation()}
                    >
                      <Calendar
                        mode="single"
                        locale={dateLocale}
                        className="w-[300px]"
                        selected={selectedDate}
                        defaultMonth={selectedDate}
                        onSelect={(date) => {
                          if (date) {
                            setDateStr(formatLocalDateToYmd(date));
                            setDatePickerOpen(false);
                          }
                        }}
                      />
                    </PopoverContent>
                  </Popover>
                </div>
              )}
              {!isMobile ? (
                desktop ? (
                  <div className="space-y-2">
                    <span className="block text-xs text-muted-foreground">
                      {t("fields.startTime")}
                    </span>
                    <DesktopTimeSelectPopover
                      hour={clockHour || 0}
                      minute={clockMinute || 0}
                      timeFormat={timeFormat}
                      locale={locale}
                      label={t("fields.startTime")}
                      displayValue={timeLabel}
                      onChange={setTimeStr}
                    />
                  </div>
                ) : (
                  <DesktopTimeSelectPopover
                    hour={clockHour || 0}
                    minute={clockMinute || 0}
                    timeFormat={timeFormat}
                    locale={locale}
                    label={t("fields.startTime")}
                    displayValue={timeLabel}
                    compactRow
                    onChange={setTimeStr}
                  />
                )
              ) : (
                <LogMetadataRow
                  label={t("fields.startTime")}
                  value={timeLabel}
                  onClick={() =>
                    openValuePicker({
                      kind: "time",
                      value: (clockHour || 0) * 60 + (clockMinute || 0),
                    })
                  }
                />
              )}
              <div className="pc:grid pc:grid-cols-2 pc:items-stretch pc:gap-3">
                {isMobile ? (
                  <LogMetadataRow
                    label={t("fields.durationMinutes")}
                    value={`${durationMinutes} ${t("unit.min")}`}
                    onClick={() =>
                      openValuePicker({
                        kind: "duration",
                        value: Number(durationMinutes) || 1,
                      })
                    }
                  />
                ) : (
                  <div className="flex min-h-11 min-w-0 items-center justify-between gap-3 text-sm pc:min-h-0 pc:flex-col pc:items-stretch pc:gap-2">
                    <label
                      htmlFor={`${titleId}-duration`}
                      className="text-muted-foreground pc:text-xs"
                    >
                      {t("fields.durationMinutes")}
                    </label>
                    <div className="w-32 shrink-0 pc:w-full">
                      <LogNumberInput
                        id={`${titleId}-duration`}
                        name="durationMinutes"
                        type="number"
                        min={1}
                        max={1440}
                        required
                        align="left"
                        value={durationMinutes}
                        onChange={(e) => {
                          edited.current.duration = true;
                          setDurationMinutes(e.target.value);
                        }}
                        suffix={t("unit.min")}
                      />
                    </div>
                  </div>
                )}
                {isMobile ? (
                  <LogMetadataRow
                    label={t("fields.sessionRpe")}
                    value={sessionRpe || "—"}
                    onClick={() =>
                      openValuePicker({
                        kind: "rpe",
                        value: Number(sessionRpe) || 0,
                      })
                    }
                  />
                ) : (
                  <div className="flex min-h-11 min-w-0 items-center justify-between gap-3 text-sm pc:min-h-0 pc:flex-col pc:items-stretch pc:gap-2">
                    <label
                      htmlFor={`${titleId}-rpe`}
                      className="text-muted-foreground pc:text-xs"
                    >
                      {t("fields.sessionRpeShort")}
                    </label>
                    <div className="w-32 shrink-0 pc:w-full">
                      <LogNumberInput
                        id={`${titleId}-rpe`}
                        name="sessionRpe"
                        type="number"
                        min={1}
                        max={10}
                        step="0.5"
                        align="left"
                        aria-label={t("fields.sessionRpe")}
                        value={sessionRpe}
                        placeholder="—"
                        onChange={(e) => {
                          edited.current.rpe = true;
                          setSessionRpe(e.target.value);
                        }}
                        suffix="/ 10"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
          <div
            data-slot="strength-log-main"
            ref={desktop ? logScrollRef : undefined}
            className="space-y-4 pc:min-h-0 pc:overflow-y-auto pc:overscroll-contain pc:bg-popover pc:p-5"
          >
            {exercises.map((exercise) => {
              const showWeight = exercise.loadMode !== "BODYWEIGHT";
              const mixedModes =
                new Set(
                  exercise.sets.map(
                    (set) => set.metricMode ?? exercise.metricMode,
                  ),
                ).size > 1;
              const units = [
                ...new Set(
                  exercise.sets
                    .filter(
                      (set) =>
                        (set.loadMode ?? exercise.loadMode) !== "BODYWEIGHT",
                    )
                    .map((set) =>
                      (set.loadMode ?? exercise.loadMode).toLowerCase(),
                    ),
                ),
              ].join("/");
              let workSetCounter = 0;

              return (
                <div
                  key={exercise.key}
                  role="group"
                  aria-label={exercise.name}
                  tabIndex={-1}
                  ref={
                    pendingAddedKey.current === exercise.key
                      ? addedExerciseRef
                      : undefined
                  }
                  className="flex flex-col gap-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring/50"
                >
                  {/* Exercise header */}
                  <div className="flex items-center justify-between gap-2 px-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <button
                        type="button"
                        data-slot="strength-log-exercise-preview-trigger"
                        onClick={(event) => {
                          previewTriggerRef.current = event.currentTarget;
                          setPreviewExercise({
                            exerciseCode: exercise.exerciseCode,
                            name: exercise.name,
                            equipmentCode: exercise.equipmentCode,
                          });
                        }}
                        className="group/preview flex min-w-0 cursor-pointer items-center gap-3 rounded-control text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <StrengthExerciseThumbnail
                          exercise={exercise}
                          className="size-9"
                        />
                        <span className="truncate text-sm font-semibold text-foreground underline-offset-2 group-hover/preview:underline">
                          {exercise.name}
                        </span>
                      </button>
                      {exercise.loadMode === "BODYWEIGHT" ? (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {t("load.bodyweight")}
                        </span>
                      ) : null}
                    </div>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-9 w-9 shrink-0 text-muted-foreground pc:size-8"
                          aria-label={t("exerciseOptions")}
                        >
                          <HugeIcon icon={MoreHorizontalIcon} className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuLabel className="text-caption font-medium text-muted-foreground">
                          {t("menu.loadUnit")}
                        </DropdownMenuLabel>
                        <DropdownMenuRadioGroup
                          value={exercise.loadMode}
                          onValueChange={(value) =>
                            updateExercise(exercise.key, (ex) => ({
                              ...ex,
                              loadMode: value as ExerciseLoadMode,
                              sets: ex.sets.map((set) => ({
                                ...set,
                                loadMode: value as ExerciseLoadMode,
                                offsetDirection: undefined,
                              })),
                            }))
                          }
                        >
                          <DropdownMenuRadioItem value="KG">
                            kg
                          </DropdownMenuRadioItem>
                          <DropdownMenuRadioItem value="LB">
                            lb
                          </DropdownMenuRadioItem>
                          <DropdownMenuRadioItem value="BODYWEIGHT">
                            {t("load.bodyweight")}
                          </DropdownMenuRadioItem>
                        </DropdownMenuRadioGroup>

                        <DropdownMenuSeparator />

                        <DropdownMenuLabel className="text-caption font-medium text-muted-foreground">
                          {t("menu.metricMode")}
                        </DropdownMenuLabel>
                        <DropdownMenuRadioGroup
                          value={exercise.metricMode}
                          onValueChange={(value) =>
                            updateExercise(exercise.key, (ex) => ({
                              ...ex,
                              metricMode: value as ExerciseMetricMode,
                              sets: ex.sets.map((set) => ({
                                ...set,
                                metricMode: value as ExerciseMetricMode,
                              })),
                            }))
                          }
                        >
                          <DropdownMenuRadioItem value="REPS">
                            {t("unit.reps")}
                          </DropdownMenuRadioItem>
                          <DropdownMenuRadioItem value="TIME">
                            {t("unit.sec")}
                          </DropdownMenuRadioItem>
                        </DropdownMenuRadioGroup>

                        <DropdownMenuSeparator />

                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onSelect={() => removeExercise(exercise.key)}
                        >
                          <HugeIcon icon={Delete02Icon} className="mr-2 h-3.5 w-3.5" />
                          {t("removeExercise")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  {/* Minimalist 2-3 column Strong-style set table */}
                  <div className="rounded-surface bg-surface p-3 pc:rounded-card pc:p-4">
                    <table
                      className={cn(
                        "w-full table-fixed border-collapse text-xs pc:max-w-full",
                        showWeight ? "pc:w-[22rem]" : "pc:w-[14rem]",
                      )}
                    >
                      <thead>
                        <tr className="text-caption font-medium text-muted-foreground">
                          <th className="w-14 py-1 pe-2 text-center font-medium">
                            {t("table.set")}
                          </th>
                          {showWeight ? (
                            <th className="py-1 pr-2 text-center font-medium">
                              {t("table.weightWithUnit", {
                                unit: units,
                              })}
                            </th>
                          ) : null}
                          <th className="py-1 pr-2 text-center font-medium">
                            {mixedModes
                              ? `${t("table.reps")} / ${t("table.seconds")}`
                              : exercise.metricMode === "TIME"
                                ? t("table.seconds")
                                : t("table.reps")}
                          </th>
                          <th className="w-7 py-1" />
                        </tr>
                      </thead>
                      <tbody>
                        {exercise.sets.map((set, setIdx) => {
                          if (set.setType === "WORK") workSetCounter += 1;
                          const currentWorkIndex = workSetCounter;
                          const setMode = set.metricMode ?? exercise.metricMode;
                          const isLastRow = setIdx === exercise.sets.length - 1;

                          return (
                            <tr key={set.key} className="group">
                              <td className="py-1 pr-2">
                                <StrengthSetTypeBadge
                                  size="default"
                                  setType={set.setType}
                                  workIndex={currentWorkIndex}
                                  labels={{
                                    chooseType: t("setType.chooseType"),
                                    work: t("setType.work"),
                                    warmup: t("setType.warmup"),
                                    warmupShort: t("setType.warmupShort"),
                                    failure: t("setType.failure"),
                                    failureShort: t("setType.failureShort"),
                                    drop: t("setType.drop"),
                                    dropShort: t("setType.dropShort"),
                                  }}
                                  onChange={(nextType) =>
                                    updateExercise(exercise.key, (ex) => ({
                                      ...ex,
                                      sets: ex.sets.map((s) =>
                                        s.key === set.key
                                          ? { ...s, setType: nextType }
                                          : s,
                                      ),
                                    }))
                                  }
                                />
                              </td>

                              {showWeight ? (
                                <td className="py-1 pr-2">
                                  {set.loadMode === "BODYWEIGHT" ? (
                                    <span className="flex min-h-11 items-center justify-center text-xs text-muted-foreground pc:min-h-8">
                                      {t("load.bodyweight")}
                                    </span>
                                  ) : isMobile ? (
                                    <button
                                      type="button"
                                      aria-label={t("table.weight")}
                                      onClick={() =>
                                        openSetValue(exercise, set, "weight")
                                      }
                                      className={`flex min-h-11 w-full items-center justify-center rounded-control text-sm font-medium tabular-nums ${set.weight ? "text-foreground" : "text-muted-foreground"}`}
                                    >
                                      <span className="flex min-h-9 w-full items-center justify-center rounded-control bg-card px-2">
                                        {set.weight ||
                                          set.plannedWeightHint ||
                                          t("load.open")}
                                        {units.includes("/") && set.weight ? (
                                          <span className="ms-1 text-caption text-muted-foreground">
                                            {(
                                              set.loadMode ?? exercise.loadMode
                                            ).toLowerCase()}
                                          </span>
                                        ) : null}
                                      </span>
                                    </button>
                                  ) : (
                                    <LogNumberInput
                                      type="number"
                                      inputMode="decimal"
                                      min={0}
                                      step="0.5"
                                      value={set.weight}
                                      placeholder={
                                        set.plannedWeightHint ?? t("load.open")
                                      }
                                      aria-label={t("table.weight")}
                                      onChange={(e) =>
                                        updateExercise(exercise.key, (ex) => ({
                                          ...ex,
                                          sets: ex.sets.map((s) =>
                                            s.key === set.key
                                              ? {
                                                  ...s,
                                                  weight: e.target.value,
                                                }
                                              : s,
                                          ),
                                        }))
                                      }
                                      suffix={
                                        units.includes("/")
                                          ? (
                                              set.loadMode ?? exercise.loadMode
                                            ).toLowerCase()
                                          : undefined
                                      }
                                    />
                                  )}
                                </td>
                              ) : null}

                              <td className="py-1 pr-2">
                                {isMobile ? (
                                  <button
                                    type="button"
                                    aria-label={
                                      setMode === "TIME"
                                        ? t("table.seconds")
                                        : t("table.reps")
                                    }
                                    onClick={() =>
                                      openSetValue(
                                        exercise,
                                        set,
                                        setMode === "TIME" ? "seconds" : "reps",
                                      )
                                    }
                                    className={`flex min-h-11 w-full items-center justify-center rounded-control text-sm font-medium tabular-nums ${set.amount ? "text-foreground" : "text-muted-foreground"}`}
                                  >
                                    <span className="flex min-h-9 w-full items-center justify-center rounded-control bg-card px-2">
                                      {set.amount ||
                                        set.plannedAmountHint ||
                                        "0"}
                                      {mixedModes ? (
                                        <span className="ms-1 text-caption text-muted-foreground">
                                          {setMode === "TIME"
                                            ? secondsUnit
                                            : t("unit.reps")}
                                        </span>
                                      ) : null}
                                    </span>
                                  </button>
                                ) : (
                                  <LogNumberInput
                                    type="number"
                                    inputMode="numeric"
                                    min={0}
                                    value={set.amount}
                                    placeholder={set.plannedAmountHint ?? "8"}
                                    aria-label={
                                      setMode === "TIME"
                                        ? t("table.seconds")
                                        : t("table.reps")
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter" && isLastRow) {
                                        e.preventDefault();
                                        addSet(exercise.key);
                                      }
                                    }}
                                    onChange={(e) =>
                                      updateExercise(exercise.key, (ex) => ({
                                        ...ex,
                                        sets: ex.sets.map((s) =>
                                          s.key === set.key
                                            ? { ...s, amount: e.target.value }
                                            : s,
                                        ),
                                      }))
                                    }
                                    suffix={
                                      mixedModes
                                        ? setMode === "TIME"
                                          ? secondsUnit
                                          : t("unit.reps")
                                        : undefined
                                    }
                                  />
                                )}
                              </td>

                              <td className="py-1 text-right">
                                <button
                                  type="button"
                                  aria-label={t("removeSet")}
                                  disabled={exercise.sets.length <= 1}
                                  onClick={() =>
                                    removeSet(exercise.key, set.key)
                                  }
                                    className="inline-flex h-9 w-7 items-center justify-center rounded-control text-destructive opacity-60 transition-opacity hover:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-30 pc:h-8"
                                >
                                  <HugeIcon icon={Cancel01Icon} className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>

                    <button
                      type="button"
                      onClick={() => addSet(exercise.key)}
                      className="group mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-control p-0 text-xs font-medium text-secondary-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring pc:min-h-8"
                    >
                      <span className="inline-flex h-9 w-full items-center justify-center gap-1 rounded-control bg-secondary px-3 transition-colors group-hover:bg-muted pc:h-8">
                        <HugeIcon icon={Add01Icon} className="h-3.5 w-3.5" aria-hidden="true" />
                        {t("addSet")}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}

            <div>
              <Button
                ref={addExerciseRef}
                type="button"
                variant="secondary"
                size="touch-sm"
                className="w-full gap-2 bg-surface font-medium text-foreground hover:bg-secondary"
                onClick={openExercisePicker}
              >
                <HugeIcon icon={Add01Icon} className="size-4" aria-hidden="true" />
                {t("addExercise")}
              </Button>
            </div>

            {errorMessage ? (
              <p role="alert" className="text-xs text-destructive">
                {errorMessage}
              </p>
            ) : null}
          </div>
        </div>

        <DialogFooter className="flex shrink-0 flex-col gap-3 px-4 pb-safe-or-4 pt-3 pc:flex-row pc:items-center pc:justify-between">
          <span className="text-center text-xs tabular-nums text-muted-foreground pc:me-auto">
            {t("footerSummary", {
              exercises: exercises.length,
              total: totalSets,
            })}
          </span>
          <div
            data-dialog-actions
            className="flex w-full items-center gap-2 pc:w-auto"
          >
            <Button
              type="button"
              variant="outline"
              size="dialog-action"
              className="hidden pc:inline-flex"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              size="dialog-action"
              className="w-full pc:w-auto"
              disabled={submitting || association.blocked}
            >
              {submitting ? (
                <HugeIcon icon={Loading03Icon} className="mr-2 h-3.5 w-3.5 animate-spin" />
              ) : null}
              {t("save")}
            </Button>
          </div>
        </DialogFooter>
      </>
    </form>
  );
  const picker = (
    <>
      <Dialog
        open={open && association.choosing}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) association.hideChoices();
        }}
      >
        <DialogContent
          aria-describedby={undefined}
          showFallbackTitle={false}
          className="flex max-h-[80dvh] flex-col gap-0 overflow-hidden p-0 pc:max-h-[80dvh] pc:p-0"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (courseFocus.current === "title") return;
            const target =
              chooseCourseRef.current ??
              titleEditorRef.current?.querySelector<
                HTMLInputElement | HTMLTextAreaElement
              >("input, textarea") ??
              pageHeadingRef.current;
            target?.focus({ preventScroll: true });
          }}
        >
          <DialogHeader className="shrink-0 px-4 py-4 pe-14">
            <DialogTitle>{t("chooseCourse")}</DialogTitle>
          </DialogHeader>
          <div className="min-h-0 space-y-2 overflow-y-auto overscroll-contain p-4">
            {association.phase === "loading" ? (
              <div role="status" className="space-y-2">
                <span className="text-xs text-muted-foreground">
                  {tShared("loadingEllipsis")}
                </span>
                <Skeleton className="h-20 w-full" />
              </div>
            ) : association.phase === "error" ? (
              <div className="flex items-center justify-between gap-3 rounded-control bg-destructive-soft px-3 py-2 text-xs">
                <span role="alert" className="text-destructive">
                  {tError("loadFailed")}
                </span>
                <button
                  type="button"
                  onClick={association.retry}
                  className="shrink-0 rounded-control px-1 font-medium text-destructive underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {tError("retry")}
                </button>
              </div>
            ) : association.candidates.length ? (
              association.candidates.map((source) => (
                <StrengthLogCourseCard
                  key={source.workoutId}
                  source={source}
                  onSelect={() => {
                    courseFocus.current = "title";
                    void association.select(source);
                  }}
                />
              ))
            ) : (
              <p className="py-4 text-sm text-muted-foreground">
                {t("noCourses")}
              </p>
            )}
          </div>
          <DialogFooter className="shrink-0 px-4 py-3">
            <Button
              type="button"
              variant="outline"
              onClick={association.hideChoices}
            >
              {t("cancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <StrengthWorkoutExercisePicker
        open={open && pickerOpen}
        mobile={isMobile}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) closeExercisePicker();
        }}
        onRestoreFocus={restoreExercisePickerFocus}
        onSelect={handleSelectExercise}
      />
      <StrengthLogValueSheet
        draft={valueDraft}
        mobile={isMobile}
        onChange={(value) =>
          setValueDraft((current) => (current ? { ...current, value } : null))
        }
        onConfirm={commitValue}
        onClose={() => setValueDraft(null)}
        onRestoreFocus={() => {
          if (valueTriggerRef.current?.isConnected)
            valueTriggerRef.current.focus({ preventScroll: true });
        }}
      />
      <StrengthExercisePreviewDialog
        exercise={open ? previewExercise : null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setPreviewExercise(null);
        }}
        onRestoreFocus={() => {
          if (previewTriggerRef.current?.isConnected) {
            previewTriggerRef.current.focus({ preventScroll: true });
          }
        }}
      />
    </>
  );
  if (embedded)
    return (
      <>
        {content}
        {picker}
      </>
    );
  if (isMobile)
    return (
      <Drawer
        open={open}
        onOpenChange={onOpenChange}
        shouldScaleBackground={false}
      >
        <DrawerContent
          aria-labelledby={titleId}
          aria-describedby={undefined}
          className="h-[96dvh] max-h-[96dvh] gap-0 overflow-hidden rounded-t-overlay bg-background p-0 pb-0"
        >
          <div
            aria-hidden="true"
            className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-muted-foreground/30"
          />
          {content}
          {picker}
        </DrawerContent>
      </Drawer>
    );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        showCloseButton={false}
        showFallbackTitle={false}
        desktopLayout="workspace"
        className={cn(
          "flex max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl flex-col gap-0 overflow-hidden p-0 pc:max-h-[90dvh] pc:rounded-lg pc:p-0 pc:backdrop-blur-none",
          "pc:h-[min(36rem,85dvh)] pc:max-w-4xl",
        )}
      >
        {content}
        {picker}
      </DialogContent>
    </Dialog>
  );
}

function StrengthLogCourseCard({
  source,
  onSelect,
  className,
}: {
  source: PlannedStrengthLogSource;
  onSelect?: () => void;
  className?: string;
}) {
  const t = useTranslations("LogStrengthActivityDialog");
  const plan = useTranslations("V2PlanDetailPage");
  const sports = useTranslations("SportCatalog");
  const displayKind = getPlanWorkoutDisplayKind({
    status: source.status ?? "PLANNED",
    scheduledDate: source.scheduledDate ?? null,
    calendarTodayYmd: source.calendarTodayYmd ?? undefined,
  });
  const duration = formatWorkoutDuration(
    source.structure?.durationSeconds ?? source.durationSeconds ?? undefined,
  );
  return (
    <PlanWorkoutListRow
      title={source.name?.trim() || t("fields.namePlaceholder")}
      subtitle={source.notes}
      meta={[
        sports("sports.STRENGTH_TRAINING"),
        duration === "--" ? null : duration,
      ]
        .filter(Boolean)
        .join(" · ")}
      displayKind={displayKind}
      statusLabel={getPlanWorkoutStatusLabel(plan, displayKind)}
      onOpen={onSelect}
      className={className}
    />
  );
}

function LogNumberInput({
  suffix,
  align = "center",
  ...props
}: Omit<React.ComponentProps<"input">, "className" | "size"> & {
  suffix?: string;
  align?: "left" | "center";
}) {
  const alignClass = align === "left" ? "text-left" : "text-center";
  if (suffix) {
    return (
      <div className="flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-control bg-card px-3 transition-shadow focus-within:ring-2 focus-within:ring-ring">
        <input
          {...props}
          data-slot="input-group-control"
          className={cn(
            "h-full min-w-0 flex-1 bg-transparent text-base pc:text-sm font-medium text-foreground tabular-nums placeholder:font-normal placeholder:text-muted-foreground focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
            alignClass,
          )}
        />
        <span
          aria-hidden="true"
          className="shrink-0 text-caption text-muted-foreground"
        >
          {suffix}
        </span>
      </div>
    );
  }
  return (
    <input
      {...props}
      className={cn(
        "h-9 w-full min-w-0 rounded-control bg-card! px-3 text-base pc:text-sm font-medium text-foreground tabular-nums transition-shadow placeholder:font-normal placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
        alignClass,
      )}
    />
  );
}

function LogMetadataRow({
  label,
  value,
  onClick,
}: {
  label: string;
  value: string;
  onClick?: () => void;
}) {
  const content = (
    <>
      <span className="min-w-0 flex-1 text-left text-muted-foreground">
        {label}
      </span>
      <span className="text-right tabular-nums">{value}</span>
      {onClick ? (
        <HugeIcon
          icon={ArrowRight01Icon}
          className="size-3 text-muted-foreground"
          aria-hidden="true"
        />
      ) : (
        <span className="w-3" />
      )}
    </>
  );
  return onClick ? (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex min-h-9 w-full items-center justify-between gap-3 text-sm"
    >
      {content}
    </button>
  ) : (
    <div className="flex min-h-9 items-center justify-between gap-3 text-sm">
      {content}
    </div>
  );
}

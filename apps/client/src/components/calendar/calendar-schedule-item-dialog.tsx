"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type Ref,
} from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  BandageIcon,
  Calendar03Icon,
  Delete02Icon,
  Flag01Icon,
  Loading03Icon,
  Moon02Icon,
  Note01Icon,
  PencilEdit02Icon,
  ThermometerIcon,
  Tick02Icon,
  TreePalmIcon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { enUS } from "date-fns/locale/en-US";
import { zhCN } from "date-fns/locale/zh-CN";
import { zhTW } from "date-fns/locale/zh-TW";
import { toast } from "sonner";
import {
  useBatchUpsertCalendarDayMarkers,
  useReplaceCalendarDayMarkersRange,
} from "@/api/calendar-markers";
import {
  cancelCompetitionEvent,
  createCompetitionEvent,
  deleteCompetitionEvent,
  restoreCompetitionEvent,
  updateCompetitionEvent,
  type CompetitionEvent,
  type CompetitionImportance,
} from "@/api/competition-events";
import { CompetitionEventDetails } from "@/components/competition/competition-event-details";
import { CompetitionSportPicker } from "@/components/competition/competition-form-controls";
import {
  AdaptiveDialog,
  AdaptiveDialogContent,
  AdaptiveDialogDescription,
  AdaptiveDialogFooter,
  AdaptiveDialogHeader,
  AdaptiveDialogTitle,
} from "@/components/ui/adaptive-dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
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
import { ApiFetchError } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import {
  COMPETITION_GRADES,
  competitionScheduleInput,
  scheduleDateCount,
  scheduleDates,
  scheduleMarkerNote,
  type CalendarScheduleItemType,
} from "./calendar-schedule-model";

export type { ScheduleDialogMarkerType } from "./calendar-schedule-model";
export interface CalendarScheduleItemDialogState {
  open: boolean;
  mode: "create" | "edit" | "view";
  type: CalendarScheduleItemType;
  startDate: string;
  endDate: string;
  note?: string;
  competition?: CompetitionEvent | null;
}

const TYPE_OPTIONS = [
  {
    type: "COMPETITION",
    icon: Flag01Icon,
    color: "text-palette-blue-600 dark:text-palette-blue-300",
  },
  {
    type: "SICK",
    icon: ThermometerIcon,
    color: "text-palette-rose-600 dark:text-palette-rose-300",
  },
  {
    type: "INJURED",
    icon: BandageIcon,
    color: "text-palette-amber-600 dark:text-palette-amber-300",
  },
  {
    type: "REST",
    icon: Moon02Icon,
    color: "text-palette-emerald-600 dark:text-palette-emerald-300",
  },
  {
    type: "VACATION",
    icon: TreePalmIcon,
    color: "text-palette-teal-600 dark:text-palette-teal-300",
  },
  {
    type: "NOTE",
    icon: Note01Icon,
    color: "text-palette-violet-600 dark:text-palette-violet-300",
  },
] as const;

function parseLocalYmd(value: string) {
  if (scheduleDateCount(value, value) === null) return undefined;
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function localYmd(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function SingleDateField({
  id,
  label,
  value,
  locale,
  minDate,
  buttonRef,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  locale: string;
  minDate?: Date;
  buttonRef?: Ref<HTMLButtonElement>;
  onChange: (date: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = parseLocalYmd(value);
  const formatted = selected
    ? new Intl.DateTimeFormat(locale, {
        year: "numeric",
        month: "short",
        day: "numeric",
      }).format(selected)
    : "—";
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-sm font-medium pc:text-xs">
        {label}
      </label>
      <Popover modal open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            ref={buttonRef}
            id={id}
            type="button"
            variant="outline"
            size="touch"
            className="w-full min-w-0 justify-between bg-input-surface px-3 text-left font-normal tabular-nums hover:bg-muted"
          >
            <span className="truncate">{formatted}</span>
            <HugeIcon
              icon={Calendar03Icon}
              className="size-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            locale={
              locale === "zh-hant"
                ? zhTW
                : locale.startsWith("zh")
                  ? zhCN
                  : enUS
            }
            selected={selected}
            defaultMonth={selected}
            disabled={minDate ? { before: minDate } : undefined}
            onSelect={(date) => {
              if (date) {
                onChange(localYmd(date));
                setOpen(false);
              }
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

export function CalendarScheduleItemDialog({
  state,
  onClose,
  lockedType,
}: {
  state: CalendarScheduleItemDialogState | null;
  onClose: () => void;
  lockedType?: CalendarScheduleItemType;
}) {
  const t = useTranslations("CalendarSchedule");
  const competitionT = useTranslations("CompetitionEvents");
  const locale = useLocale();
  const queryClient = useQueryClient();
  const batchMutation = useBatchUpsertCalendarDayMarkers();
  const replaceRangeMutation = useReplaceCalendarDayMarkersRange();
  const formId = useId();
  const titleId = `${formId}-heading`;
  const titleRef = useRef<HTMLInputElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const createKey = useRef("");
  const [type, setType] = useState<CalendarScheduleItemType>(
    lockedType ?? state?.type ?? "REST",
  );
  const [mode, setMode] = useState(state?.mode ?? "create");
  const [event, setEvent] = useState<CompetitionEvent | null>(
    state?.competition ?? null,
  );
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [sportType, setSportType] =
    useState<CompetitionEvent["sportType"]>("RUN");
  const [importance, setImportance] = useState<CompetitionImportance>("HIGH");
  const [error, setError] = useState<string | null>(null);
  const [conflictLatest, setConflictLatest] = useState<CompetitionEvent | null>(
    null,
  );
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const loadCompetition = useCallback((next: CompetitionEvent) => {
    setEvent(next);
    setTitle(next.title);
    setStartDate(next.startDate);
    setEndDate(next.endDate || next.startDate);
    setDescription(next.notes ?? "");
    setSportType(next.sportType);
    setImportance(next.importance);
    setError(null);
    setConflictLatest(null);
  }, []);
  useEffect(() => {
    if (!state?.open) return;
    const nextType = lockedType ?? state.type;
    setType(nextType);
    setMode(state.mode);
    setEvent(state.competition ?? null);
    setError(null);
    setConflictLatest(null);
    setDeleteConfirmOpen(false);
    createKey.current = crypto.randomUUID();
    if (state.competition) {
      loadCompetition(state.competition);
      return;
    }
    setStartDate(state.startDate);
    setEndDate(state.endDate || state.startDate);
    const [name, ...notes] = (state.note?.trim() ?? "").split("\n");
    setTitle(
      name || (nextType === "COMPETITION" ? "" : t(`types.${nextType}`)),
    );
    setDescription(notes.join("\n"));
    setSportType("RUN");
    setImportance("HIGH");
  }, [loadCompetition, lockedType, state, t]);

  const invalidateCompetition = () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: queryKeys.competitionEvents.all(),
      }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.competitionImpact.all(),
      }),
    ]);
  const showError = (cause: unknown) => {
    if (
      cause instanceof ApiFetchError &&
      cause.errorCode === "COMPETITION_EVENT_VERSION_CONFLICT"
    ) {
      const latest = (cause.data as { latest?: CompetitionEvent } | undefined)
        ?.latest;
      if (latest) setConflictLatest(latest);
    }
    setError(
      cause instanceof Error ? cause.message : competitionT("feedback.failed"),
    );
  };
  const competitionSave = useMutation({
    mutationFn: () => {
      const input = competitionScheduleInput(
        { title, startDate, endDate, sportType, importance, description },
        event,
      );
      return event
        ? updateCompetitionEvent(event.id, event.version, input)
        : createCompetitionEvent(input, createKey.current);
    },
    onSuccess: async () => {
      await invalidateCompetition();
      toast.success(competitionT("feedback.saved"));
      onClose();
    },
    onError: showError,
  });
  const eventAction = useMutation({
    mutationFn: async (action: "cancel" | "restore" | "delete") => {
      if (!event) throw new Error("Missing competition event");
      const command =
        action === "delete"
          ? deleteCompetitionEvent
          : action === "restore"
            ? restoreCompetitionEvent
            : cancelCompetitionEvent;
      return command(event.id, event.version);
    },
    onSuccess: async () => {
      setDeleteConfirmOpen(false);
      await invalidateCompetition();
      onClose();
    },
    onError: showError,
  });
  const busy =
    batchMutation.isPending ||
    replaceRangeMutation.isPending ||
    competitionSave.isPending ||
    eventAction.isPending;
  if (!state) return null;
  const effectiveType = lockedType ?? type;
  const isCompetition = effectiveType === "COMPETITION";
  const isViewing = isCompetition && mode === "view" && Boolean(event);
  const label = t(`types.${effectiveType}`);
  const editing = mode !== "create";
  const originalDates =
    state.mode === "edit" && !state.competition
      ? scheduleDates(state.startDate, state.endDate || state.startDate)
      : [];

  const selectType = (value: CalendarScheduleItemType) => {
    if (lockedType) return;
    if (!title.trim() || title === label)
      setTitle(value === "COMPETITION" ? "" : t(`types.${value}`));
    setType(value);
    setError(null);
  };
  const submit = async (submitEvent: FormEvent) => {
    submitEvent.preventDefault();
    if (isCompetition && !title.trim()) {
      setError(competitionT("validation.nameRequired"));
      titleRef.current?.focus();
      return;
    }
    const dayCount = scheduleDateCount(startDate, endDate);
    if (!dayCount) {
      setError(competitionT("validation.dateInvalid"));
      startRef.current?.focus();
      return;
    }
    if (isCompetition) {
      competitionSave.mutate();
      return;
    }
    if (dayCount > 60) {
      setError(t("validation.rangeTooLong"));
      startRef.current?.focus();
      return;
    }
    const dates = scheduleDates(startDate, endDate);
    try {
      const nextNote = scheduleMarkerNote(title, description, label);
      if (originalDates.length > 0 && state.type !== "COMPETITION") {
        await replaceRangeMutation.mutateAsync({
          previousDates: originalDates,
          previousType: state.type,
          previousNote: state.note ?? null,
          dates,
          type: effectiveType,
          note: nextNote,
        });
      } else {
        await batchMutation.mutateAsync({
          dates,
          type: effectiveType,
          note: nextNote,
        });
      }
      toast.success(t("feedback.saved"));
      onClose();
    } catch (cause) {
      showError(cause);
    }
  };
  const deleteMarker = async () => {
    const dates = originalDates.length
      ? originalDates
      : scheduleDates(startDate, endDate);
    if (!dates.length) return;
    try {
      await batchMutation.mutateAsync({ dates, type: null });
      toast.success(t("feedback.removed"));
      onClose();
    } catch (cause) {
      showError(cause);
    }
  };

  return (
    <>
      <AdaptiveDialog
        open={state.open}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <AdaptiveDialogContent
          desktopLayout="workspace"
          className="grid max-h-[90dvh] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden overscroll-contain p-0 pc:p-0"
          desktopClassName="pc:max-w-md"
          mobileClassName="max-h-[92dvh]"
          desktopProps={{ showFallbackTitle: false }}
          mobileProps={{ "aria-labelledby": titleId }}
        >
          <AdaptiveDialogHeader className="px-4 py-3 text-left">
            <AdaptiveDialogTitle className="pr-7 text-base">
              <span id={titleId}>
                {t(
                  isViewing
                    ? "dialog.view"
                    : editing
                      ? "dialog.edit"
                      : "dialog.create",
                  { type: label },
                )}
              </span>
            </AdaptiveDialogTitle>
            <AdaptiveDialogDescription className="text-xs">
              {lockedType === "COMPETITION"
                ? t("dialog.competitionDescription")
                : t("dialog.description")}
            </AdaptiveDialogDescription>
          </AdaptiveDialogHeader>
          <form
            id={formId}
            aria-labelledby={titleId}
            noValidate
            onSubmit={submit}
            className="min-h-0 space-y-3 overflow-y-auto overscroll-contain p-4"
          >
            {isViewing && event ? (
              <CompetitionEventDetails event={event} />
            ) : (
              <>
                {!lockedType ? (
                  <div className="space-y-2">
                    <label
                      htmlFor={`${formId}-type`}
                      className="text-sm font-medium pc:text-xs"
                    >
                      {t("fields.type")}
                    </label>
                    <Select
                      value={effectiveType}
                      disabled={Boolean(event)}
                      onValueChange={(value) =>
                        selectType(value as CalendarScheduleItemType)
                      }
                    >
                      <SelectTrigger
                        id={`${formId}-type`}
                        name="schedule-type"
                        className="h-11 pc:h-9"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {TYPE_OPTIONS.filter(
                          (option) =>
                            !editing ||
                            option.type !== "COMPETITION" ||
                            isCompetition,
                        ).map((option) => (
                          <SelectItem key={option.type} value={option.type}>
                            <span className="inline-flex items-center gap-2">
                              <HugeIcon
                                icon={option.icon}
                                className={cn("size-3.5", option.color)}
                                aria-hidden="true"
                              />
                              {t(`types.${option.type}`)}
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
                <div className="space-y-2">
                  <label
                    htmlFor={`${formId}-name`}
                    className="text-sm font-medium pc:text-xs"
                  >
                    {isCompetition
                      ? competitionT("form.name")
                      : t("fields.title")}
                  </label>
                  <Input
                    ref={titleRef}
                    id={`${formId}-name`}
                    name="schedule-title"
                    autoComplete="off"
                    autoFocus
                    required={isCompetition}
                    maxLength={200}
                    aria-invalid={Boolean(
                      error && isCompetition && !title.trim(),
                    )}
                    aria-describedby={error ? `${formId}-error` : undefined}
                    className="h-11 pc:h-9"
                    placeholder={
                      isCompetition
                        ? t("fields.competitionNamePlaceholder")
                        : t("fields.titlePlaceholder")
                    }
                    value={title}
                    onChange={(change) => {
                      setTitle(change.target.value);
                      setError(null);
                    }}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <SingleDateField
                    id={`${formId}-start`}
                    label={t("fields.startDate")}
                    value={startDate}
                    locale={locale}
                    buttonRef={startRef}
                    onChange={(value) => {
                      setStartDate(value);
                      if (!endDate || value > endDate) setEndDate(value);
                      setError(null);
                    }}
                  />
                  <SingleDateField
                    id={`${formId}-end`}
                    label={t("fields.endDate")}
                    value={endDate || startDate}
                    locale={locale}
                    minDate={parseLocalYmd(startDate)}
                    onChange={(value) => {
                      setEndDate(value);
                      setError(null);
                    }}
                  />
                </div>
                {isCompetition ? (
                  <>
                    <CompetitionSportPicker
                      value={sportType}
                      onChange={setSportType}
                    />
                    <fieldset className="space-y-2">
                      <legend className="text-sm font-medium pc:text-xs">
                        {competitionT("form.importance")}
                      </legend>
                      <div className="grid grid-cols-2 gap-2">
                        {COMPETITION_GRADES.map((option) => (
                          <label
                            key={option.grade}
                            className="relative cursor-pointer"
                          >
                            <input
                              type="radio"
                              name={`${formId}-importance`}
                              aria-labelledby={`${formId}-grade-${option.grade}`}
                              aria-describedby={`${formId}-grade-description-${option.grade}`}
                              value={option.importance}
                              checked={importance === option.importance}
                              onChange={() => setImportance(option.importance)}
                              className="peer sr-only"
                            />
                            <span className="flex h-full min-h-20 flex-col gap-1 rounded-control bg-surface px-3 py-2 text-left transition-colors hover:bg-muted peer-checked:bg-nav-active peer-checked:ring-2 peer-checked:ring-brand peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
                              <span className="flex items-center justify-between gap-1 text-sm font-medium">
                                <span id={`${formId}-grade-${option.grade}`}>
                                  {option.grade}{" "}
                                  {t(`importance.${option.importance}`)}
                                </span>
                                {importance === option.importance ? (
                                  <HugeIcon
                                    icon={Tick02Icon}
                                    className="size-3 shrink-0"
                                    aria-hidden="true"
                                  />
                                ) : null}
                              </span>
                              <span
                                id={`${formId}-grade-description-${option.grade}`}
                                className="text-xs leading-5 text-muted-foreground"
                              >
                                {competitionT(
                                  `importance.${option.importance}.detail`,
                                )}
                              </span>
                            </span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  </>
                ) : null}
                <div className="space-y-2">
                  <label
                    htmlFor={`${formId}-description`}
                    className="text-sm font-medium pc:text-xs"
                  >
                    {t("fields.description")}
                  </label>
                  <Textarea
                    id={`${formId}-description`}
                    name="schedule-description"
                    rows={3}
                    maxLength={4000}
                    className="resize-none"
                    placeholder={t("fields.descriptionPlaceholder")}
                    value={description}
                    onChange={(change) => {
                      setDescription(change.target.value);
                      setError(null);
                    }}
                  />
                </div>
              </>
            )}
            {conflictLatest ? (
              <div className="space-y-2 rounded-control bg-muted p-3 text-sm">
                <p>{competitionT("conflict.title")}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => loadCompetition(conflictLatest)}
                >
                  {competitionT("conflict.useServer")}
                </Button>
              </div>
            ) : null}
            {error ? (
              <p
                id={`${formId}-error`}
                role="alert"
                className="text-sm text-destructive"
              >
                {error}
              </p>
            ) : null}
          </form>
          <AdaptiveDialogFooter className="px-4 py-3 pc:flex-row pc:items-center pc:justify-between">
            {editing ? (
              <div className="flex flex-wrap items-center gap-1">
                {isCompetition && event ? (
                  <>
                    {isViewing &&
                    (event.status === "PLANNED" ||
                      event.status === "CANCELLED") ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          eventAction.mutate(
                            event.status === "CANCELLED" ? "restore" : "cancel",
                          )
                        }
                      >
                        {competitionT(
                          event.status === "CANCELLED"
                            ? "actions.restoreEvent"
                            : "actions.cancelEvent",
                        )}
                      </Button>
                    ) : null}
                    {isViewing ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        disabled={busy}
                        onClick={() => setDeleteConfirmOpen(true)}
                      >
                        <HugeIcon icon={Delete02Icon} aria-hidden="true" />
                        {t("actions.delete")}
                      </Button>
                    ) : null}
                  </>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    disabled={busy}
                    onClick={() => void deleteMarker()}
                  >
                    <HugeIcon icon={Delete02Icon} aria-hidden="true" />
                    {t("actions.delete")}
                  </Button>
                )}
              </div>
            ) : null}
            <div className="grid w-full grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2 pc:ml-auto pc:flex pc:w-auto">
              <Button
                type="button"
                variant="outline"
                size="touch-sm"
                disabled={busy}
                onClick={onClose}
              >
                {t("actions.cancel")}
              </Button>
              {isViewing ? (
                <Button
                  key="edit-schedule-item"
                  type="button"
                  size="touch-sm"
                  disabled={busy}
                  onClick={(clickEvent) => {
                    clickEvent.preventDefault();
                    setMode("edit");
                  }}
                >
                  <HugeIcon icon={PencilEdit02Icon} aria-hidden="true" />
                  {competitionT("actions.edit")}
                </Button>
              ) : (
                <Button
                  key="save-schedule-item"
                  type="submit"
                  form={formId}
                  size="touch-sm"
                  disabled={busy}
                >
                  {busy ? (
                    <HugeIcon icon={Loading03Icon} className="animate-spin" aria-hidden="true" />
                  ) : null}
                  {t("actions.save")}
                </Button>
              )}
            </div>
          </AdaptiveDialogFooter>
        </AdaptiveDialogContent>
      </AdaptiveDialog>
      <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {competitionT("deleteConfirm.title")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {competitionT("deleteConfirm.description", {
                title: event?.title ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("actions.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(click) => {
                click.preventDefault();
                eventAction.mutate("delete");
              }}
            >
              {competitionT("actions.confirmDelete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

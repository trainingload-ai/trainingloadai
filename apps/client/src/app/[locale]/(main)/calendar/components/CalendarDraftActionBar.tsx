"use client";

import { BubbleChatIcon, Loading03Icon } from "@hugeicons/core-free-icons";
import { useTranslations } from "next-intl";
import type {
  CalendarDateContext,
  CalendarWorkingDraft,
} from "@shared/plan-calendar-draft";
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
import { HugeIcon } from "@/components/ui/huge-icon";
import { cn } from "@/lib/utils";
import { calendarWorkingChangeRows } from "./calendar-working-draft-model";

export function buildCalendarDraftCoachPrompt(
  draft: CalendarWorkingDraft,
  locale: string,
  fallbackPrompt: string,
): string {
  const rows = calendarWorkingChangeRows(draft);
  if (!rows.length) return fallbackPrompt;
  const zh = locale.startsWith("zh");
  const summaryLines = rows.slice(0, 6).map((row) => {
    const name = row.name || (zh ? "训练课" : "Workout");
    if (row.changeKind === "ADDED") {
      return zh
        ? `新增 ${row.scheduledDate ?? ""}「${name}」`
        : `Add "${name}" on ${row.scheduledDate ?? ""}`;
    }
    if (row.changeKind === "DELETED") {
      return zh
        ? `删除 ${row.beforeScheduledDate ?? ""}「${name}」`
        : `Delete "${name}" on ${row.beforeScheduledDate ?? ""}`;
    }
    if (
      row.beforeScheduledDate &&
      row.scheduledDate &&
      row.beforeScheduledDate !== row.scheduledDate
    ) {
      return zh
        ? `调整「${name}」：${row.beforeScheduledDate} → ${row.scheduledDate}`
        : `Move "${name}": ${row.beforeScheduledDate} → ${row.scheduledDate}`;
    }
    return zh
      ? `修改 ${row.scheduledDate ?? row.beforeScheduledDate ?? ""}「${name}」`
      : `Edit "${name}" on ${row.scheduledDate ?? row.beforeScheduledDate ?? ""}`;
  });
  const moreCount = rows.length - summaryLines.length;
  const details = summaryLines.join(zh ? "；" : "; ");
  if (zh) {
    const tail = moreCount > 0 ? `（另含 ${moreCount} 项调整）` : "";
    return `${fallbackPrompt}\n改动明细：${details}${tail}`;
  }
  const tail = moreCount > 0 ? ` (+${moreCount} more)` : "";
  return `${fallbackPrompt}\nChanges: ${details}${tail}`;
}

export type CalendarDraftActionBarProps = {
  onCancel: () => void;
  onSave: () => void;
  onAskCoach?: () => void;
  saveLabel?: string;
  cancelDisabled?: boolean;
  saveDisabled?: boolean;
  askCoachDisabled?: boolean;
  saving?: boolean;
  conflictContext?: CalendarDateContext | null;
  onDismissConflict?: () => void;
  onConfirmConflict?: (confirmationToken?: string) => void;
  className?: string;
};

export function CalendarDraftActionBar({
  onCancel,
  onSave,
  onAskCoach,
  saveLabel,
  cancelDisabled = false,
  saveDisabled = false,
  askCoachDisabled = false,
  saving = false,
  conflictContext = null,
  onDismissConflict,
  onConfirmConflict,
  className,
}: CalendarDraftActionBarProps) {
  const t = useTranslations("CalendarMove.workingDraft");
  const tm = useTranslations("CalendarMove");
  const tTopBar = useTranslations("topBar");
  const tSchedule = useTranslations("CalendarSchedule.types");

  return (
    <>
      <div
        data-calendar-draft-actions=""
        className={cn(
          "absolute inset-x-0 bottom-3 z-20 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center justify-center gap-2 rounded-popover bg-popover/95 p-2 shadow-popover ring-1 ring-border/70",
          className,
        )}
      >
        <Button
          type="button"
          size="sm"
          variant="secondary"
          data-draft-action="cancel"
          disabled={cancelDisabled}
          onClick={onCancel}
        >
          {tm("cancel")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="default"
          data-draft-action="save"
          disabled={saveDisabled}
          onClick={onSave}
        >
          {saving ? (
            <HugeIcon
              icon={Loading03Icon}
              aria-hidden="true"
              className="size-4 motion-safe:animate-spin"
            />
          ) : null}
          <span>{saveLabel ?? t("save")}</span>
        </Button>
        {onAskCoach ? (
          <Button
            type="button"
            size="sm"
            variant="brand"
            data-draft-action="ask-coach"
            disabled={askCoachDisabled}
            onClick={onAskCoach}
            className="gap-1 px-3"
          >
            <HugeIcon
              icon={BubbleChatIcon}
              aria-hidden="true"
              className="size-3.5"
            />
            <span>{tTopBar("askCoach")}</span>
          </Button>
        ) : null}
      </div>
      <AlertDialog
        open={Boolean(conflictContext)}
        onOpenChange={(open) => {
          if (!open) onDismissConflict?.();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("conflictTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("conflictDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="space-y-2 text-sm">
            {conflictContext?.conflicts.map((conflict, index) => (
              <li key={index}>
                <time dateTime={conflict.date}>{conflict.date}</time> ·{" "}
                {tSchedule(conflict.kind)}
                {conflict.title ? ` · ${conflict.title}` : ""}
              </li>
            ))}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("continue")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={saveDisabled}
              onClick={() =>
                onConfirmConflict?.(conflictContext?.confirmationToken)
              }
            >
              {t("confirmDespiteConflicts")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

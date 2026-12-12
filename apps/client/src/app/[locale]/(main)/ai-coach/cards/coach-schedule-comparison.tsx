"use client";

import { useCallback, useId, useRef, useState } from "react";
import { ArrowUpRight01Icon, Calendar03Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import type {
  PlanCalendarMoveImpact,
  PlanProposalPresentation,
} from "@shared/plan-proposal";
import { CalendarMoveWeekComparison } from "../../calendar/components/calendar-move-week-comparison";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

import { CoachPlanChangeComparison } from "./coach-plan-change-comparison";
import { CoachPlanProposalContext } from "./coach-plan-proposal-context";

const sides = ["before", "after"] as const;

export function CoachScheduleReview({ proposal, initialMove }: {
  proposal: PlanProposalPresentation;
  initialMove?: PlanCalendarMoveImpact;
}) {
  return (
    <>
      <CoachPlanChangeComparison
        rows={proposal.rows.filter((row) => row.changeKind && row.changeKind !== "PRESERVED")}
        mode={proposal.mode}
        effectiveFrom={proposal.effectiveFrom}
        initialMove={initialMove}
      />
      {proposal.calendarAdjustmentWeeks?.length ? (
        <CalendarMoveWeekComparison batchWeeks={proposal.calendarAdjustmentWeeks} />
      ) : null}
      <CoachPlanProposalContext proposal={proposal} />
    </>
  );
}

export function CoachScheduleComparison({
  proposal,
  initialMove,
  onOpenPreview,
}: {
  proposal: PlanProposalPresentation;
  initialMove?: PlanCalendarMoveImpact;
  onOpenPreview?: () => void;
}) {
  const t = useTranslations("CalendarMove");
  const workspace = useTranslations("AiCoachPage.workspace");
  const titleId = useId();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [scrollEdge, setScrollEdge] = useState({ top: false, bottom: false });
  const invoker = useRef<HTMLButtonElement | null>(null);
  const syncScrollEdge = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const top = el.scrollTop > 2;
    const bottom = el.scrollHeight - el.clientHeight - el.scrollTop > 2;
    setScrollEdge((prev) =>
      prev.top === top && prev.bottom === bottom ? prev : { top, bottom },
    );
  }, []);
  const changes = proposal.rows.filter(
    (row) => row.changeKind && row.changeKind !== "PRESERVED",
  );
  const entries = (side: (typeof sides)[number]) =>
    changes.flatMap((row, index) => {
      if (side === "before" && row.changeKind === "ADDED") return [];
      if (side === "after" && row.changeKind === "DELETED") return [];
      const date =
        side === "before"
          ? (row.beforeScheduledDate ??
            (row.workoutId === initialMove?.workoutId
              ? initialMove?.from
              : undefined))
          : row.scheduledDate;
      return [
        {
          name: side === "before" ? (row.beforeName ?? row.name) : row.name,
          date: date ?? null,
          number: index + 1,
        },
      ];
    });
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="grid grid-cols-2 gap-2">
        {sides.map((side) => {
          const rows = entries(side);
          return (
            <Button
              key={side}
              type="button"
              variant="ghost"
              className="h-auto min-w-0 flex-col items-start justify-start gap-1 whitespace-normal rounded-control bg-card px-3 py-2 text-start"
              onClick={(event) => {
                invoker.current = event.currentTarget;
                setDetailsOpen(true);
              }}
            >
              <span className="flex w-full items-center justify-between gap-1 text-xs">
                {t(side)}
                <HugeIcon icon={ArrowUpRight01Icon} aria-hidden />
              </span>
              {rows.slice(0, 2).map(({ name, date, number }) => (
                <span
                  key={number}
                  className="flex w-full min-w-0 items-baseline gap-1 text-caption text-muted-foreground"
                >
                  {date ? (
                    <time dateTime={date} className="shrink-0">
                      {date.slice(5)}
                    </time>
                  ) : null}
                  <span className="truncate">{name}</span>
                </span>
              ))}
              {rows.length === 0 ? (
                <span className="text-muted-foreground">—</span>
              ) : null}
              {rows.length > 2 ? (
                <span className="text-xs text-muted-foreground">
                  +{rows.length - 2}
                </span>
              ) : null}
            </Button>
          );
        })}
      </div>
      {onOpenPreview ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-full justify-start"
          onClick={onOpenPreview}
        >
          <HugeIcon icon={Calendar03Icon} aria-hidden />
          {workspace("openCalendar")}
          <HugeIcon icon={ArrowUpRight01Icon} className="ms-auto" aria-hidden />
        </Button>
      ) : null}
      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogContent
          desktopLayout="workspace"
          aria-labelledby={titleId}
          className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-t-popover bg-popover p-0 pb-safe pc:max-w-3xl pc:rounded-overlay pc:p-0 pc:pb-0"
          onCloseAutoFocus={(event) => {
            if (!invoker.current?.isConnected) return;
            event.preventDefault();
            invoker.current.focus();
          }}
        >
          <DialogHeader
            className={cn(
              "relative z-10 shrink-0 bg-popover px-6 pb-4 pt-5 pe-14 text-start transition-shadow duration-150",
              scrollEdge.top &&
                "shadow-[0_4px_12px_-4px_hsl(var(--black)/0.12)] dark:shadow-[0_4px_12px_-4px_hsl(var(--black)/0.4)]",
            )}
          >
            <div className="flex items-start gap-3">
              <div className="mt-1 flex size-9 shrink-0 items-center justify-center rounded-control bg-brand-soft text-brand">
                <HugeIcon icon={Calendar03Icon} aria-hidden className="size-4" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <DialogTitle id={titleId} className="text-subheading font-semibold">
                  {t("changeDetails")}
                </DialogTitle>
                <DialogDescription className="text-caption text-muted-foreground">
                  {proposal.title}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <div
            onScroll={(event) => syncScrollEdge(event.currentTarget)}
            className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-6 py-4"
          >
            <CoachScheduleReview proposal={proposal} initialMove={initialMove} />
          </div>
          {onOpenPreview ? (
            <DialogFooter
              className={cn(
                "relative z-10 shrink-0 flex-row flex-wrap items-center justify-end gap-2 bg-popover px-6 py-4 transition-shadow duration-150",
                scrollEdge.bottom &&
                  "shadow-[0_-6px_14px_-6px_hsl(var(--black)/0.14)] dark:shadow-[0_-6px_14px_-6px_hsl(var(--black)/0.42)]",
              )}
            >
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="gap-2 font-medium"
                onClick={() => {
                  setDetailsOpen(false);
                  onOpenPreview();
                }}
              >
                <HugeIcon icon={Calendar03Icon} aria-hidden className="size-4" />
                {workspace("openCalendar")}
              </Button>
            </DialogFooter>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

"use client";

import { useCallback, useId, useRef, useState, type ReactNode } from "react";
import { ArrowRight01Icon, CalendarClockIcon } from "@hugeicons/core-free-icons";
import { HugeIcon, type HugeIconData } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import type { PlanProposalPresentation } from "@shared/plan-proposal";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const countKeys = ["changed", "added", "deleted", "preserved", "skipped"] as const;

export function CoachPlanReviewCard({ proposal, status, children, footer }: {
  proposal: PlanProposalPresentation;
  status: string;
  children: ReactNode;
  footer?: ReactNode | ((close: () => void) => ReactNode);
}) {
  const t = useTranslations("AiCoachPage.decision");
  const counts = countKeys.map((key) => ({
    key,
    count: proposal.counts[key] ?? 0,
  })).filter(({ key, count }) => count > 0 || key === "changed" || key === "preserved");
  return <CoachReviewCard title={proposal.title} summary={proposal.summary} status={status}
    icon={CalendarClockIcon} cardKind="plan-review" footer={footer}
    facts={counts.map(({ key, count }) => (
      <span key={key} className="text-muted-foreground">
        {t(key)} <span className="font-semibold tabular-nums text-foreground">{count}</span>
      </span>
    ))}>
    {children}
  </CoachReviewCard>;
}

export function CoachReviewCard({ title: heading, summary, status, icon, cardKind, facts, children, footer }: {
  title: string;
  summary?: string;
  status: string;
  icon: HugeIconData;
  cardKind: string;
  facts: ReactNode;
  children: ReactNode;
  footer?: ReactNode | ((close: () => void) => ReactNode);
}) {
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const [open, setOpen] = useState(false);
  const [scrollEdge, setScrollEdge] = useState({ top: false, bottom: false });
  const syncScrollEdge = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const top = el.scrollTop > 2;
    const bottom = el.scrollHeight - el.clientHeight - el.scrollTop > 2;
    setScrollEdge((prev) =>
      prev.top === top && prev.bottom === bottom ? prev : { top, bottom },
    );
  }, []);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button type="button" data-coach-card={cardKind} className="w-full min-w-0 space-y-3 rounded-card bg-card p-4 text-start shadow-card transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="flex items-start gap-2">
            <span className="inline-flex h-5 shrink-0 items-center justify-center text-muted-foreground">
              <HugeIcon icon={icon} aria-hidden className="size-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block break-words text-sm font-semibold leading-5">{heading}</span>
              {summary ? <span className="mt-1 block line-clamp-2 text-xs leading-5 text-muted-foreground">{summary}</span> : null}
            </span>
            <span className="inline-flex h-5 shrink-0 items-center justify-center text-muted-foreground">
              <HugeIcon icon={ArrowRight01Icon} aria-hidden className="size-4 rtl:rotate-180" />
            </span>
          </span>
          <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs">
            <span className="flex flex-wrap gap-x-3 gap-y-1">
              {facts}
            </span>
            <span className="text-muted-foreground">{status}</span>
          </span>
        </button>
      </DialogTrigger>
      <DialogContent
        desktopLayout="workspace"
        aria-labelledby={titleId}
        className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-t-popover bg-popover p-0 pc:max-w-3xl pc:rounded-overlay pc:p-0"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          title.current?.focus();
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
              <HugeIcon icon={icon} aria-hidden className="size-4" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <DialogTitle id={titleId} ref={title} tabIndex={-1} className="break-words text-subheading font-semibold outline-none">{heading}</DialogTitle>
              <DialogDescription className="text-caption text-muted-foreground">{summary || status}</DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div
          tabIndex={0}
          role="region"
          aria-labelledby={titleId}
          onScroll={(event) => syncScrollEdge(event.currentTarget)}
          className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-6 py-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {children}
        </div>
        {footer ? (
          <DialogFooter
            className={cn(
              "relative z-10 shrink-0 flex-row flex-wrap items-center justify-end gap-2 bg-popover px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] transition-shadow duration-150",
              scrollEdge.bottom &&
                "shadow-[0_-6px_14px_-6px_hsl(var(--black)/0.14)] dark:shadow-[0_-6px_14px_-6px_hsl(var(--black)/0.42)]",
            )}
          >
            {typeof footer === "function" ? footer(() => setOpen(false)) : footer}
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

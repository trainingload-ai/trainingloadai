"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  Delete02Icon,
  Loading03Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { useCalendarWorkingDraft } from "./use-calendar-working-draft";

export function CalendarWorkingDraftStatus({
  planId,
  renderCard,
}: {
  planId: string;
  renderCard?: (parts: { content: ReactNode; actions: ReactNode }) => ReactNode;
}) {
  const t = useTranslations("CalendarMove.workingDraft");
  const [discardOpen, setDiscardOpen] = useState(false);
  const { query, draft, mutation, pending, busy } = useCalendarWorkingDraft(
    planId,
    (_, action) => {
      if (action === "discard") setDiscardOpen(false);
    },
  );
  const [clock, setClock] = useState(0);
  useEffect(() => {
    if (!["ARRANGING", "CHECKING"].includes(draft?.stage ?? "")) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [draft?.stage]);
  const accepted = draft?.edits.length ?? 0;
  const completed = draft?.progress.completed ?? 0;
  const total = draft?.progress.total ?? 0;
  const stage = draft?.stage ?? "EDITING";
  const actions = (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() => setDiscardOpen(true)}
    >
      <HugeIcon icon={Delete02Icon} aria-hidden className="size-3.5" />
      {t("discard")}
    </Button>
  );
  const content = (
    <div className="grid gap-3">
      {" "}
      <div
        className="flex min-w-0 items-center gap-2"
        role="status"
        aria-live="polite"
      >
        {busy ? (
          <HugeIcon icon={Loading03Icon} className="size-4 motion-safe:animate-spin" aria-hidden />
        ) : stage === "READY" ? (
          <HugeIcon icon={Tick02Icon} className="size-4" aria-hidden />
        ) : null}
        <span className="text-sm font-medium">
          {t(`stages.${stage}`, { completed, total, count: accepted })}
        </span>
      </div>{" "}
      {!renderCard && draft?.issues?.length ? (
        <div role="alert" className="grid gap-1 text-xs text-muted-foreground">
          <p>{t("needsCorrection")}</p>
          {draft.issues.slice(0, 4).map((i, n) => (
            <p key={`${i.code}:${i.date}:${n}`}>
              {i.date
                ? `${i.date} · `
                : i.target?.scope === "DAY"
                  ? `${t("courseDay", { week: i.target.weekIndex, day: i.target.dayIndex })} · `
                  : i.target?.scope === "BLOCK"
                    ? `${t("block", { from: i.target.firstWeek, to: i.target.lastWeek })} · `
                    : i.weekIndex
                      ? `${t("week", { week: i.weekIndex })} · `
                      : ""}
              {t.has(`issues.${i.code}`)
                ? t(`issues.${i.code}`)
                : t("issueFallback")}
            </p>
          ))}
        </div>
      ) : null}
      {["ARRANGING", "CHECKING"].includes(stage) &&
      clock - Date.parse(draft?.updatedAt ?? "") > 3000 ? (
        <Button
          className="relative z-10"
          variant="secondary"
          size="sm"
          disabled={pending}
          onClick={() => mutation.mutate({ action: "resume" })}
        >
          {t("resume")}
        </Button>
      ) : null}
    </div>
  );
  return (
    <>
      {query.isError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg bg-muted p-3 text-sm"
        >
          <span>{t("loadFailed")}</span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void query.refetch()}
          >
            {t("retry")}
          </Button>
        </div>
      ) : draft ? (
        renderCard ? (
          renderCard({ content, actions })
        ) : (
          <section
            data-calendar-working-status
            className="grid gap-3 rounded-control bg-muted/60 p-3"
          >
            {content}
            <div className="flex justify-end">{actions}</div>
          </section>
        )
      ) : query.isPending ? (
        <Skeleton className="h-16 rounded-xl" />
      ) : null}
      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("discardTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("discardDescription", { count: accepted })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("continue")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={mutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                mutation.mutate({ action: "discard" });
              }}
            >
              {t("discard")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

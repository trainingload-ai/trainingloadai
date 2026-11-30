"use client";

import { useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Check, ArrowRight, Loader2, Play } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { confirmPlanStart, fetchPlanStartDraft } from "@/api/plans";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useRouter } from "@/i18n/navigation";
import { invalidateAfterPlanMutation } from "@/lib/query-invalidation";

export type SavedCoachPlan = {
  id: string;
  title: string;
  weeks: number;
  sessions: number;
  startDate?: string;
};

export function CoachPlanSavedDialog({
  plan,
  open,
  onOpenChange,
}: {
  plan: SavedCoachPlan;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("AiCoachPage.planDraft.savedDialog");
  const startT = useTranslations("PlanStartConversation");
  const router = useRouter();
  const queryClient = useQueryClient();
  const submitting = useRef(false);
  const start = useMutation({
    mutationFn: async () => {
      const current = await fetchPlanStartDraft(plan.id, plan.startDate);
      const result = await confirmPlanStart(plan.id, {
        startDate: current.startDate,
        revision: current.revision,
        choice: "ORIGINAL",
      });
      if (!result.started && !result.alreadyActive)
        throw new Error("PLAN_NOT_STARTED");
      return result;
    },
    onSuccess: () => {
      void invalidateAfterPlanMutation(queryClient, { planId: plan.id });
      toast.success(startT("startedToast"));
      onOpenChange(false);
      router.push(`/plans/${plan.id}`);
    },
    onSettled: () => {
      submitting.current = false;
    },
  });
  const viewPlan = () => {
    onOpenChange(false);
    router.push(`/plans/${plan.id}`);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showFallbackTitle={false}
        className="gap-6 pc:max-w-md motion-reduce:animate-none"
        onCloseAutoFocus={(event) => {
          // The save control becomes disabled after success; restore focus to its saved action.
          const action = document.getElementById(`view-saved-plan-${plan.id}`);
          if (action) {
            event.preventDefault();
            action.focus();
          }
        }}
      >
        <div className="flex flex-col items-start gap-3 pt-1">
          <Check
            className="size-7 text-foreground"
            strokeWidth={1.75}
            aria-hidden
          />
          <div className="flex flex-col gap-2">
            <DialogTitle className="text-xl tracking-tight">
              {t("title")}
            </DialogTitle>
            <DialogDescription>{t("description")}</DialogDescription>
          </div>
        </div>
        <div className="flex items-start gap-3 rounded-md bg-muted/40 p-4">
          <CalendarDays
            className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <div className="flex min-w-0 flex-col gap-1.5">
            <p className="break-words text-sm font-medium leading-relaxed">
              {plan.title}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("summary", { weeks: plan.weeks, sessions: plan.sessions })}
            </p>
            {plan.startDate ? (
              <p className="text-xs text-muted-foreground">
                {t("startDate", { date: plan.startDate })}
              </p>
            ) : null}
          </div>
        </div>
        {start.isError ? (
          <p role="alert" className="text-sm leading-relaxed text-destructive">
            {t("startFailed")}
          </p>
        ) : null}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            size="dialog-action"
            className="shrink-0 sm:flex-1"
            disabled={start.isPending}
            onClick={viewPlan}
          >
            {t("view")}
            <ArrowRight data-icon="inline-end" aria-hidden />
          </Button>
          <Button
            type="button"
            size="dialog-action"
            className="shrink-0 sm:flex-1"
            disabled={start.isPending}
            onClick={() => {
              if (submitting.current) return;
              submitting.current = true;
              start.mutate();
            }}
          >
            {start.isPending ? (
              <Loader2
                className="animate-spin motion-reduce:animate-none"
                data-icon="inline-start"
                aria-hidden
              />
            ) : (
              <Play data-icon="inline-start" aria-hidden />
            )}
            {t(start.isPending ? "starting" : "start")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

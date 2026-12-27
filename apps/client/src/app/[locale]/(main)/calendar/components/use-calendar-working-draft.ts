"use client";

import {
  useQuery,
  useMutation,
  useQueryClient,
  useIsMutating,
  queryOptions,
} from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  classifyCalendarDraftError,
  type CalendarDateContext,
  type CalendarDraftErrorKind,
  type CalendarWorkingDraft,
  type CalendarWorkingEdit,
} from "@shared/plan-calendar-draft";
import {
  beginCalendarWorkingDraft,
  listCalendarWorkingDrafts,
  getCalendarWorkingDraft,
  writeCalendarWorkingDraft,
} from "@/api/calendar-working-draft";
import { invalidateAfterPlanMutation } from "@/lib/query-invalidation";
import { ApiFetchError } from "@/lib/api";
import { calendarWorkingDraftKey } from "./calendar-query-keys";

export { calendarWorkingDraftKey };
export function calendarWorkingDraftListQueryOptions(enabled = true) {
  return queryOptions({
    queryKey: ["calendar-working-drafts"],
    queryFn: listCalendarWorkingDrafts,
    enabled,
    retry: false,
    staleTime: 30_000,
  });
}
export function useCalendarWorkingDraftQuery(planId: string, enabled = true) {
  return useQuery(calendarWorkingDraftQueryOptions(planId, enabled));
}
export function calendarWorkingDraftQueryOptions(
  planId: string,
  enabled = true,
) {
  return queryOptions({
    queryKey: calendarWorkingDraftKey(planId),
    queryFn: () => getCalendarWorkingDraft(planId),
    retry: false,
    enabled,
    staleTime: 30_000,
  });
}

export function workingDraftErrorMessageKey(
  kind: CalendarDraftErrorKind,
):
  | "changed"
  | "conflictRefreshNeeded"
  | "reviewRequired"
  | "coachReviewIncomplete"
  | "planChanged"
  | "operationInProgress"
  | "concurrentConflict"
  | "scheduleInvalid"
  | "failed" {
  switch (kind) {
    case "draft_changed":
      return "changed";
    case "date_conflict":
      return "conflictRefreshNeeded";
    case "review_required":
      return "reviewRequired";
    case "coach_review_incomplete":
      return "coachReviewIncomplete";
    case "plan_changed":
      return "planChanged";
    case "operation_in_progress":
      return "operationInProgress";
    case "concurrent_conflict":
      return "concurrentConflict";
    case "schedule_invalid":
      return "scheduleInvalid";
    default:
      return "failed";
  }
}

export function resolveWorkingDraftErrorMessage(
  classified: ReturnType<typeof classifyCalendarDraftError>,
  t: {
    (key: string): string;
    has?: (key: string) => boolean;
  },
): string {
  if (classified.kind === "schedule_invalid") {
    const firstIssue = classified.issues?.[0];
    if (firstIssue?.code && t.has?.(`issues.${firstIssue.code}`)) {
      return t(`issues.${firstIssue.code}`);
    }
    if (firstIssue?.message) {
      return firstIssue.message;
    }
    if (classified.serverMessage) {
      return classified.serverMessage;
    }
  }
  return t(workingDraftErrorMessageKey(classified.kind));
}

export function useCalendarWorkingDraft(
  planId: string,
  onSuccess?: (next: CalendarWorkingDraft, action: string) => void,
  options?: {
    onDateConflict?: (context: CalendarDateContext) => void;
  },
) {
  const t = useTranslations("CalendarMove.workingDraft");
  const queryClient = useQueryClient();
  const query = useCalendarWorkingDraftQuery(planId, Boolean(planId));
  const draft = query.data;
  const mutation = useMutation({
    mutationKey: ["calendar-working-command", planId],
    scope: { id: `calendar-working:${planId}` },
    mutationFn: async (input: {
      action:
        | "patch"
        | "review"
        | "confirm"
        | "apply"
        | "discard"
        | "resume"
        | "undo";
      edits?: CalendarWorkingEdit[];
      workoutIds?: string[];
      conflictAcknowledgement?: string;
    }) => {
      await queryClient.cancelQueries({
        queryKey: calendarWorkingDraftKey(planId),
      });
      // Commands are serialized per plan and always carry the displayed draft revision.
      let current = queryClient.getQueryData<CalendarWorkingDraft | null>(
        calendarWorkingDraftKey(planId),
      );
      current ??= await beginCalendarWorkingDraft(planId);
      if (!current) throw new Error("Missing calendar working draft");
      if (input.action === "apply") {
        let target = current;
        if (
          target.stage !== "READY" ||
          target.review?.revision !== target.revision
        ) {
          target = await writeCalendarWorkingDraft(target, "review");
          queryClient.setQueryData(
            calendarWorkingDraftKey(planId),
            ["DISCARDED", "APPLIED"].includes(target.stage) ? null : target,
          );
          if (target.stage !== "READY") return target;
        }
        if (
          target.calendarContext?.conflicts?.length &&
          !input.conflictAcknowledgement
        ) {
          throw new ApiFetchError(
            "Calendar date conflict confirmation required",
            409,
            "CALENDAR_DATE_CONFLICT_CONFIRMATION_REQUIRED",
            { calendarContext: target.calendarContext },
          );
        }
        const token =
          input.conflictAcknowledgement ??
          target.calendarContext?.confirmationToken;
        return writeCalendarWorkingDraft(
          target,
          "confirm",
          undefined,
          undefined,
          token,
        );
      }
      if (input.conflictAcknowledgement)
        return writeCalendarWorkingDraft(
          current,
          input.action,
          input.edits,
          input.workoutIds,
          input.conflictAcknowledgement,
        );
      return writeCalendarWorkingDraft(
        current,
        input.action,
        input.edits,
        input.workoutIds,
      );
    },
    onSuccess: async (next, { action }) => {
      queryClient.setQueryData(
        calendarWorkingDraftKey(planId),
        ["DISCARDED", "APPLIED"].includes(next.stage) ? null : next,
      );
      void queryClient.invalidateQueries({
        queryKey: ["calendar-working-drafts"],
      });
      // AS06: Draft mutations (patch/review/undo/discard/confirm) change projected
      // today/tomorrow schedule context consumed by today suggestion & home summary.
      void queryClient.invalidateQueries({
        queryKey: ["v2-home-today-advice"],
      });
      void queryClient.invalidateQueries({ queryKey: ["v2-home"] });
      if (
        (action === "confirm" || action === "apply") &&
        next.stage === "APPLIED"
      ) {
        await invalidateAfterPlanMutation(queryClient, { planId });
        toast.success(t("applied"));
      } else if (action === "apply" && next.stage === "NEEDS_ATTENTION") {
        const firstIssue = next.issues?.[0];
        const issueMessage =
          firstIssue && t.has(`issues.${firstIssue.code}`)
            ? t(`issues.${firstIssue.code}`)
            : t("needsCorrection");
        toast.error(issueMessage);
      }
      onSuccess?.(next, action);
    },
    onError: (error) => {
      const classified =
        error instanceof ApiFetchError
          ? classifyCalendarDraftError(error)
          : { kind: "other" as const };
      if (
        classified.kind === "date_conflict" &&
        classified.calendarContext?.conflicts.length &&
        options?.onDateConflict
      ) {
        options.onDateConflict(classified.calendarContext);
        return;
      }
      toast.error(resolveWorkingDraftErrorMessage(classified, t));
      void query.refetch();
    },
  });
  const pending =
    useIsMutating({ mutationKey: ["calendar-working-command", planId] }) > 0;
  const busy =
    pending || draft?.stage === "ARRANGING" || draft?.stage === "CHECKING";
  return { query, draft, mutation, pending, busy };
}

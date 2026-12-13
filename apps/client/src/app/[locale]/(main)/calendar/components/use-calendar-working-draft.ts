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

export const calendarWorkingDraftKey = (planId: string) =>
  ["calendar-working-draft", planId] as const;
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
    default:
      return "failed";
  }
}

export function useCalendarWorkingDraft(
  planId: string,
  onSuccess?: (next: CalendarWorkingDraft, action: string) => void,
) {
  const t = useTranslations("CalendarMove.workingDraft");
  const queryClient = useQueryClient();
  const query = useCalendarWorkingDraftQuery(planId, Boolean(planId));
  const draft = query.data;
  const mutation = useMutation({
    mutationKey: ["calendar-working-command", planId],
    scope: { id: `calendar-working:${planId}` },
    mutationFn: async (input: {
      action: "patch" | "review" | "confirm" | "discard" | "resume" | "undo";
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
      if (action === "confirm" && next.stage === "APPLIED") {
        await invalidateAfterPlanMutation(queryClient, { planId });
        toast.success(t("applied"));
      }
      onSuccess?.(next, action);
    },
    onError: (error) => {
      const classified =
        error instanceof ApiFetchError
          ? classifyCalendarDraftError(error)
          : { kind: "other" as const };
      toast.error(t(workingDraftErrorMessageKey(classified.kind)));
      void query.refetch();
    },
  });
  const pending =
    useIsMutating({ mutationKey: ["calendar-working-command", planId] }) > 0;
  const busy =
    pending || draft?.stage === "ARRANGING" || draft?.stage === "CHECKING";
  return { query, draft, mutation, pending, busy };
}

import { apiFetch } from "@/lib/api";
import type {
  CalendarWorkingDraft,
  CalendarWorkingEdit,
} from "@shared/plan-calendar-draft";
import type { PlanCalendarEdit } from "@shared/plan-proposal";
const path = (planId: string) =>
  `/plans/${encodeURIComponent(planId)}/calendar-working-draft`;
export async function listCalendarWorkingDrafts() {
  return (
    (await apiFetch<
      Array<
        Pick<
          CalendarWorkingDraft,
          | "id"
          | "planId"
          | "title"
          | "stage"
          | "revision"
          | "updatedAt"
          | "timeContext"
        > & { changeCount?: number }
      >
    >("/calendar-working-drafts", {
      method: "GET",
      suppressErrorToast: true,
    })) ?? []
  );
}
export async function getCalendarWorkingDraft(planId: string) {
  return (
    (await apiFetch<CalendarWorkingDraft>(path(planId), {
      method: "GET",
      suppressErrorToast: true,
    })) ?? null
  );
}
export async function beginCalendarWorkingDraft(planId: string) {
  return (await apiFetch<CalendarWorkingDraft>(path(planId), {
    method: "POST",
    suppressErrorToast: true,
  }))!;
}
export async function writeCalendarWorkingDraft(
  draft: CalendarWorkingDraft,
  action: "patch" | "review" | "confirm" | "discard" | "resume" | "undo",
  edits?: CalendarWorkingEdit[],
  workoutIds?: string[],
  conflictAcknowledgement?: string,
  pendingProposalIds?: string[],
) {
  return (await apiFetch<CalendarWorkingDraft>(
    `${path(draft.planId)}/${encodeURIComponent(draft.id)}${action === "review" || action === "confirm" || action === "resume" || action === "undo" ? `/${action}` : ""}`,
    {
      method:
        action === "patch" ? "PUT" : action === "discard" ? "DELETE" : "POST",
      body: JSON.stringify({
        revision: draft.revision,
        ...(edits ? { edits } : {}),
        ...(workoutIds ? { workoutIds } : {}),
        ...(conflictAcknowledgement ? { conflictAcknowledgement } : {}),
        ...(action === "confirm" && pendingProposalIds?.length
          ? { pendingProposalIds }
          : {}),
      }),
      suppressErrorToast: true,
    },
  ))!;
}

import type { QueryClient } from "@tanstack/react-query";
import { invalidateCoachSessionLists } from "@/api/ai-coach";
import { handleCoachPanelSessionDeleted } from "@/components/coach-panel/CoachPanelProvider";
import { clearPendingAiOperation } from "@/lib/ai-operation-recovery";
import { queryKeys } from "@/lib/query-keys";
import { clearStoredSessionIntentForSid } from "./coach-runtime-storage";
import { clearCoachSidIfMatches } from "./coach-sid-store";

/**
 * Synchronize all client-side state after a coach session is deleted from any
 * entry point (left sidebar, collapsed flyout, side panel history, or /ai-coach).
 */
export function syncDeletedCoachSession(
  queryClient: QueryClient,
  deletedSid: string,
) {
  const normalized = deletedSid.trim();
  if (!normalized) return;

  void queryClient.removeQueries({
    queryKey: queryKeys.aiCoach.messages(normalized),
  });
  invalidateCoachSessionLists(queryClient);
  clearPendingAiOperation("COACH_SESSION", normalized);
  clearStoredSessionIntentForSid(normalized);
  handleCoachPanelSessionDeleted(normalized);
  clearCoachSidIfMatches(normalized);
}

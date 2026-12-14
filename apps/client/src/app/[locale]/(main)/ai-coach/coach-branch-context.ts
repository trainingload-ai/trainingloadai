import type { CoachBranchRequestContext } from "@/lib/ai-coach-stream";

export function getBranchContextFromSearchParams(
  searchParams: URLSearchParams,
  args: {
    intent: string;
    source: string;
    planId: string;
    pending: string;
  },
): CoachBranchRequestContext | null {
  const branchId =
    searchParams.get("branchId")?.trim() ||
    searchParams.get("branch")?.trim() ||
    "";
  const contextId = searchParams.get("contextId")?.trim() || "";
  const caseId = searchParams.get("caseId")?.trim() || "";
  const date = searchParams.get("date")?.trim() || "";
  const workoutId = searchParams.get("workoutId")?.trim() || "";

  if (branchId) return { branchId, ...(caseId ? { caseId } : {}) };
  // Under the single-primary-plan model, ordinary chat entries no longer open
  // implicit CoachBranches from planId/contextId. Only explicit caseId (e.g.
  // Athlete State Case HIGH_CONCERN safety mode) is preserved as request context.
  if (!caseId) return null;

  return {
    caseId,
    openReason:
      searchParams.get("openReason")?.trim() || args.intent || "coach_seed",
    sourceNode: {
      page: args.source,
      ...(args.intent ? { intent: args.intent } : {}),
      ...(args.planId ? { planId: args.planId } : {}),
      ...(contextId ? { contextId } : {}),
      ...(date ? { date } : {}),
      ...(workoutId ? { workoutId } : {}),
      ...(args.pending ? { pending: args.pending } : {}),
    },
  };
}

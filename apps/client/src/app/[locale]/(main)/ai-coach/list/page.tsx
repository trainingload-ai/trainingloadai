import { Suspense } from "react";
import { Loading03Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { CoachReviewSessionsListPage } from "../coach-review-sessions-list-page";

function ListFallback() {
  return (
    <div className="flex min-h-[50vh] flex-1 items-center justify-center text-muted-foreground">
      <HugeIcon icon={Loading03Icon} className="h-7 w-7 animate-spin" aria-hidden />
    </div>
  );
}

/**
 * Full AI Coach conversation history route (`/ai-coach/list`).
 * Legacy review filter query parameters (`?type=...`, `?kind=...`) are ignored gracefully.
 */
export default function CoachReviewListRoutePage() {
  return (
    <Suspense fallback={<ListFallback />}>
      <CoachReviewSessionsListPage />
    </Suspense>
  );
}

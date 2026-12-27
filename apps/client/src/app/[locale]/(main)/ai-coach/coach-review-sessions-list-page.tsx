"use client";

import { Loading03Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useRouter } from "@/i18n/navigation";
import { useViewerSession } from "@/public-demo/use-viewer-session";
import { useAiDataConsent } from "@/api/ai-data-consent";
import { useIsAiDataConsentRequired } from "@/api/runtime-capabilities";
import { AiDataConsentPrompt } from "@/components/ai-consent/AiDataConsentPrompt";
import { CoachHistoryFullPage } from "./coach-history-full-page";

/**
 * Legacy `/ai-coach/list` route (previously filtered by `?type=day|week|month` or `?kind=weekly|monthly`).
 * Gracefully ignores review filter query parameters and renders the unified AI Coach history list.
 */
export function CoachReviewSessionsListPage() {
  const router = useRouter();
  const { data: authSession } = useViewerSession();
  const hasUser = Boolean(authSession?.user?.id);
  const consentRequired = useIsAiDataConsentRequired();
  const consent = useAiDataConsent({ enabled: hasUser && consentRequired });
  const hasAiDataConsent = !consentRequired || consent.data?.granted === true;

  if (hasUser && consentRequired && consent.isLoading) {
    return (
      <div className="flex min-h-[40vh] flex-1 items-center justify-center text-muted-foreground">
        <HugeIcon icon={Loading03Icon} className="h-7 w-7 animate-spin" aria-hidden />
      </div>
    );
  }

  if (hasUser && consentRequired && !hasAiDataConsent) {
    return (
      <div className="grid min-h-[40vh] place-items-center p-4">
        <AiDataConsentPrompt source="COACH" className="w-full max-w-lg" />
      </div>
    );
  }

  return (
    <CoachHistoryFullPage
      onBack={() => router.push("/ai-coach")}
    />
  );
}

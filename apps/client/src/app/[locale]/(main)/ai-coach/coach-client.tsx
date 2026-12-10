"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MessagesSquare, SquarePen } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import { MobileTopBarAction } from "@/components/mobile-app/components/MobileTopBar";
import { useMobileNavigation } from "@/components/mobile-app/components/MobileNavigationProvider";
import { MobileSidePageTrigger } from "@/components/mobile-app/components/MobileSidePageTrigger";
import { useMobileEdgeSwipe } from "@/components/mobile-app/hooks/use-mobile-edge-swipe";
import { useAiDataConsent } from "@/api/ai-data-consent";
import { AiDataConsentPrompt } from "@/components/ai-consent/AiDataConsentPrompt";
import {
  useCoachPanel,
  type PendingCoachRouteHandoff,
} from "@/components/coach-panel/CoachPanelProvider";
import { cn } from "@/lib/utils";
import { CoachHistoryMobileSheet } from "./coach-history-panel";
import { CoachHistoryFullPage } from "./coach-history-full-page";
import { useCoachPageState } from "./use-coach-page-state";
import { useCoachSid } from "./use-coach-sid";
import { coachRuntimeInstanceKey } from "./coach-runtime-instance-key";
import { resolveCoachRuntimeMount } from "./coach-runtime-mount";
import { CoachThreadLoading } from "./coach-thread";
import { CoachRuntimeProvider } from "./coach-runtime-provider";

export function AiCoachClient() {
  const t = useTranslations("AiCoachPage");
  const th = useTranslations("AiCoachPage.history");
  const { applySid } = useCoachSid();
  const coachPanel = useCoachPanel();
  const [activeRouteHandoff, setActiveRouteHandoff] = useState<
    PendingCoachRouteHandoff | undefined
  >(undefined);
  const appliedHandoffKeyRef = useRef<string | null>(null);
  const effectiveRouteHandoff =
    coachPanel.pendingRouteHandoff ?? activeRouteHandoff;
  const consent = useAiDataConsent();
  const hasAiDataConsent = consent.data?.granted === true;
  const coach = useCoachPageState(
    !consent.isLoading && hasAiDataConsent,
    effectiveRouteHandoff?.sid,
  );
  const internallyPersistedSidRef = useRef<string | null>(null);
  const mountedRuntimeSidRef = useRef(coach.sid);
  const runtimeGenerationRef = useRef(0);
  const runtimeMount = resolveCoachRuntimeMount(
    {
      mountedSid: mountedRuntimeSidRef.current,
      internallyPersistedSid: internallyPersistedSidRef.current,
      generation: runtimeGenerationRef.current,
    },
    coach.sid,
  );
  mountedRuntimeSidRef.current = runtimeMount.mountedSid;
  internallyPersistedSidRef.current = runtimeMount.internallyPersistedSid;
  runtimeGenerationRef.current = runtimeMount.generation;
  const { preservesAllocatedRuntime } = runtimeMount;

  const {
    clearPendingRouteHandoff,
    pendingRouteHandoff,
  } = coachPanel;
  const {
    closeFullHistory,
    handleSessionDeleted,
    historySheetOpen,
    selectSession,
    setHistorySheetOpen,
    showAllHistory,
    startNewConversation,
  } = coach;

  useEffect(() => {
    if (!pendingRouteHandoff) return;
    setActiveRouteHandoff(pendingRouteHandoff);
    clearPendingRouteHandoff(pendingRouteHandoff.entry.key);
    if (historySheetOpen) {
      setHistorySheetOpen(false);
    }
    if (showAllHistory) {
      closeFullHistory();
    }
  }, [
    clearPendingRouteHandoff,
    closeFullHistory,
    historySheetOpen,
    pendingRouteHandoff,
    setHistorySheetOpen,
    showAllHistory,
  ]);

  useEffect(() => {
    if (!activeRouteHandoff?.sid || showAllHistory) return;
    if (appliedHandoffKeyRef.current === activeRouteHandoff.entry.key) return;
    appliedHandoffKeyRef.current = activeRouteHandoff.entry.key;
    applySid(activeRouteHandoff.sid);
  }, [activeRouteHandoff, applySid, showAllHistory]);

  const handleSelectSession = useCallback(
    (nextSid: string) => {
      setActiveRouteHandoff(undefined);
      selectSession(nextSid);
    },
    [selectSession],
  );

  const handleStartNewConversation = useCallback(() => {
    setActiveRouteHandoff(undefined);
    startNewConversation();
  }, [startNewConversation]);

  const handleDeletedSession = useCallback(
    (deletedSid: string) => {
      if (deletedSid === coach.sid) {
        setActiveRouteHandoff(undefined);
      }
      handleSessionDeleted(deletedSid);
    },
    [coach.sid, handleSessionDeleted],
  );

  const persistActiveRuntimeSid = useCallback(
    (nextSid: string) => {
      // The running chat already owns this client-allocated sid. Updating the
      // URL must not replace that runtime at the end of its first response.
      internallyPersistedSidRef.current = nextSid;
      applySid(nextSid);
    },
    [applySid],
  );
  useSetPageTitle(t("pageTitle"));
  useMobileEdgeSwipe(
    () => setHistorySheetOpen(true),
    !historySheetOpen,
  );
  useMobileNavigation({
    leading: (
      <MobileSidePageTrigger
        onToggle={() => setHistorySheetOpen((current) => !current)}
        openLabel={th("openSheet")}
      >
        <MessagesSquare aria-hidden="true" />
      </MobileSidePageTrigger>
    ),
    trailing: (
      <MobileTopBarAction
        edge="trailing"
        aria-label={t("actions.newChat")}
        onClick={handleStartNewConversation}
      >
        <SquarePen />
      </MobileTopBarAction>
    ),
  });

  const waitingForHandoffSid = Boolean(
    effectiveRouteHandoff?.sid && coach.sid !== effectiveRouteHandoff.sid,
  );
  const canAutoSendEntry =
    !consent.isLoading && hasAiDataConsent && !waitingForHandoffSid;

  return (
    <div
      className={cn(
        "flex h-full min-h-0 flex-1 overflow-hidden bg-background text-foreground",
        "pc:pt-0",
      )}
    >
      {hasAiDataConsent ? (
        <CoachHistoryMobileSheet
          open={historySheetOpen}
          onOpenChange={setHistorySheetOpen}
          activeSid={coach.sid}
          onSelectSession={handleSelectSession}
        />
      ) : null}
      {!consent.isLoading && !hasAiDataConsent ? (
        <div className="grid min-w-0 flex-1 place-items-center p-4">
          <AiDataConsentPrompt source="COACH" className="w-full max-w-lg" />
        </div>
      ) : showAllHistory ? (
        <CoachHistoryFullPage
          embedded
          activeSid={coach.sid}
          onBack={closeFullHistory}
          onPickSession={handleSelectSession}
          onSessionDeleted={handleDeletedSession}
        />
      ) : (coach.isLoading && !preservesAllocatedRuntime) ||
        waitingForHandoffSid ? (
        <CoachThreadLoading />
      ) : (
        <CoachRuntimeProvider
          key={`${coachRuntimeInstanceKey(mountedRuntimeSidRef.current, coach.initialMessages)}:${runtimeGenerationRef.current}`}
          sid={mountedRuntimeSidRef.current || ""}
          initialMessages={coach.initialMessages}
          persistSid={persistActiveRuntimeSid}
          entry={canAutoSendEntry ? effectiveRouteHandoff?.entry : undefined}
        />
      )}
    </div>
  );
}

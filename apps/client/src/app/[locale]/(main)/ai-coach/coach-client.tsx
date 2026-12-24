"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { BubbleChatAddIcon, HistoryIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import { MobileTopBarAction } from "@/components/mobile-app/components/MobileTopBar";
import { useMobileNavigation } from "@/components/mobile-app/components/MobileNavigationProvider";
import { MobileSidePageTrigger } from "@/components/mobile-app/components/MobileSidePageTrigger";
import { useMobileEdgeSwipe } from "@/components/mobile-app/hooks/use-mobile-edge-swipe";
import { useAiDataConsent } from "@/api/ai-data-consent";
import { useIsAiDataConsentRequired } from "@/api/runtime-capabilities";
import {
  subscribeCoachSessionDeleted,
  useCoachPanel,
  type PendingCoachRouteHandoff,
} from "@/components/coach-panel/CoachPanelProvider";
import { cn } from "@/lib/utils";
import { useCoachPageState } from "./use-coach-page-state";
import { useCoachSid } from "./use-coach-sid";
import { coachRuntimeInstanceKey } from "./coach-runtime-instance-key";
import { resolveCoachRuntimeMount } from "./coach-runtime-mount";
import { CoachThreadLoading } from "./coach-thread";
import { CoachRuntimeProvider } from "./coach-runtime-provider";

const AiDataConsentPrompt = dynamic(
  () =>
    import("@/components/ai-consent/AiDataConsentPrompt").then(
      (module) => module.AiDataConsentPrompt,
    ),
  { ssr: false },
);

const CoachHistoryMobileSheet = dynamic(
  () =>
    import("./coach-history-panel").then(
      (module) => module.CoachHistoryMobileSheet,
    ),
  { ssr: false },
);

const CoachHistoryFullPage = dynamic(
  () =>
    import("./coach-history-full-page").then(
      (module) => module.CoachHistoryFullPage,
    ),
  { ssr: false },
);

const MOBILE_COACH_HEADER_ACTION_CLASS =
  "size-9 text-foreground/80 hover:text-foreground [&_svg]:size-[18px]";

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
  const consentRequired = useIsAiDataConsentRequired();
  const consent = useAiDataConsent({ enabled: consentRequired });
  const hasAiDataConsent = !consentRequired || consent.data?.granted === true;
  const consentLoading = consentRequired && consent.isLoading;
  const coach = useCoachPageState(
    !consentLoading && hasAiDataConsent,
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
      setActiveRouteHandoff((current) =>
        current?.sid === deletedSid ? undefined : current,
      );
      handleSessionDeleted(deletedSid);
    },
    [handleSessionDeleted],
  );

  useEffect(() => {
    return subscribeCoachSessionDeleted((deletedSid) => {
      handleDeletedSession(deletedSid);
    });
  }, [handleDeletedSession]);

  const handleConsumeRouteHandoff = useCallback((entryKey: string) => {
    setActiveRouteHandoff((current) =>
      current?.entry.key === entryKey ? undefined : current,
    );
  }, []);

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
        className={cn(MOBILE_COACH_HEADER_ACTION_CLASS, "ml-0")}
      >
        <HugeIcon
          icon={HistoryIcon}
          className="size-[18px]"
          aria-hidden="true"
        />
      </MobileSidePageTrigger>
    ),
    trailing: (
      <MobileTopBarAction
        edge="trailing"
        aria-label={t("actions.newChat")}
        title={t("actions.newChat")}
        onClick={handleStartNewConversation}
        className={cn(MOBILE_COACH_HEADER_ACTION_CLASS, "mr-0")}
      >
        <HugeIcon
          icon={BubbleChatAddIcon}
          className="size-[18px]"
          aria-hidden="true"
        />
      </MobileTopBarAction>
    ),
  });

  const waitingForHandoffSid = Boolean(
    effectiveRouteHandoff?.sid && coach.sid !== effectiveRouteHandoff.sid,
  );
  const canAutoSendEntry =
    !consentLoading && hasAiDataConsent && !waitingForHandoffSid;

  return (
    <div
      className={cn(
        "flex h-full min-h-0 flex-1 overflow-hidden bg-background text-foreground",
        "pc:pt-0",
      )}
    >
      {hasAiDataConsent && historySheetOpen ? (
        <CoachHistoryMobileSheet
          open={historySheetOpen}
          onOpenChange={setHistorySheetOpen}
          activeSid={coach.sid}
          onSelectSession={handleSelectSession}
        />
      ) : null}
      {consentRequired && !consentLoading && !hasAiDataConsent ? (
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
          aiConsentGranted={hasAiDataConsent}
          persistSid={persistActiveRuntimeSid}
          entry={canAutoSendEntry ? effectiveRouteHandoff?.entry : undefined}
          onConsumeEntry={handleConsumeRouteHandoff}
        />
      )}
    </div>
  );
}

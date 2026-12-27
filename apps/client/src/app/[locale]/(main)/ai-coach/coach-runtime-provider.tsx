"use client";

import { CoachCourseDetailProvider } from "@/components/coach-panel/CoachCourseChangeTarget";
import { consumeCoachSidExpandingKeepalive } from "@/components/coach-panel/coach-handoff-keepalive";

import { getRestoredPlanDecisionApply } from "@shared/plan-proposal-receipt";
import { invalidateAfterPlanMutation } from "@/lib/query-invalidation";

import dynamic from "next/dynamic";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useChat, type UseChatHelpers } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useStore } from "@/lib/store";
import { z } from "zod";
import { isCoachPlanGeneration } from "@shared/coach-plan-generation";
import {
  isCoachRunMetadata,
  isCoachRunSnapshot,
  isCoachActivity,
  isCoachInteraction,
  isCoachTextSegment,
} from "@shared/ai-coach-run-contract";
import { CoachChatProvider } from "./coach-chat-provider";
import { CoachConsentGateContext } from "./coach-consent-gate-context";
import { coachRunRequest } from "./coach-run-request";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { useViewerSession } from "@/public-demo/use-viewer-session";
import { getLoginHrefWithCallback } from "@/lib/auth-callback";
import { useRouter } from "@/i18n/navigation";
import {
  isAiDataConsentRequiredCode,
  notifyAiDataConsentRequired,
  notifyAiDataConsentRequiredFromResponse,
  subscribeToAiDataConsentRequired,
} from "@/lib/ai-data-consent-events";
import type { AiDataConsentStatus } from "@/api/ai-data-consent";
import { useIsAiDataConsentRequired } from "@/api/runtime-capabilities";
import { apiFetchErrorFromResponse } from "@/lib/api";
import { resolveCoachVisibleErrorMessage } from "./coach-visible-error";
import type { CoachUiMessage, CoachUiDataParts } from "@/lib/ai-coach-ui-parts";
import {
  aiCoachMessagesQueryKey,
  fetchCoachSessionMessages,
  invalidateCoachSessionLists,
  rebaseCoachDecision,
} from "@/api/ai-coach";
import { allocateClientCoachSid } from "./coach-sid-model";
import { CoachCourseReviewContext } from "./coach-course-review-context";
import {
  buildCoachSendMessagesRequestBody,
  type CoachBranchRequestContext,
} from "@/lib/ai-coach-stream";
import { queryKeys } from "@/lib/query-keys";
import { fetchAiOperation, type AiOperationResult } from "@/api/ai-operations";
import {
  aiOperationRequestFingerprint,
  operationIdForRequest,
  clearPendingAiOperation,
} from "@/lib/ai-operation-recovery";
import {
  reconcilePlanDecisionStates,
  serializePlanDecisionStates,
} from "./coach-plan-decision-state";
import {
  CoachRuntimeEntryStarter,
  type CoachRuntimeEntry,
} from "./coach-runtime-entry";
import { CoachSeedAutoStarter } from "./coach-seed-auto-starter";
import { CoachThread, type CoachContainerSurface } from "./coach-thread";
import { CoachConversationWorkspace } from "./coach-conversation-workspace";
import { CoachMarkdownSessionIdContext } from "./coach-markdown";
import {
  CoachComposerPrefillContext,
  CoachConversationVariantContext,
  CoachDetailHostContext,
  CoachInlineAskContext,
  CoachPendingChangesEnabledContext,
  useCoachDetailHost,
  type CoachComposerPrefillBus,
  type CoachComposerPrefillPayload,
  type CoachDetailHostContextValue,
} from "./coach-preview-panel";
import { readAiOperationFromPartData } from "./coach-operation-event";
import {
  readStoredThinkingEnabled,
  writeStoredThinkingEnabled,
} from "./coach-runtime-storage";
import { markCoachMessagesStale } from "./coach-message-cache";
import { coachRowsToUiMessages } from "./coach-rows-to-ui-messages";
import { createCoachCourseChangeRefresh } from "./coach-course-change-refresh";
import {
  COACH_RECOVERY_FOCUS_MIN_INTERVAL_MS,
  COACH_RECOVERY_MAX_POLLS,
  COACH_RECOVERY_POLL_INTERVAL_MS,
  hasRunningCoachRun,
  hasServerTranscriptChanged,
} from "./coach-runtime-recovery";
import {
  COACH_QUESTION_STALE_ERROR_CODE,
  COACH_TURN_ERROR_PART_TYPE,
} from "@shared/coach-turn-error";

const AiDataConsentDialog = dynamic(
  () =>
    import("@/components/ai-consent/AiDataConsentDialog").then(
      (module) => module.AiDataConsentDialog,
    ),
  { ssr: false },
);

export type CoachConversationRuntimeProps = {
  children?: ReactNode;
  threadContainer?: HTMLElement | null;
  sid: string;
  initialMessages: CoachUiMessage[];
  variant?: "page" | "embedded";
  containerSurface?: CoachContainerSurface;
  pendingChangesEnabled?: boolean;
  aiConsentGranted?: boolean;
  persistSid?: (sid: string) => void;
  enableUrlSeed?: boolean;
  entry?: CoachRuntimeEntry;
  onConsumeEntry?: (entryKey: string) => void;
  onPlanApplied?: (decisionId: string) => void;
  onTurnFinished?: () => void;
  onRunningChange?: (running: boolean) => void;
  prepareOutgoingUserMessage?: (
    message: CoachUiMessage,
    messages: CoachUiMessage[],
    trigger: "submit-message" | "regenerate-message",
  ) => CoachUiMessage;
};

export function CoachRuntimeProvider({
  children,
  threadContainer,
  sid,
  initialMessages,
  variant = "page",
  containerSurface = "background",
  pendingChangesEnabled = true,
  aiConsentGranted,
  persistSid,
  enableUrlSeed = true,
  entry,
  onConsumeEntry,
  onPlanApplied,
  onTurnFinished,
  onRunningChange,
  prepareOutgoingUserMessage,
}: CoachConversationRuntimeProps) {
  const locale = useLocale();
  const t = useTranslations("AiCoachPage");
  const operationErrorT = useTranslations("AiOperationErrors");
  const turnErrorT = useTranslations("CoachTurnErrors");
  const courseChangeT = useTranslations("CalendarMove.workingDraft");
  const router = useRouter();
  const queryClient = useQueryClient();
  const courseChangeRefresh = useMemo(
    () => createCoachCourseChangeRefresh(queryClient),
    [queryClient],
  );
  useEffect(() => () => courseChangeRefresh.cancel(), [courseChangeRefresh]);
  const { data: session } = useViewerSession();
  const publicDemo = usePublicDemo();
  const [creatingSession, setCreatingSession] = useState(false);
  const [thinkingEnabled, setThinkingEnabled] = useState(false);
  const [turnError, setTurnError] = useState<string | null>(null);
  const [consentDialogOpen, setConsentDialogOpen] = useState(false);
  const [consentOverride, setConsentOverride] = useState<boolean | null>(null);
  const consentOverrideRef = useRef<boolean | null>(null);
  const aiConsentGrantedRef = useRef<boolean | undefined>(aiConsentGranted);
  aiConsentGrantedRef.current = aiConsentGranted;
  const pendingConsentActionRef = useRef<(() => void) | null>(null);
  const pendingConsentCancelRef = useRef<(() => void) | null>(null);
  const consentPromptedEntryKeyRef = useRef<string | null>(null);
  const consentErrorTurnRef = useRef(false);
  const consentFallbackHandledRef = useRef(false);
  const lastOutgoingUserMessageRef = useRef<CoachUiMessage | null>(null);
  const turnSessionListRefreshedRef = useRef(false);
  const sidRef = useRef(sid);
  const sidOverrideRef = useRef<string | null>(null);
  const pendingApplySidRef = useRef<string | null>(null);
  const persistSidRef = useRef(persistSid);
  const prepareOutgoingUserMessageRef = useRef(prepareOutgoingUserMessage);
  const sessionUserIdRef = useRef<string | undefined>(session?.user?.id);
  const thinkingEnabledRef = useRef(thinkingEnabled);
  const intentOverrideRef = useRef<string | null>(null);
  const branchContextRef = useRef<CoachBranchRequestContext | null>(null);
  const operationPollAbortRef = useRef<AbortController | null>(null);
  const activeTurnOperationRef = useRef<{
    operationId: string;
    sessionSid: string;
  } | null>(null);
  const lastStreamOperationRef = useRef<AiOperationResult | null>(null);
  // The server streamed an inline failure part for the current turn; the card
  // in the transcript is the error state, so skip the banner and toast.
  const inlineTurnErrorRef = useRef(false);
  const staleQuestionRef = useRef(false);
  const historyRefreshRef = useRef<AbortController | null>(null);
  const recoveryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastFocusSyncAtRef = useRef(0);
  const chatRef = useRef<UseChatHelpers<CoachUiMessage> | null>(null);
  const mountedRef = useRef(false);
  const entryRef = useRef(entry);
  const dispatchedEntriesRef = useRef(new Map<string, CoachRuntimeEntry>());
  const onConsumeEntryRef = useRef(onConsumeEntry);
  const onPlanAppliedRef = useRef(onPlanApplied);
  const onTurnFinishedRef = useRef(onTurnFinished);
  const onRunningChangeRef = useRef(onRunningChange);
  onTurnFinishedRef.current = onTurnFinished;
  onRunningChangeRef.current = onRunningChange;
  entryRef.current = entry;
  onConsumeEntryRef.current = onConsumeEntry;
  onPlanAppliedRef.current = onPlanApplied;

  persistSidRef.current = persistSid;
  prepareOutgoingUserMessageRef.current = prepareOutgoingUserMessage;

  const consentRequired = useIsAiDataConsentRequired();

  useEffect(() => {
    consentOverrideRef.current = null;
    setConsentOverride(null);
  }, [aiConsentGranted, consentRequired]);

  useEffect(
    () =>
      subscribeToAiDataConsentRequired(() => {
        if (!consentRequired) return;
        consentOverrideRef.current = true;
        setConsentOverride(true);
      }),
    [consentRequired],
  );

  const isConsentBlockedNow = useCallback(() => {
    if (!consentRequired) return false;
    if (consentOverrideRef.current !== null) {
      return consentOverrideRef.current;
    }
    if (aiConsentGrantedRef.current === false) return true;
    if (aiConsentGrantedRef.current === true) return false;
    const cached = queryClient.getQueryData<AiDataConsentStatus>(
      queryKeys.ai.dataConsent(),
    );
    return cached !== undefined && cached.granted === false;
  }, [consentRequired, queryClient]);

  const aiConsentBlocked = !consentRequired
    ? false
    : consentOverride !== null
      ? consentOverride
      : aiConsentGranted === false;

  const requestAiDataConsent = useCallback(
    (resume?: () => void, onCancel?: () => void) => {
      if (!consentRequired) {
        resume?.();
        return;
      }
      pendingConsentActionRef.current = resume ?? null;
      pendingConsentCancelRef.current = onCancel ?? null;
      setConsentDialogOpen(true);
    },
    [consentRequired],
  );

  const requestConsentIfNeeded = useCallback(
    (resume?: () => void) => {
      if (!isConsentBlockedNow()) return false;
      requestAiDataConsent(resume);
      return true;
    },
    [isConsentBlockedNow, requestAiDataConsent],
  );

  const handleBeforeChatSend = useCallback(
    (resume: () => void) => !requestConsentIfNeeded(resume),
    [requestConsentIfNeeded],
  );

  const stripFailedConsentTurn = useCallback(() => {
    const failedUserId = lastOutgoingUserMessageRef.current?.id;
    chatRef.current?.setMessages((current) => {
      if (failedUserId) {
        const index = current.findIndex((msg) => msg.id === failedUserId);
        if (index !== -1) {
          return current.slice(0, index);
        }
      }
      if (
        current.length >= 2 &&
        current[current.length - 1]?.role === "assistant" &&
        current[current.length - 2]?.role === "user"
      ) {
        return current.slice(0, -2);
      }
      if (
        current.length >= 1 &&
        current[current.length - 1]?.role === "assistant" &&
        current[current.length - 1]?.parts.some(
          (part) =>
            part.type === COACH_TURN_ERROR_PART_TYPE &&
            (isAiDataConsentRequiredCode(part.data.code) ||
              isAiDataConsentRequiredCode(part.data.message)),
        )
      ) {
        return current.slice(0, -1);
      }
      if (current.length >= 1 && current[current.length - 1]?.role === "user") {
        return current.slice(0, -1);
      }
      return current;
    });
  }, []);

  const handleConsentErrorFallback = useCallback(() => {
    consentOverrideRef.current = true;
    setConsentOverride(true);
    setTurnError(null);
    stripFailedConsentTurn();
    if (consentFallbackHandledRef.current) return;
    consentFallbackHandledRef.current = true;
    const failedUserMessage = lastOutgoingUserMessageRef.current;
    const resumeSend = failedUserMessage
      ? () => {
          void chatRef.current?.sendMessage({
            role: "user",
            parts: failedUserMessage.parts,
          });
        }
      : undefined;
    requestAiDataConsent(resumeSend);
  }, [requestAiDataConsent, stripFailedConsentTurn]);

  useEffect(() => {
    sidRef.current = sid;
  }, [sid]);

  useEffect(() => {
    sessionUserIdRef.current = session?.user?.id;
  }, [session?.user?.id]);

  useEffect(() => {
    thinkingEnabledRef.current = thinkingEnabled;
  }, [thinkingEnabled]);

  const cancelHistorySync = useCallback(() => {
    historyRefreshRef.current?.abort();
    historyRefreshRef.current = null;
    if (recoveryTimerRef.current) {
      clearTimeout(recoveryTimerRef.current);
      recoveryTimerRef.current = null;
    }
  }, []);

  const syncFromServer = useCallback(
    (
      targetSid: string,
      options?: {
        pollWhileRunning?: boolean;
        forceSync?: boolean;
        attempt?: number;
      },
    ) => {
      if (!targetSid || !mountedRef.current || sidRef.current !== targetSid) {
        return;
      }
      const chatStatus = chatRef.current?.status;
      if (
        !options?.forceSync &&
        (chatStatus === "submitted" || chatStatus === "streaming")
      ) {
        return;
      }
      cancelHistorySync();
      const controller = new AbortController();
      historyRefreshRef.current = controller;
      const attempt = options?.attempt ?? 0;

      void fetchCoachSessionMessages(targetSid, controller.signal)
        .then((rows) => {
          if (
            controller.signal.aborted ||
            !mountedRef.current ||
            sidRef.current !== targetSid
          ) {
            return;
          }
          const nextMessages = coachRowsToUiMessages(rows);
          queryClient.setQueryData(aiCoachMessagesQueryKey(targetSid), rows);
          const currentMessages = chatRef.current?.messages ?? [];
          const changed = hasServerTranscriptChanged(
            currentMessages,
            nextMessages,
          );
          if (options?.forceSync || changed) {
            chatRef.current?.setMessages(nextMessages);
          }
          const stillRunning = hasRunningCoachRun(nextMessages);
          if (
            options?.pollWhileRunning &&
            stillRunning &&
            attempt < COACH_RECOVERY_MAX_POLLS
          ) {
            recoveryTimerRef.current = setTimeout(() => {
              recoveryTimerRef.current = null;
              syncFromServer(targetSid, {
                pollWhileRunning: true,
                forceSync: true,
                attempt: attempt + 1,
              });
            }, COACH_RECOVERY_POLL_INTERVAL_MS);
          } else if (!stillRunning && changed) {
            invalidateCoachSessionLists(queryClient);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            void markCoachMessagesStale(queryClient, targetSid);
          }
        });
    },
    [cancelHistorySync, queryClient],
  );

  const settleAiOperation = useCallback(
    (
      operation: AiOperationResult,
      fallbackOperationId: string,
      targetSid: string,
    ) => {
      if (
        operation.status !== "COMPLETED" &&
        operation.status !== "FAILED" &&
        operation.status !== "ABANDONED"
      ) {
        return false;
      }
      operationPollAbortRef.current?.abort();
      operationPollAbortRef.current = null;
      const currentOperationId = operation.operationId || fallbackOperationId;
      if (targetSid) {
        clearPendingAiOperation(
          "COACH_SESSION",
          targetSid,
          currentOperationId,
        );
        void markCoachMessagesStale(queryClient, targetSid);
      }
      return true;
    },
    [queryClient],
  );

  const pollPendingStreamOperation = useCallback(() => {
    const pending = lastStreamOperationRef.current;
    const turnOp = activeTurnOperationRef.current;
    lastStreamOperationRef.current = null;
    if (
      !pending ||
      (pending.status !== "STARTED" && pending.status !== "RUNNING")
    ) {
      return;
    }
    const currentOperationId =
      pending.operationId || turnOp?.operationId || "";
    const targetSid = turnOp?.sessionSid || sidRef.current;
    if (!currentOperationId) return;

    operationPollAbortRef.current?.abort();
    const pollController = new AbortController();
    operationPollAbortRef.current = pollController;
    void (async () => {
      let operation: AiOperationResult = pending;
      while (!pollController.signal.aborted) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 1_500);
          const onAbort = () => {
            clearTimeout(timer);
            resolve();
          };
          pollController.signal.addEventListener("abort", onAbort, {
            once: true,
          });
        });
        if (pollController.signal.aborted) return;
        try {
          operation = await fetchAiOperation(
            currentOperationId,
            pollController.signal,
          );
        } catch {
          continue;
        }
        if (
          operation.status === "STARTED" ||
          operation.status === "RUNNING"
        ) {
          continue;
        }
        break;
      }
      if (pollController.signal.aborted) return;
      settleAiOperation(operation, currentOperationId, targetSid);
    })();
  }, [settleAiOperation]);

  useEffect(
    () => () => {
      operationPollAbortRef.current?.abort();
      operationPollAbortRef.current = null;
      cancelHistorySync();
    },
    [cancelHistorySync],
  );

  useEffect(() => {
    const storedThinkingEnabled = readStoredThinkingEnabled();
    thinkingEnabledRef.current = storedThinkingEnabled;
    setThinkingEnabled(storedThinkingEnabled);
  }, []);

  const updateThinkingEnabled = useCallback((enabled: boolean) => {
    // Keep the ref in sync immediately: a retry may build its request in the
    // same tick, before the effect above runs.
    thinkingEnabledRef.current = enabled;
    setThinkingEnabled(enabled);
    writeStoredThinkingEnabled(enabled);
  }, []);

  const prepareTurnRetry = useCallback(
    (options?: { thinkingEnabled?: boolean }) => {
      const currentSid = sidRef.current;
      // The failed action is terminal on the server; a retry must not reuse
      // its idempotency key (it would replay the failure instead of running).
      if (currentSid) clearPendingAiOperation("COACH_SESSION", currentSid);
      setTurnError(null);
      if (typeof options?.thinkingEnabled === "boolean") {
        updateThinkingEnabled(options.thinkingEnabled);
      }
    },
    [updateThinkingEnabled],
  );

  const rememberPendingSid = useCallback((nextSid: string) => {
    if (!persistSidRef.current) return;
    pendingApplySidRef.current = nextSid;
  }, []);

  const ensureSessionForSend = useCallback(async () => {
    const current = sidOverrideRef.current || sidRef.current;
    // An existing conversation is already represented by the current URL and
    // mounted runtime. Re-applying the same sid after every response performs
    // a same-route navigation that can recreate the runtime and discard the
    // assistant message that just arrived over SSE.
    if (current) return current;
    if (!sessionUserIdRef.current) {
      return "";
    }

    setCreatingSession(true);
    try {
      // 先只在客户端分配 sid；会话行由首条用户消息 upsert。
      // 若先 POST 空壳，模型/积分失败会留下 title 为空、nextSequence=1 的孤儿会话。
      const nextSid = allocateClientCoachSid();
      sidOverrideRef.current = nextSid;
      sidRef.current = nextSid;
      rememberPendingSid(nextSid);
      return nextSid;
    } finally {
      setCreatingSession(false);
    }
  }, [rememberPendingSid]);

  const transport = useMemo(() => {
    return new DefaultChatTransport<CoachUiMessage>({
      api: "/api/ai-coach-v2",
      credentials: "include",
      prepareSendMessagesRequest: ({
        id,
        messages,
        trigger,
        messageId,
        body,
      }) => {
        const typedMessages = messages as CoachUiMessage[];
        const last = typedMessages[typedMessages.length - 1];
        const preparedLast =
          last && prepareOutgoingUserMessageRef.current
            ? prepareOutgoingUserMessageRef.current(
                last,
                typedMessages,
                trigger,
              )
            : last;
        const requestMessages =
          last && preparedLast && preparedLast !== last
            ? [...typedMessages.slice(0, -1), preparedLast]
            : typedMessages;
        return {
          body: buildCoachSendMessagesRequestBody({
            id,
            messages: requestMessages,
            trigger,
            messageId,
            body: { ...body, ...coachRunRequest(typedMessages, body) },
          }),
        };
      },
      fetch: async (input, init) => {
        cancelHistorySync();
        staleQuestionRef.current = false;
        consentErrorTurnRef.current = false;
        consentFallbackHandledRef.current = false;
        turnSessionListRefreshedRef.current = false;
        setTurnError(null);
        inlineTurnErrorRef.current = false;
        const activeSid = await ensureSessionForSend();
        if (!activeSid) {
          return new Response("Unauthorized", { status: 401 });
        }
        await useStore.getState().loadSettings({ throwOnError: true });
        const url = new URL(
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url,
          window.location.origin,
        );
        url.searchParams.set("lang", locale);
        const sessionSid = sidRef.current || activeSid;
        url.searchParams.set("sid", sessionSid);
        const headers = new Headers(init?.headers);
        let requestBody: Record<string, unknown> | null = null;
        if (init?.body && typeof init.body === "string") {
          try {
            requestBody = JSON.parse(init.body) as Record<string, unknown>;
          } catch {
            // Keep the original chat request body if it is not JSON.
          }
        }
        const outgoingMessage = requestBody?.message as
          | { id?: string }
          | undefined;
        const outgoingMessageId = outgoingMessage?.id;
        const currentMessages = chatRef.current?.messages ?? [];
        const matchedOutgoingUser =
          (outgoingMessageId
            ? currentMessages.find(
                (msg) => msg.id === outgoingMessageId && msg.role === "user",
              )
            : undefined) ??
          currentMessages.findLast((msg) => msg.role === "user") ??
          null;
        lastOutgoingUserMessageRef.current =
          matchedOutgoingUser && matchedOutgoingUser.parts.length > 0
            ? matchedOutgoingUser
            : null;
        const matchedEntry =
          (outgoingMessageId
            ? dispatchedEntriesRef.current.get(outgoingMessageId)
            : undefined) ??
          (entryRef.current &&
          outgoingMessageId === entryRef.current.firstMessage.id
            ? entryRef.current
            : undefined);
        const intentOverride =
          intentOverrideRef.current?.trim() ||
          matchedEntry?.intent?.trim() ||
          "";
        const persistentEntryBranchContext:
          | CoachBranchRequestContext
          | undefined =
          entryRef.current?.branchContext?.branchId ||
          entryRef.current?.branchContext?.caseId
            ? {
                ...(entryRef.current.branchContext.branchId
                  ? { branchId: entryRef.current.branchContext.branchId }
                  : {}),
                ...(entryRef.current.branchContext.caseId
                  ? { caseId: entryRef.current.branchContext.caseId }
                  : {}),
              }
            : undefined;
        const branchContext =
          branchContextRef.current ??
          matchedEntry?.branchContext ??
          persistentEntryBranchContext;
        if (intentOverride) {
          url.searchParams.set("intent", intentOverride);
        }
        if (branchContext?.branchId) {
          url.searchParams.set("branchId", branchContext.branchId);
        } else {
          if (branchContext?.contextId) {
            url.searchParams.set("contextId", branchContext.contextId);
          }
          if (branchContext?.planId) {
            url.searchParams.set("planId", branchContext.planId);
          }
          if (branchContext?.openReason) {
            url.searchParams.set("openReason", branchContext.openReason);
          }
        }
        url.searchParams.set(
          "purpose",
          thinkingEnabledRef.current ? "REASONING" : "DEFAULT",
        );
        const requestedPurpose = thinkingEnabledRef.current
          ? "REASONING"
          : "DEFAULT";
        if (requestBody && branchContext?.sourceNode !== undefined) {
          requestBody.sourceNode = branchContext.sourceNode;
        }
        if (requestBody && branchContext?.caseId) {
          requestBody.caseId = branchContext.caseId;
        }
        const requestFingerprint = aiOperationRequestFingerprint({
          sid: sessionSid,
          purpose: requestedPurpose,
          trigger: requestBody?.trigger,
          messageId: requestBody?.messageId,
          message: requestBody?.message,
          runCommand: requestBody?.runCommand,
          branchId: branchContext?.branchId ?? null,
          contextId: branchContext?.contextId ?? null,
          planId: branchContext?.planId ?? null,
          caseId: branchContext?.caseId ?? null,
        });
        const entryOperationId = matchedEntry
          ? `coach-entry:${matchedEntry.key}`
          : null;
        const operationId =
          entryOperationId ??
          operationIdForRequest({
            kind: "COACH_SESSION",
            entityId: sessionSid,
            requestFingerprint,
          });
        headers.set("Idempotency-Key", operationId);
        if (requestBody) requestBody.operationId = operationId;
        init = {
          ...init,
          headers,
          ...(requestBody ? { body: JSON.stringify(requestBody) } : {}),
        };
        operationPollAbortRef.current?.abort();
        operationPollAbortRef.current = null;
        activeTurnOperationRef.current = { operationId, sessionSid };
        lastStreamOperationRef.current = null;
        try {
          const response = await fetch(url, init);
          if (!response.ok) {
            const consentRequired =
              await notifyAiDataConsentRequiredFromResponse(response);
            if (consentRequired) {
              consentErrorTurnRef.current = true;
              return new Response("AI_DATA_CONSENT_REQUIRED", {
                status: 403,
                statusText: response.statusText,
                headers: { "content-type": "text/plain; charset=utf-8" },
              });
            }
            try {
              const apiError = await apiFetchErrorFromResponse(
                response.clone(),
                true,
              );
              if (isAiDataConsentRequiredCode(apiError.errorCode)) {
                consentErrorTurnRef.current = true;
                return new Response("AI_DATA_CONSENT_REQUIRED", {
                  status: response.status,
                  statusText: response.statusText,
                  headers: { "content-type": "text/plain; charset=utf-8" },
                });
              }
              if (apiError.errorCode) {
                return new Response(apiError.errorCode, {
                  status: response.status,
                  statusText: response.statusText,
                  headers: { "content-type": "text/plain; charset=utf-8" },
                });
              }
            } catch {
              // Let the assistant runtime handle the original response.
            }
          }
          return response;
        } finally {
          if (outgoingMessageId) {
            dispatchedEntriesRef.current.delete(outgoingMessageId);
          }
          sidOverrideRef.current = null;
          intentOverrideRef.current = null;
          branchContextRef.current = null;
        }
      },
    });
  }, [cancelHistorySync, ensureSessionForSend, locale, queryClient, t]);

  const chatId = useRef(sid || "__new__");
  const runtime = useChat<CoachUiMessage>({
    id: chatId.current,
    messages: initialMessages,
    transport,
    messageMetadataSchema: z.custom(isCoachRunMetadata).optional(),
    dataPartSchemas: {
      "coach-plan-generation": z.custom(isCoachPlanGeneration),
      "coach-run": z.custom(isCoachRunSnapshot),
      "coach-activity": z.custom(isCoachActivity),
      "coach-interaction": z.custom(isCoachInteraction),
      "coach-text-segment": z.custom(isCoachTextSegment),
      // Existing business cards retain their domain-specific input validators.
      "coach-tool": z.custom<CoachUiDataParts["coach-tool"]>(),
      "coach-user-tool-result":
        z.custom<CoachUiDataParts["coach-user-tool-result"]>(),
      "coach-status": z.custom<CoachUiDataParts["coach-status"]>(),
      "coach-tool-progress":
        z.custom<CoachUiDataParts["coach-tool-progress"]>(),
      "coach-context-window":
        z.custom<CoachUiDataParts["coach-context-window"]>(),
      "coach-branch-opened":
        z.custom<CoachUiDataParts["coach-branch-opened"]>(),
      "coach-turn-error": z.custom<CoachUiDataParts["coach-turn-error"]>(),
      "coach-operation": z.custom<CoachUiDataParts["coach-operation"]>(),
    },
    onData: (part) => {
      if (part.type === COACH_TURN_ERROR_PART_TYPE) {
        if (
          isAiDataConsentRequiredCode(part.data.code) ||
          isAiDataConsentRequiredCode(part.data.message)
        ) {
          consentErrorTurnRef.current = true;
          notifyAiDataConsentRequired("AI_DATA_CONSENT_REQUIRED");
          if (mountedRef.current) {
            handleConsentErrorFallback();
          }
          return;
        }
        inlineTurnErrorRef.current = true;
        if (part.data.code === COACH_QUESTION_STALE_ERROR_CODE) {
          staleQuestionRef.current = true;
          setTurnError(turnErrorT("questionStale"));
        } else if (
          mountedRef.current &&
          (part.data.code === "AI_ACCESS_REQUIRED" ||
            part.data.code === "AI_OPERATION_IN_PROGRESS" ||
            part.data.code === "AI_OPERATION_COMPLETION_PENDING")
        ) {
          const visibleError = resolveCoachVisibleErrorMessage(
            new Error(part.data.code),
            {
              operation: operationErrorT,
              turn: turnErrorT,
              transcript: (key) => t(`transcript.${key}`),
            },
          );
          toast.error(visibleError);
        }
        const currentSid = sidRef.current;
        if (currentSid) clearPendingAiOperation("COACH_SESSION", currentSid);
        return;
      }
      if (mountedRef.current) {
        courseChangeRefresh.receive(part);
        if (!turnSessionListRefreshedRef.current) {
          turnSessionListRefreshedRef.current = true;
          invalidateCoachSessionLists(queryClient);
        }
      }
      if (part.type === "data-coach-operation") {
        const operation = readAiOperationFromPartData(part.data);
        if (!operation) return;
        lastStreamOperationRef.current = operation;
        const turnOp = activeTurnOperationRef.current;
        settleAiOperation(
          operation,
          turnOp?.operationId ?? "",
          turnOp?.sessionSid || sidRef.current,
        );
      }
    },
    onError: (err) => {
      if (!mountedRef.current) return;
      if (
        consentErrorTurnRef.current ||
        isAiDataConsentRequiredCode(err.message)
      ) {
        consentErrorTurnRef.current = true;
        notifyAiDataConsentRequired("AI_DATA_CONSENT_REQUIRED");
        pendingApplySidRef.current = null;
        handleConsentErrorFallback();
        return;
      }
      pollPendingStreamOperation();
      const pendingSid = pendingApplySidRef.current;
      pendingApplySidRef.current = null;
      if (pendingSid) {
        // USER 已在准入前落库；失败后仍粘同一 sid，便于刷新/重试恢复「你好」。
        persistSidRef.current?.(pendingSid);
        void queryClient.invalidateQueries({
          queryKey: aiCoachMessagesQueryKey(pendingSid),
        });
        invalidateCoachSessionLists(queryClient);
      } else if (
        sidRef.current &&
        err.name !== "AbortError" &&
        err.message !== "Unauthorized"
      ) {
        invalidateCoachSessionLists(queryClient);
      }
      if (err.name === "AbortError") return;
      if (err.message === "Unauthorized") {
        router.push(getLoginHrefWithCallback());
        return;
      }
      if (inlineTurnErrorRef.current) {
        inlineTurnErrorRef.current = false;
        return;
      }
      const visibleError = resolveCoachVisibleErrorMessage(err, {
        operation: operationErrorT,
        turn: turnErrorT,
        transcript: (key) => t(`transcript.${key}`),
      });
      setTurnError(visibleError);
      toast.error(visibleError);
    },
    onFinish: ({ message, isAbort, isDisconnect, isError }) => {
      const staleQuestion = staleQuestionRef.current;
      staleQuestionRef.current = false;
      if (!mountedRef.current) {
        pendingApplySidRef.current = null;
        consentErrorTurnRef.current = false;
        const detachedSid = sidRef.current;
        if (detachedSid) {
          void queryClient.invalidateQueries({
            queryKey: aiCoachMessagesQueryKey(detachedSid),
          });
          invalidateCoachSessionLists(queryClient);
        }
        return;
      }
      if (consentErrorTurnRef.current) {
        consentErrorTurnRef.current = false;
        pendingApplySidRef.current = null;
        handleConsentErrorFallback();
        return;
      }
      lastOutgoingUserMessageRef.current = null;
      pollPendingStreamOperation();
      if (!staleQuestion && (isAbort || isDisconnect || isError)) {
        // This is a local presentation of a lost connection, not a fabricated
        // completion. Reopening obtains the producer's authoritative snapshot.
        const endedAt = new Date().toISOString();
        chatRef.current?.setMessages((messages) =>
          messages.map((message, index) =>
            index !== messages.length - 1
              ? message
              : {
                  ...message,
                  parts: message.parts.map((part) => {
                    if (
                      part.type === "data-coach-run" &&
                      part.data.status === "running"
                    )
                      return {
                        ...part,
                        data: {
                          ...part.data,
                          status: "interrupted" as const,
                          endedAt,
                          executionMs:
                            part.data.previousExecutionMs +
                            Math.max(
                              0,
                              Date.parse(endedAt) -
                                Date.parse(part.data.startedAt),
                            ),
                        },
                      };
                    if (
                      part.type === "data-coach-activity" &&
                      ["running", "queued"].includes(part.data.status)
                    )
                      return {
                        ...part,
                        data: {
                          ...part.data,
                          status: "interrupted" as const,
                          endedAt,
                        },
                      };
                    return part;
                  }),
                },
          ),
        );
      }
      if (!staleQuestion && !isAbort && !isDisconnect && !isError)
        onTurnFinishedRef.current?.();
      if (courseChangeRefresh.finishIfDirty()) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.ai.pendingDecisions(),
        });
      }
      invalidateCoachSessionLists(queryClient);
      void queryClient.invalidateQueries({
        queryKey: queryKeys.ai.usageSummary(),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.ai.usageEvents(),
      });
      const pendingSid = pendingApplySidRef.current;
      if (pendingSid) {
        pendingApplySidRef.current = null;
        persistSidRef.current?.(pendingSid);
      }
      const currentSid = sidRef.current;
      if (currentSid && staleQuestion) {
        syncFromServer(currentSid, {
          pollWhileRunning: false,
          forceSync: true,
        });
      } else if (currentSid && (isAbort || isDisconnect || isError)) {
        syncFromServer(currentSid, {
          pollWhileRunning: true,
          forceSync: true,
        });
      } else if (currentSid) {
        // The current turn is owned by the in-memory SSE runtime. Persistence
        // is history/refresh state only, so never refetch or remount the live
        // transcript at turn completion.
        void markCoachMessagesStale(queryClient, currentSid);
      }
    },
  });

  chatRef.current = runtime;

  const activeServerRun = hasRunningCoachRun(runtime.messages);
  const isRuntimeRunning =
    runtime.status === "submitted" ||
    runtime.status === "streaming" ||
    activeServerRun;

  useEffect(() => {
    onRunningChangeRef.current?.(isRuntimeRunning);
  }, [isRuntimeRunning]);

  useEffect(() => {
    return () => {
      onRunningChangeRef.current?.(false);
    };
  }, []);

  useEffect(() => {
    if (
      runtime.status === "streaming" &&
      !consentErrorTurnRef.current &&
      !turnSessionListRefreshedRef.current
    ) {
      turnSessionListRefreshedRef.current = true;
      invalidateCoachSessionLists(queryClient);
    }
  }, [queryClient, runtime.status]);

  useEffect(() => {
    if (
      !entry ||
      entry.resumeExisting ||
      !session?.user?.id ||
      !isConsentBlockedNow()
    ) {
      return;
    }
    if (consentPromptedEntryKeyRef.current === entry.key) return;
    consentPromptedEntryKeyRef.current = entry.key;
    requestAiDataConsent(undefined, () => {
      onConsumeEntryRef.current?.(entry.key);
    });
  }, [
    aiConsentBlocked,
    entry,
    isConsentBlockedNow,
    requestAiDataConsent,
    session?.user?.id,
  ]);

  const appliedDecisionsSeen = useRef(new Set<string>());
  const appliedDecisionIds = useMemo(
    () =>
      JSON.stringify(
        [
          ...new Set(
            [...initialMessages, ...runtime.messages].flatMap((message) =>
              message.parts.flatMap((part) => {
                if (part.type !== "data-coach-tool") return [];
                const restored = getRestoredPlanDecisionApply(part.data.input);
                if (restored) return [restored.decisionId];
                const input = part.data.input as
                  | { kind?: string; result?: string; decisionId?: string }
                  | undefined;
                return input?.kind === "coach_decision_apply" &&
                  input.result === "APPLIED" &&
                  typeof input.decisionId === "string"
                  ? [input.decisionId]
                  : [];
              }),
            ),
          ),
        ].sort(),
      ),
    [initialMessages, runtime.messages],
  );
  useEffect(() => {
    for (const decisionId of JSON.parse(appliedDecisionIds) as string[]) {
      if (appliedDecisionsSeen.current.has(decisionId)) continue;
      appliedDecisionsSeen.current.add(decisionId);
      if (onPlanAppliedRef.current) onPlanAppliedRef.current(decisionId);
      else void invalidateAfterPlanMutation(queryClient);
    }
  }, [appliedDecisionIds, queryClient]);
  const persistedDecisionStates = useMemo(
    () => serializePlanDecisionStates(initialMessages),
    [initialMessages],
  );
  useEffect(() => {
    runtime.setMessages((current) =>
      reconcilePlanDecisionStates(current, persistedDecisionStates),
    );
  }, [entry?.key, persistedDecisionStates, runtime.setMessages]);
  const lastSyncedInitialRef = useRef<CoachUiMessage[]>(initialMessages);
  useEffect(() => {
    if (initialMessages === lastSyncedInitialRef.current) return;
    if (runtime.status === "submitted" || runtime.status === "streaming") {
      return;
    }
    lastSyncedInitialRef.current = initialMessages;
    if (initialMessages.length === 0) return;
    const currentMessages = chatRef.current?.messages ?? [];
    if (
      initialMessages.length >= currentMessages.length &&
      hasServerTranscriptChanged(currentMessages, initialMessages)
    ) {
      runtime.setMessages(initialMessages);
    }
  }, [initialMessages, runtime.setMessages, runtime.status]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelHistorySync();
      const activeSid = sidRef.current;
      const keepAliveForExpand =
        Boolean(activeSid) && consumeCoachSidExpandingKeepalive(activeSid);
      if (activeSid && (chatRef.current?.messages.length ?? 0) > 0) {
        void markCoachMessagesStale(queryClient, activeSid);
      }
      if (keepAliveForExpand) {
        // Handing off this SID from side panel to /ai-coach: keep the upstream
        // request alive so the full page can recover and complete the same turn.
        return;
      }
      // StrictMode immediately remounts effects; do not abort seed sends then.
      queueMicrotask(() => {
        if (!mountedRef.current) void chatRef.current?.stop();
      });
    };
  }, [cancelHistorySync, queryClient]);

  useEffect(() => {
    if (!sid || !session?.user?.id) return;
    if (hasRunningCoachRun(initialMessages)) {
      syncFromServer(sid, { pollWhileRunning: true, forceSync: true });
    }
    return () => {
      cancelHistorySync();
    };
  }, [cancelHistorySync, initialMessages, session?.user?.id, sid, syncFromServer]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") {
      return;
    }
    const triggerFocusSync = () => {
      if (document.visibilityState === "hidden") return;
      const activeSid = sidRef.current;
      if (!activeSid || !sessionUserIdRef.current) return;
      const now = Date.now();
      if (now - lastFocusSyncAtRef.current < COACH_RECOVERY_FOCUS_MIN_INTERVAL_MS) {
        return;
      }
      lastFocusSyncAtRef.current = now;
      syncFromServer(activeSid, { pollWhileRunning: true });
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") triggerFocusSync();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", triggerFocusSync);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", triggerFocusSync);
    };
  }, [syncFromServer]);

  const reanalyzeCourseDecision = useCallback(
    async (decision: { id: string; planId: string }) => {
      const result = await rebaseCoachDecision(decision.id);
      intentOverrideRef.current = "plan-followup";
      branchContextRef.current = {
        planId: decision.planId,
        branchId: result.branch.id,
        contextId: result.branch.contextId,
        openReason: "decision_rebase",
      };
      await runtime.sendMessage({ text: courseChangeT("reassessPrompt") });
    },
    [runtime, courseChangeT],
  );
  const composerPrefillListenersRef = useRef(
    new Set<(payload: CoachComposerPrefillPayload) => void>(),
  );
  const composerPrefillBus = useMemo<CoachComposerPrefillBus>(
    () => ({
      prefill: (payload) => {
        for (const listener of composerPrefillListenersRef.current) {
          listener(payload);
        }
      },
      subscribe: (listener) => {
        composerPrefillListenersRef.current.add(listener);
        return () => {
          composerPrefillListenersRef.current.delete(listener);
        };
      },
    }),
    [],
  );
  const handleAskCoach = useCallback(
    (text: string) => {
      const sendNow = () => {
        void chatRef.current?.sendMessage({ text });
      };
      if (requestConsentIfNeeded(sendNow)) return;
      sendNow();
    },
    [requestConsentIfNeeded],
  );
  const handleStopError = useCallback((error: Error) => {
    toast.error(error.message);
  }, []);
  const handleDispatchEntry = useCallback((dispatched: CoachRuntimeEntry) => {
    dispatchedEntriesRef.current.set(dispatched.firstMessage.id, dispatched);
  }, []);
  const handleConsumeEntry = useCallback((entryKey: string) => {
    onConsumeEntryRef.current?.(entryKey);
  }, []);
  const parentDetailHost = useCoachDetailHost();
  const fallbackDetailHost = useMemo<CoachDetailHostContextValue>(
    () =>
      parentDetailHost.host !== "standalone"
        ? parentDetailHost
        : {
            host: variant === "page" ? "coach-page" : "coach-side-panel",
            showAskCoach: false,
          },
    [parentDetailHost, variant],
  );
  const courseReviewValue = useMemo(
    () => ({ reanalyze: reanalyzeCourseDecision }),
    [reanalyzeCourseDecision],
  );
  const thread = (
    <CoachThread
      sessionId={sid}
      isLoading={creatingSession}
      turnError={turnError}
      thinkingEnabled={thinkingEnabled}
      onThinkingEnabledChange={updateThinkingEnabled}
      onPrepareTurnRetry={prepareTurnRetry}
      variant={variant}
      containerSurface={containerSurface}
    />
  );
  const usePageWorkspace =
    threadContainer === undefined && variant === "page";
  const consentGateValue = useMemo(
    () => ({ requestConsentIfNeeded }),
    [requestConsentIfNeeded],
  );
  const body = (
    <CoachCourseReviewContext.Provider value={courseReviewValue}>
      <CoachRuntimeEntryStarter
        entry={entry}
        chat={runtime}
        ready={
          Boolean(session?.user?.id) &&
          !aiConsentBlocked &&
          !publicDemo.active
        }
        busy={activeServerRun}
        onDispatchEntry={handleDispatchEntry}
        onConsumeEntry={handleConsumeEntry}
      />
      {enableUrlSeed ? (
        <CoachSeedAutoStarter
          sessionId={sid}
          intentOverrideRef={intentOverrideRef}
          branchContextRef={branchContextRef}
        />
      ) : null}
      {threadContainer === undefined ? (
        usePageWorkspace ? (
          <CoachConversationWorkspace sid={sid}>
            {thread}
          </CoachConversationWorkspace>
        ) : (
          thread
        )
      ) : threadContainer ? (
        createPortal(thread, threadContainer)
      ) : null}
      {children}
      {consentRequired && consentDialogOpen ? (
        <AiDataConsentDialog
          open={consentDialogOpen}
          source="COACH"
          onOpenChange={(next) => {
            setConsentDialogOpen(next);
            if (!next) {
              const onCancel = pendingConsentCancelRef.current;
              pendingConsentActionRef.current = null;
              pendingConsentCancelRef.current = null;
              onCancel?.();
            }
          }}
          onDecision={(granted) => {
            const resume = pendingConsentActionRef.current;
            const onCancel = pendingConsentCancelRef.current;
            pendingConsentActionRef.current = null;
            pendingConsentCancelRef.current = null;
            if (granted) {
              consentOverrideRef.current = false;
              setConsentOverride(false);
              resume?.();
            } else {
              onCancel?.();
            }
          }}
        />
      ) : null}
    </CoachCourseReviewContext.Provider>
  );
  return (
    <CoachMarkdownSessionIdContext.Provider value={sid || null}>
    <CoachConsentGateContext.Provider value={consentGateValue}>
    <CoachChatProvider
      chat={runtime}
      onStopError={handleStopError}
      onAfterCancel={() => {
        const activeSid = sidRef.current;
        if (activeSid) {
          syncFromServer(activeSid, { pollWhileRunning: true, forceSync: true });
        }
      }}
      onBeforeSend={handleBeforeChatSend}
    >
      <CoachConversationVariantContext.Provider value={variant}>
        <CoachPendingChangesEnabledContext.Provider
          value={pendingChangesEnabled}
        >
          <CoachDetailHostContext.Provider value={fallbackDetailHost}>
          <CoachComposerPrefillContext.Provider value={composerPrefillBus}>
          <CoachInlineAskContext.Provider
            value={variant === "page" ? handleAskCoach : null}
          >
            {usePageWorkspace ? (
              body
            ) : (
              <CoachCourseDetailProvider mode={variant}>
                {body}
              </CoachCourseDetailProvider>
            )}
          </CoachInlineAskContext.Provider>
          </CoachComposerPrefillContext.Provider>
          </CoachDetailHostContext.Provider>
        </CoachPendingChangesEnabledContext.Provider>
    </CoachConversationVariantContext.Provider>
  </CoachChatProvider>
  </CoachConsentGateContext.Provider>
  </CoachMarkdownSessionIdContext.Provider>
  );
}

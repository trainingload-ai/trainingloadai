"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { useViewerSession } from "@/public-demo/use-viewer-session";
import {
  resetConsumedCoachRuntimeEntriesForTests,
  type CoachRuntimeEntry,
} from "@/app/[locale]/(main)/ai-coach/coach-runtime-entry";
import {
  setCoachSidPendingFlags,
  writeCoachSid,
} from "@/app/[locale]/(main)/ai-coach/coach-sid-store";
import type { CoachUiMessage } from "@/lib/ai-coach-ui-parts";
import { TODAY_SUGGESTION_CONTEXT_TOOL_USE_ID } from "@/lib/today-suggestion-coach-context";
import { isMobileCoachViewport } from "./coach-viewport";

export const COACH_SIDE_PANEL_OPEN_STORAGE_KEY =
  "trainingload-coach-side-panel-open-v1";
const STORAGE_KEY = COACH_SIDE_PANEL_OPEN_STORAGE_KEY;
const SESSION_KEY = "trainingload-coach-side-panel-session-v1";
export const COACH_SIDE_PANEL_SESSION_KEY_PREFIX = `${SESSION_KEY}:`;
let sessionOwner: string | null | undefined;
let entrySequence = 0;

export type CoachPanelPromptRequest = {
  prompt: string;
  intent?: string;
  sessionId?: string;
  resumeExisting?: boolean;
  todaySuggestionId?: string;
  calendarDraftSaved?: {
    planId: string;
    draftId: string;
    revision: number;
    title: string;
    changes: number;
  };
  openReason?: string;
  navigationMode?: "push" | "replace";
  branchContext?: CoachRuntimeEntry["branchContext"];
};

export type PendingCoachRouteHandoff = {
  sid?: string;
  entry: CoachRuntimeEntry;
};

export type CoachPanelContextValue = {
  open: boolean;
  isStandaloneCoachRoute: boolean;
  visible: boolean;
  isSending: boolean;
  sessionReady: boolean;
  sid: string;
  runtimeRevision: number;
  entry: CoachRuntimeEntry | undefined;
  pendingRouteHandoff: PendingCoachRouteHandoff | undefined;
  setOpen: (next: boolean) => void;
  setRunning: (running: boolean) => void;
  toggle: () => void;
  setSid: (sid: string) => void;
  openNewChat: () => void;
  openWithPrompt: (request: CoachPanelPromptRequest) => void;
  handleSessionDeleted: (deletedSid: string) => void;
  clearEntry: (entryKey?: string) => void;
  clearPendingRouteHandoff: (entryKey?: string) => void;
};

type PanelStoreState = {
  open: boolean;
  running: boolean;
  sessionReady: boolean;
  sid: string;
  runtimeRevision: number;
  entry: CoachRuntimeEntry | undefined;
  pendingRouteHandoff: PendingCoachRouteHandoff | undefined;
};

function createSidePanelSid(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `coach-side-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const SERVER_SNAPSHOT: PanelStoreState = {
  open: false,
  running: false,
  sessionReady: false,
  sid: "",
  runtimeRevision: 0,
  entry: undefined,
  pendingRouteHandoff: undefined,
};

let storeState: PanelStoreState = {
  open: false,
  running: false,
  sessionReady: false,
  sid: createSidePanelSid(),
  runtimeRevision: 0,
  entry: undefined,
  pendingRouteHandoff: undefined,
};
const listeners = new Set<() => void>();
const sessionDeletedListeners = new Set<(deletedSid: string) => void>();

export function subscribeCoachSessionDeleted(
  listener: (deletedSid: string) => void,
) {
  sessionDeletedListeners.add(listener);
  return () => {
    sessionDeletedListeners.delete(listener);
  };
}

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): PanelStoreState {
  return storeState;
}

function getServerSnapshot(): PanelStoreState {
  return SERVER_SNAPSHOT;
}

function persistOpen(next: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
  } catch {
    // Ignore storage failures in restricted browser contexts.
  }
}

function setPanelOpen(next: boolean) {
  if (
    storeState.open === next &&
    storeState.entry === undefined &&
    (next || !storeState.running)
  ) {
    return;
  }
  // Closing the panel or opening it via the global toggle must never carry or
  // replay a prior contextual entry.
  storeState = {
    ...storeState,
    open: next,
    running: next ? storeState.running : false,
    entry: undefined,
  };
  persistOpen(next);
  emit();
}

function setPanelRunning(running: boolean) {
  if (storeState.running === running) return;
  storeState = { ...storeState, running };
  emit();
}

function togglePanelOpen() {
  setPanelOpen(!storeState.open);
}

function setPanelSid(sid: string) {
  if (storeState.sid === sid) return;
  storeState = { ...storeState, sid, entry: undefined };
  persistSid();
  emit();
}

function persistSid() {
  if (!sessionOwner) return;
  try {
    window.sessionStorage.setItem(
      `${SESSION_KEY}:${sessionOwner}`,
      storeState.sid,
    );
  } catch {
    // Keep the in-memory conversation usable when browser storage is unavailable.
  }
}

function openPanelNewChat() {
  storeState = {
    ...storeState,
    open: true,
    sid: createSidePanelSid(),
    entry: undefined,
  };
  persistOpen(true);
  persistSid();
  emit();
}

function buildCoachRuntimeEntry(
  request: CoachPanelPromptRequest,
  sidScope: string,
): CoachRuntimeEntry {
  entrySequence += 1;
  const timestamp = Date.now();
  const key = `${sidScope}:${timestamp}:${entrySequence}`;
  const todaySuggestionId = request.todaySuggestionId?.trim();
  const calendarDraftSaved = request.calendarDraftSaved;
  const parts: CoachUiMessage["parts"] = [
    { type: "text", text: request.prompt },
    ...(todaySuggestionId
      ? [
          {
            type: "data-coach-user-tool-result" as const,
            id: TODAY_SUGGESTION_CONTEXT_TOOL_USE_ID,
            data: {
              toolUseId: TODAY_SUGGESTION_CONTEXT_TOOL_USE_ID,
              content: {
                kind: "today_suggestion_context",
                version: 2,
                suggestionId: todaySuggestionId,
              },
            },
          },
        ]
      : []),
    ...(calendarDraftSaved
      ? [
          {
            type: "data-coach-user-tool-result" as const,
            id: "client:calendar_draft_saved",
            data: {
              toolUseId: "client:calendar_draft_saved",
              content: {
                kind: "calendar_draft_saved",
                ...calendarDraftSaved,
              },
            },
          },
        ]
      : []),
  ];
  const branchContext: CoachRuntimeEntry["branchContext"] = {
    ...(request.branchContext ?? {}),
    ...(request.openReason ? { openReason: request.openReason } : {}),
  };
  return {
    key,
    intent: request.intent ?? "general",
    branchContext,
    resumeExisting: request.resumeExisting,
    firstMessage: {
      id: `side-entry-${timestamp}-${entrySequence}`,
      role: "user",
      parts,
    },
  };
}

function openPanelWithPrompt(request: CoachPanelPromptRequest) {
  const nextSid = request.sessionId?.trim() || createSidePanelSid();
  // Guard against rapid duplicate clicks sending into an already in-flight session.
  if (
    storeState.open &&
    nextSid === storeState.sid &&
    request.resumeExisting !== false &&
    (storeState.running || Boolean(storeState.entry))
  ) {
    return;
  }
  const entry = buildCoachRuntimeEntry(request, nextSid);
  const shouldForceFreshRuntime =
    request.resumeExisting === false && storeState.sid === nextSid;
  storeState = {
    ...storeState,
    open: true,
    running: nextSid === storeState.sid ? storeState.running : false,
    sid: nextSid,
    runtimeRevision: shouldForceFreshRuntime
      ? storeState.runtimeRevision + 1
      : storeState.runtimeRevision,
    entry,
  };
  persistOpen(true);
  persistSid();
  emit();
}

export function handleCoachPanelSessionDeleted(deletedSid: string) {
  const normalized = deletedSid.trim();
  if (!normalized) return;

  const matchesSid = storeState.sid === normalized;
  const matchesRouteHandoff = storeState.pendingRouteHandoff?.sid === normalized;
  if (matchesSid || matchesRouteHandoff) {
    storeState = {
      ...storeState,
      ...(matchesSid
        ? {
            sid: createSidePanelSid(),
            entry: undefined,
          }
        : {}),
      ...(matchesRouteHandoff
        ? {
            pendingRouteHandoff: undefined,
          }
        : {}),
    };
    if (matchesSid) {
      persistSid();
    }
    emit();
  }

  for (const listener of sessionDeletedListeners) {
    listener(normalized);
  }
}

function queueMobileRouteHandoff(request: CoachPanelPromptRequest) {
  const explicitSid = request.sessionId?.trim() || undefined;
  const entry = buildCoachRuntimeEntry(request, explicitSid || "route");
  const wasOpen = storeState.open;
  storeState = {
    ...storeState,
    open: false,
    pendingRouteHandoff: {
      sid: explicitSid,
      entry,
    },
  };
  if (wasOpen) {
    persistOpen(false);
  }
  emit();
  return explicitSid;
}

function clearStoredEntry(entryKey?: string) {
  if (!storeState.entry) return;
  if (entryKey && storeState.entry.key !== entryKey) return;
  storeState = {
    ...storeState,
    entry: undefined,
  };
  emit();
}

function clearStoredRouteHandoff(entryKey?: string) {
  if (!storeState.pendingRouteHandoff) return;
  if (entryKey && storeState.pendingRouteHandoff.entry.key !== entryKey) return;
  storeState = {
    ...storeState,
    pendingRouteHandoff: undefined,
  };
  emit();
}

/** Test-only helper to reset module-level store state between test cases. */
export function resetCoachPanelStoreForTests() {
  sessionOwner = undefined;
  entrySequence = 0;
  resetConsumedCoachRuntimeEntriesForTests();
  storeState = {
    open: false,
    running: false,
    sessionReady: false,
    sid: createSidePanelSid(),
    runtimeRevision: 0,
    entry: undefined,
    pendingRouteHandoff: undefined,
  };
  emit();
}

export function CoachPanelProvider({ children }: { children: ReactNode }) {
  const { data: viewer, isPending } = useViewerSession();
  const userId = viewer?.user?.id ?? null;
  useEffect(() => {
    if (isPending) return;
    if (sessionOwner === userId) {
      if (!storeState.sessionReady) {
        storeState = { ...storeState, sessionReady: true };
        emit();
      }
      return;
    }
    sessionOwner = userId;
    let sid: string | null = null;
    try {
      if (userId)
        sid = window.sessionStorage.getItem(`${SESSION_KEY}:${userId}`);
    } catch {
      // Fall back to a new conversation when storage is unavailable.
    }
    storeState = {
      ...storeState,
      running: false,
      sessionReady: true,
      sid: sid || createSidePanelSid(),
      entry: undefined,
      pendingRouteHandoff: undefined,
    };
    persistSid();
    emit();
  }, [isPending, userId]);
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored === "1" && !storeState.open) setPanelOpen(true);
    } catch {
      // Ignore storage failures.
    }
  }, []);

  return <>{children}</>;
}

export function useCoachPanel(): CoachPanelContextValue {
  const pathname = usePathname();
  const router = useRouter();
  const snapshot = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  const isStandaloneCoachRoute =
    pathname === "/ai-coach" || pathname.startsWith("/ai-coach/");
  const visible = snapshot.open && !isStandaloneCoachRoute;
  const isSending = visible && (snapshot.running || Boolean(snapshot.entry));

  const setOpen = useCallback((next: boolean) => setPanelOpen(next), []);
  const setRunning = useCallback(
    (running: boolean) => setPanelRunning(running),
    [],
  );
  const toggle = useCallback(() => togglePanelOpen(), []);
  const setSid = useCallback((sid: string) => setPanelSid(sid), []);
  const openNewChat = useCallback(() => openPanelNewChat(), []);
  const handleSessionDeleted = useCallback(
    (deletedSid: string) => handleCoachPanelSessionDeleted(deletedSid),
    [],
  );
  const clearEntry = useCallback(
    (entryKey?: string) => clearStoredEntry(entryKey),
    [],
  );
  const clearPendingRouteHandoff = useCallback(
    (entryKey?: string) => clearStoredRouteHandoff(entryKey),
    [],
  );
  const openWithPrompt = useCallback(
    (request: CoachPanelPromptRequest) => {
      if (isMobileCoachViewport()) {
        const explicitSid = queueMobileRouteHandoff(request);
        if (!isStandaloneCoachRoute) {
          if (explicitSid) {
            setCoachSidPendingFlags({
              urlClearPending: false,
              urlApplyPending: true,
            });
            writeCoachSid(explicitSid);
          } else {
            setCoachSidPendingFlags({
              urlClearPending: true,
              urlApplyPending: false,
            });
            writeCoachSid("");
          }
          if (request.navigationMode === "replace") {
            router.replace("/ai-coach");
          } else {
            router.push("/ai-coach");
          }
        }
        return;
      }
      openPanelWithPrompt(request);
    },
    [isStandaloneCoachRoute, router],
  );

  return useMemo(
    () => ({
      open: snapshot.open,
      isStandaloneCoachRoute,
      visible,
      isSending,
      sessionReady: snapshot.sessionReady,
      sid: snapshot.sid,
      runtimeRevision: snapshot.runtimeRevision,
      entry: snapshot.entry,
      pendingRouteHandoff: snapshot.pendingRouteHandoff,
      setOpen,
      setRunning,
      toggle,
      setSid,
      openNewChat,
      openWithPrompt,
      handleSessionDeleted,
      clearEntry,
      clearPendingRouteHandoff,
    }),
    [
      clearEntry,
      clearPendingRouteHandoff,
      handleSessionDeleted,
      isSending,
      isStandaloneCoachRoute,
      openNewChat,
      openWithPrompt,
      setOpen,
      setRunning,
      setSid,
      snapshot.entry,
      snapshot.open,
      snapshot.pendingRouteHandoff,
      snapshot.runtimeRevision,
      snapshot.sessionReady,
      snapshot.sid,
      toggle,
      visible,
    ],
  );
}

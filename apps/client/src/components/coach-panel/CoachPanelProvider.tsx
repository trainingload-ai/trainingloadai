"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { usePathname } from "@/i18n/navigation";
import { useViewerSession } from "@/public-demo/use-viewer-session";
import type { CoachRuntimeEntry } from "@/app/[locale]/(main)/ai-coach/coach-runtime-entry";
import type { CoachUiMessage } from "@/lib/ai-coach-ui-parts";
import { TODAY_SUGGESTION_CONTEXT_TOOL_USE_ID } from "@/lib/today-suggestion-coach-context";

const STORAGE_KEY = "trainingload-coach-side-panel-open-v1";
const SESSION_KEY = "trainingload-coach-side-panel-session-v1";
let sessionOwner: string | null | undefined;

export type CoachPanelPromptRequest = {
  prompt: string;
  intent?: string;
  sessionId?: string;
  resumeExisting?: boolean;
  todaySuggestionId?: string;
  openReason?: string;
  branchContext?: CoachRuntimeEntry["branchContext"];
};

export type CoachPanelContextValue = {
  open: boolean;
  isStandaloneCoachRoute: boolean;
  visible: boolean;
  sessionReady: boolean;
  sid: string;
  entry: CoachRuntimeEntry | undefined;
  setOpen: (next: boolean) => void;
  toggle: () => void;
  setSid: (sid: string) => void;
  openNewChat: () => void;
  openWithPrompt: (request: CoachPanelPromptRequest) => void;
};

type PanelStoreState = {
  open: boolean;
  sessionReady: boolean;
  sid: string;
  entry: CoachRuntimeEntry | undefined;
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

let storeState: PanelStoreState = {
  open: false,
  sessionReady: false,
  sid: createSidePanelSid(),
  entry: undefined,
};
const listeners = new Set<() => void>();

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

function persistOpen(next: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
  } catch {
    // Ignore storage failures in restricted browser contexts.
  }
}

function setPanelOpen(next: boolean) {
  if (storeState.open === next) return;
  storeState = { ...storeState, open: next };
  persistOpen(next);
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

function openPanelWithPrompt(request: CoachPanelPromptRequest) {
  const nextSid = request.sessionId?.trim() || createSidePanelSid();
  const key = `${nextSid}:${Date.now()}`;
  const todaySuggestionId = request.todaySuggestionId?.trim();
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
  ];
  const branchContext: CoachRuntimeEntry["branchContext"] = {
    ...(request.branchContext ?? {}),
    ...(request.openReason ? { openReason: request.openReason } : {}),
  };
  storeState = {
    ...storeState,
    open: true,
    sid: nextSid,
    entry: {
      key,
      intent: request.intent ?? "general",
      branchContext,
      resumeExisting: request.resumeExisting,
      firstMessage: {
        id: `side-entry-${Date.now()}`,
        role: "user",
        parts,
      },
    },
  };
  persistOpen(true);
  persistSid();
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
      sessionReady: true,
      sid: sid || createSidePanelSid(),
      entry: undefined,
    };
    persistSid();
    emit();
  }, [isPending, userId]);
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored === "1") setPanelOpen(true);
    } catch {
      // Ignore storage failures.
    }
  }, []);

  return <>{children}</>;
}

export function useCoachPanel(): CoachPanelContextValue {
  const pathname = usePathname();
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const isStandaloneCoachRoute =
    pathname === "/ai-coach" || pathname.startsWith("/ai-coach/");
  const visible = snapshot.open && !isStandaloneCoachRoute;

  const setOpen = useCallback((next: boolean) => setPanelOpen(next), []);
  const toggle = useCallback(() => togglePanelOpen(), []);
  const setSid = useCallback((sid: string) => setPanelSid(sid), []);
  const openNewChat = useCallback(() => openPanelNewChat(), []);
  const openWithPrompt = useCallback(
    (request: CoachPanelPromptRequest) => openPanelWithPrompt(request),
    [],
  );

  return useMemo(
    () => ({
      open: snapshot.open,
      isStandaloneCoachRoute,
      visible,
      sessionReady: snapshot.sessionReady,
      sid: snapshot.sid,
      entry: snapshot.entry,
      setOpen,
      toggle,
      setSid,
      openNewChat,
      openWithPrompt,
    }),
    [
      isStandaloneCoachRoute,
      openNewChat,
      openWithPrompt,
      setOpen,
      setSid,
      snapshot.entry,
      snapshot.open,
      snapshot.sessionReady,
      snapshot.sid,
      toggle,
      visible,
    ],
  );
}

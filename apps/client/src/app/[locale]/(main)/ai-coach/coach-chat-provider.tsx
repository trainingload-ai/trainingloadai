"use client";

import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { UseChatHelpers } from "@ai-sdk/react";
import type { CoachUiMessage, CoachUiPart } from "@/lib/ai-coach-ui-parts";
import {
  isCoachRunMetadata,
  type CoachRunCommand,
} from "@shared/ai-coach-run-contract";
import { cancelCoachRun } from "@/api/ai-coach";
import { findActiveRunningCoachRun } from "./coach-runtime-recovery";
import { runSnapshot } from "./coach-run-view-model";

export type CoachContent =
  | { type: "text"; text: string }
  | { type: "data"; name: string; data: unknown };
export type CoachMessageView = {
  id: string;
  role: CoachUiMessage["role"];
  content: CoachContent[];
  ui: CoachUiMessage;
  status: { type: "running" | "complete" };
};
type Snapshot = {
  messages: readonly CoachMessageView[];
  messagesById: ReadonlyMap<string, CoachMessageView>;
  isRunning: boolean;
  status: UseChatHelpers<CoachUiMessage>["status"];
  error?: Error;
};
type Store = {
  snapshot: Snapshot;
  listeners: Set<() => void>;
  subscribe: (fn: () => void) => () => void;
};
type Actions = {
  append: (
    message: string | { role: "user"; content: CoachContent[] },
  ) => Promise<void>;
  retry: (messageId: string) => Promise<void>;
  stop: () => Promise<void>;
};
const StateContext = createContext<Store | null>(null);
const ActionsContext = createContext<Actions | null>(null);
const MessageContext = createContext<string | null>(null);
const viewCache = new WeakMap<CoachUiMessage, CoachMessageView>();

function messageView(ui: CoachUiMessage, running: boolean): CoachMessageView {
  const cached = viewCache.get(ui);
  const type = running ? "running" : "complete";
  if (cached?.status.type === type) return cached;
  const view: CoachMessageView = {
    id: ui.id,
    role: ui.role,
    ui,
    status: { type },
    content: ui.parts.flatMap((part): CoachContent[] =>
      part.type === "text"
        ? [{ type: "text", text: part.text }]
        : part.type.startsWith("data-") && "data" in part
          ? [{ type: "data", name: part.type.slice(5), data: part.data }]
          : [],
    ),
  };
  viewCache.set(ui, view);
  return view;
}

/** UIMessage is the only message state; these are read-only views for domain cards. */
export function CoachChatProvider({
  chat,
  children,
  onStopError,
  onAfterCancel,
  onBeforeSend,
}: {
  chat: UseChatHelpers<CoachUiMessage>;
  children: ReactNode;
  onStopError: (error: Error) => void;
  onAfterCancel?: () => void;
  onBeforeSend?: (resume: () => void) => boolean;
}) {
  const localStreaming =
    chat.status === "submitted" || chat.status === "streaming";
  const activeServerRun = useMemo(
    () => findActiveRunningCoachRun(chat.messages),
    [chat.messages],
  );
  const isRunning = localStreaming || Boolean(activeServerRun);
  const snapshot = useMemo<Snapshot>(() => {
    const messages = chat.messages.map((message, index) => {
      const msgRun = runSnapshot(message);
      const messageRunning =
        Boolean(
          activeServerRun &&
            msgRun &&
            msgRun.runId === activeServerRun.runId &&
            msgRun.attemptId === activeServerRun.attemptId &&
            msgRun.status === "running",
        ) ||
        (localStreaming &&
          message.role === "assistant" &&
          index === chat.messages.length - 1);
      return messageView(message, messageRunning);
    });
    const messagesById = new Map<string, CoachMessageView>();
    for (const message of messages) {
      messagesById.set(message.id, message);
    }
    return {
      isRunning,
      status: chat.status,
      error: chat.error,
      messages,
      messagesById,
    };
  }, [activeServerRun, chat.error, chat.messages, chat.status, isRunning, localStreaming]);
  const [store] = useState(() => {
    const value: Store = {
      snapshot,
      listeners: new Set(),
      subscribe: (listener) => {
        value.listeners.add(listener);
        return () => {
          value.listeners.delete(listener);
        };
      },
    };
    return value;
  }); // This store has exactly one provider lifetime, like useChat.
  useLayoutEffect(() => {
    store.snapshot = snapshot;
    store.listeners.forEach((listener) => listener());
  }, [snapshot, store]);
  const latest = useRef({ chat, onStopError, onAfterCancel, onBeforeSend });
  latest.current = { chat, onStopError, onAfterCancel, onBeforeSend };
  const sendingLockRef = useRef(false);
  const actions = useMemo<Actions>(
    () => ({
      append: async (message) => {
        const current = latest.current.chat;
        if (
          sendingLockRef.current ||
          current.status === "submitted" ||
          current.status === "streaming" ||
          Boolean(findActiveRunningCoachRun(current.messages))
        )
          return;
        const parts =
          typeof message === "string"
            ? [{ type: "text" as const, text: message }]
            : message.content.map((part) =>
                part.type === "text"
                  ? part
                  : ({
                      type: `data-${part.name}`,
                      data: part.data,
                    } as CoachUiPart),
              );
        const executeSend = async () => {
          const activeChat = latest.current.chat;
          if (
            sendingLockRef.current ||
            activeChat.status === "submitted" ||
            activeChat.status === "streaming" ||
            Boolean(findActiveRunningCoachRun(activeChat.messages))
          ) {
            return;
          }
          sendingLockRef.current = true;
          try {
            await activeChat.sendMessage({ role: "user", parts });
          } finally {
            sendingLockRef.current = false;
          }
        };
        if (
          latest.current.onBeforeSend &&
          !latest.current.onBeforeSend(() => {
            void executeSend();
          })
        ) {
          return;
        }
        await executeSend();
      },
      retry: async (messageId) => {
        const current = latest.current.chat;
        if (
          sendingLockRef.current ||
          current.status === "submitted" ||
          current.status === "streaming" ||
          Boolean(findActiveRunningCoachRun(current.messages))
        )
          return;
        const source = current.messages.find(
          (message) => message.id === messageId,
        );
        if (!source) return;
        const executeRetry = async () => {
          const activeChat = latest.current.chat;
          if (
            sendingLockRef.current ||
            activeChat.status === "submitted" ||
            activeChat.status === "streaming" ||
            Boolean(findActiveRunningCoachRun(activeChat.messages))
          ) {
            return;
          }
          const activeSource = activeChat.messages.find(
            (message) => message.id === messageId,
          );
          if (!activeSource) return;
          const requestId = crypto.randomUUID();
          sendingLockRef.current = true;
          try {
            if (isCoachRunMetadata(activeSource.metadata)) {
              const runCommand: CoachRunCommand = {
                kind: "retry",
                requestId,
                runId: activeSource.metadata.runId,
                attemptId: activeSource.metadata.attemptId,
              };
              // SDK 6 seeds a continuation from the last assistant. An empty, hidden
              // control message starts a FRESH response; it is not sent/persisted as input.
              await activeChat.sendMessage(
                { id: `retry:${requestId}`, role: "user", parts: [] },
                { body: { runCommand } },
              );
              activeChat.setMessages((messages) =>
                messages.filter((message) => message.id !== `retry:${requestId}`),
              );
            } else {
              const index = activeChat.messages.indexOf(activeSource);
              const input = activeChat.messages
                .slice(0, index)
                .findLast((message) => message.role === "user");
              if (input)
                await activeChat.sendMessage({ role: "user", parts: input.parts });
            }
          } finally {
            sendingLockRef.current = false;
          }
        };
        if (
          latest.current.onBeforeSend &&
          !latest.current.onBeforeSend(() => {
            void executeRetry();
          })
        ) {
          return;
        }
        await executeRetry();
      },
      stop: async () => {
        const current = latest.current.chat;
        const running = findActiveRunningCoachRun(current.messages);
        try {
          if (running) {
            // Keep reading until the server publishes the durable cancelled state.
            await cancelCoachRun(running.runId, running.attemptId);
            if (current.status !== "submitted" && current.status !== "streaming") {
              latest.current.onAfterCancel?.();
            }
          } else await current.stop();
        } catch (error) {
          latest.current.onStopError(
            error instanceof Error ? error : new Error(String(error)),
          );
        }
      },
    }),
    [],
  );
  return (
    <StateContext.Provider value={store}>
      <ActionsContext.Provider value={actions}>
        {children}
      </ActionsContext.Provider>
    </StateContext.Provider>
  );
}

const EMPTY_SUBSCRIBE = () => () => {};

export function useCoachThread<T>(select: (state: Snapshot) => T): T {
  const store = useContext(StateContext);
  if (!store) throw new Error("CoachChatProvider is required");
  return useSyncExternalStore(
    store.subscribe,
    () => select(store.snapshot),
    () => select(store.snapshot),
  );
}
export function useOptionalCoachThread<T>(
  select: (state: Snapshot) => T,
  fallback: T,
): T {
  const store = useContext(StateContext);
  return useSyncExternalStore(
    store ? store.subscribe : EMPTY_SUBSCRIBE,
    () => (store ? select(store.snapshot) : fallback),
    () => (store ? select(store.snapshot) : fallback),
  );
}
export function useCoachActions() {
  const actions = useContext(ActionsContext);
  if (!actions) throw new Error("CoachChatProvider is required");
  return actions;
}
export function useOptionalCoachActions() {
  return useContext(ActionsContext);
}
export function useCoachMessage<T>(
  select: (message: CoachMessageView) => T,
): T {
  const id = useContext(MessageContext);
  const lastMessageRef = useRef<{ id: string; view: CoachMessageView } | null>(
    null,
  );
  return useCoachThread((state) => {
    if (id === null) throw new Error("CoachMessageProvider is required");
    const found = state.messagesById.get(id);
    if (found) {
      lastMessageRef.current = { id, view: found };
      return select(found);
    }
    // Guard against zombie-child notifications during useLayoutEffect right
    // before a removed or re-keyed message provider unmounts.
    if (lastMessageRef.current?.id === id) {
      return select(lastMessageRef.current.view);
    }
    throw new Error("CoachMessageProvider is required");
  });
}
export function CoachMessageProvider({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}) {
  return (
    <MessageContext.Provider value={id}>{children}</MessageContext.Provider>
  );
}

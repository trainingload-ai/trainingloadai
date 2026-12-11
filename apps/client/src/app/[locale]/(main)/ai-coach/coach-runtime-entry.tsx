"use client";

import {
  useEffect,
  useRef,
} from "react";
import type { UseChatHelpers } from "@ai-sdk/react";
import type { CoachUiMessage } from "@/lib/ai-coach-ui-parts";
import type { CoachBranchRequestContext } from "@/lib/ai-coach-stream";

const MAX_TRACKED_CONSUMED_ENTRIES = 200;
const consumedEntryKeys = new Set<string>();

function markCoachRuntimeEntryConsumed(entryKey: string) {
  if (consumedEntryKeys.has(entryKey)) return;
  consumedEntryKeys.add(entryKey);
  if (consumedEntryKeys.size > MAX_TRACKED_CONSUMED_ENTRIES) {
    const oldest = consumedEntryKeys.values().next().value;
    if (oldest !== undefined) consumedEntryKeys.delete(oldest);
  }
}

/** Test-only helper to reset consumed entry history between test cases. */
export function resetConsumedCoachRuntimeEntriesForTests() {
  consumedEntryKeys.clear();
}

export type CoachRuntimeEntry = {
  key: string;
  intent: string;
  branchContext: CoachBranchRequestContext;
  firstMessage: CoachUiMessage;
  resumeExisting?: boolean;
};

export function CoachRuntimeEntryStarter({
  entry,
  chat,
  ready,
  onDispatchEntry,
  onConsumeEntry,
}: {
  entry?: CoachRuntimeEntry;
  chat: UseChatHelpers<CoachUiMessage>;
  ready: boolean;
  onDispatchEntry?: (entry: CoachRuntimeEntry) => void;
  onConsumeEntry?: (entryKey: string) => void;
}) {
  const consumed = useRef<string | null>(null);
  useEffect(() => {
    if (!entry || !ready) return;
    if (consumed.current === entry.key || consumedEntryKeys.has(entry.key)) {
      onConsumeEntry?.(entry.key);
      return;
    }
    if (entry.resumeExisting) {
      consumed.current = entry.key;
      markCoachRuntimeEntryConsumed(entry.key);
      onConsumeEntry?.(entry.key);
      return;
    }
    if (chat.messages.some((message) => message.id === entry.firstMessage.id)) {
      consumed.current = entry.key;
      markCoachRuntimeEntryConsumed(entry.key);
      onConsumeEntry?.(entry.key);
      return;
    }
    if (chat.status !== "ready") return;
    consumed.current = entry.key;
    markCoachRuntimeEntryConsumed(entry.key);
    onDispatchEntry?.(entry);
    onConsumeEntry?.(entry.key);
    void Promise.resolve(chat.sendMessage(entry.firstMessage)).catch(
      () => undefined,
    );
  }, [entry, chat, ready, onDispatchEntry, onConsumeEntry]);
  return null;
}

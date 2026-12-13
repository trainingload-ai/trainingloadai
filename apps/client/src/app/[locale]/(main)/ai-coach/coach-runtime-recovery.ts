import type { CoachUiMessage } from "@/lib/ai-coach-ui-parts";
import { runSnapshot } from "./coach-run-view-model";

export const COACH_RECOVERY_POLL_INTERVAL_MS = 2_000;
export const COACH_RECOVERY_MAX_POLLS = 60;
export const COACH_RECOVERY_FOCUS_MIN_INTERVAL_MS = 1_000;

/**
 * Returns the latest active running run across the transcript.
 * Each logical run is evaluated by its latest attempt snapshot so a later
 * failed/abandoned run does not mask an earlier run that is still executing.
 */
export function findActiveRunningCoachRun(
  messages: readonly CoachUiMessage[],
): { runId: string; attemptId: string } | null {
  const latestByRunId = new Map<
    string,
    { runId: string; attemptId: string; status: string }
  >();
  const order: string[] = [];
  for (const message of messages) {
    const snapshot = runSnapshot(message);
    if (!snapshot?.runId || !snapshot.attemptId) continue;
    if (!latestByRunId.has(snapshot.runId)) {
      order.push(snapshot.runId);
    }
    latestByRunId.set(snapshot.runId, {
      runId: snapshot.runId,
      attemptId: snapshot.attemptId,
      status: snapshot.status,
    });
  }
  for (let index = order.length - 1; index >= 0; index -= 1) {
    const entry = latestByRunId.get(order[index]!);
    if (entry?.status === "running") {
      return { runId: entry.runId, attemptId: entry.attemptId };
    }
  }
  return null;
}

/**
 * Returns true when any logical run in the transcript is still executing on
 * the server (based on its latest attempt), meaning the client should keep
 * polling until all runs reach a terminal state.
 */
export function hasRunningCoachRun(
  messages: readonly CoachUiMessage[],
): boolean {
  return findActiveRunningCoachRun(messages) !== null;
}

function runFingerprint(message: CoachUiMessage | undefined): string {
  if (!message) return "";
  const run = runSnapshot(message);
  const interactions = message.parts
    .filter((part) => part.type === "data-coach-interaction")
    .map((part) => `${part.data.interactionId}:${part.data.status}:${part.data.revision}`)
    .join(",");
  const textLen = message.parts.reduce(
    (sum, part) => sum + (part.type === "text" ? part.text.length : 0),
    0,
  );
  return [
    message.id,
    message.role,
    message.parts.length,
    textLen,
    run
      ? `${run.runId}:${run.attemptId}:${run.status}:${run.revision}:${run.cancelReason ?? ""}`
      : "",
    interactions,
  ].join("|");
}

/**
 * Detects whether a server message snapshot has diverged from or progressed
 * beyond the current in-memory transcript (for example after a network drop or
 * concurrent turn in another browser tab), checking every message so in-place
 * updates to an earlier run are never masked by a later row.
 */
export function hasServerTranscriptChanged(
  current: readonly CoachUiMessage[],
  next: readonly CoachUiMessage[],
): boolean {
  if (current.length !== next.length) return true;
  for (let index = 0; index < current.length; index += 1) {
    if (runFingerprint(current[index]) !== runFingerprint(next[index])) {
      return true;
    }
  }
  return false;
}

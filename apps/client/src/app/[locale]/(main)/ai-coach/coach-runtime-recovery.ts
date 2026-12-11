import type { CoachUiMessage } from "@/lib/ai-coach-ui-parts";
import { runSnapshot } from "./coach-run-view-model";

export const COACH_RECOVERY_POLL_INTERVAL_MS = 2_000;
export const COACH_RECOVERY_MAX_POLLS = 60;
export const COACH_RECOVERY_FOCUS_MIN_INTERVAL_MS = 1_000;

/**
 * Returns true when the latest persisted/live run in the transcript is still
 * executing on the server, meaning the client should keep polling until a
 * terminal state is reached.
 */
export function hasRunningCoachRun(
  messages: readonly CoachUiMessage[],
): boolean {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const snapshot = runSnapshot(messages[index]);
    if (snapshot) return snapshot.status === "running";
  }
  return false;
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
 * concurrent turn in another browser tab).
 */
export function hasServerTranscriptChanged(
  current: readonly CoachUiMessage[],
  next: readonly CoachUiMessage[],
): boolean {
  if (current.length !== next.length) return true;
  if (current.length === 0) return false;
  return (
    runFingerprint(current[current.length - 1]) !==
    runFingerprint(next[next.length - 1])
  );
}

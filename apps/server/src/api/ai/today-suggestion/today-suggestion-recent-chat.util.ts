import type {
  TodaySuggestionRecentChatDigest,
  TodaySuggestionRecentChatTurn,
} from './today-suggestion.types';

export const RECENT_CHAT_DIGEST_WINDOW_DAYS = 7;
export const RECENT_CHAT_TURNS_WINDOW_HOURS = 72;
export const RECENT_CHAT_DIGEST_MAX_SESSIONS = 2;
export const RECENT_CHAT_SESSION_CANDIDATE_LIMIT = 4;
export const RECENT_CHAT_MESSAGES_PER_SESSION_QUERY_LIMIT = 20;
export const RECENT_CHAT_MAX_TURNS_PER_SESSION = 4;
export const RECENT_CHAT_MAX_TURN_CHARS = 180;
export const RECENT_CHAT_TOTAL_TURNS_CHAR_BUDGET = 800;
export const RECENT_CHAT_MIN_PARTIAL_TURN_CHARS = 40;

export function truncateRecentChatText(raw: string, maxChars: number): string {
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;
  if (maxChars <= 1) return normalized.slice(0, Math.max(0, maxChars));
  return `${normalized.slice(0, maxChars - 1).trimEnd()}…`;
}

type NormalizedCandidateDigest = {
  title?: string;
  summary?: string;
  updatedAt: string;
  candidateTurns: TodaySuggestionRecentChatTurn[];
};

/**
 * Normalizes and budgets recent chat digests across at most 2 valid sessions:
 * - Filters out blank sessions with no title, summary, or visible turns before
 *   taking the top 2 valid sessions.
 * - Allocates the 800-char turn budget evenly across active sessions (800 for 1
 *   active session, 400 base each for 2 active sessions), then rolls over any
 *   unused budget to remaining newest turns (newest session first).
 * - Guarantees <= 4 turns/session, <= 180 chars/turn, <= 800 chars total, and
 *   chronological (oldest -> newest) turn ordering.
 */
export function compactRecentChatDigest(
  entries: readonly TodaySuggestionRecentChatDigest[] | undefined,
): TodaySuggestionRecentChatDigest[] {
  if (!Array.isArray(entries) || entries.length === 0) return [];

  const validCandidates: NormalizedCandidateDigest[] = [];
  for (const item of entries) {
    const title = item.title?.trim().slice(0, 80) || undefined;
    const summary = item.summary?.trim().slice(0, 240) || undefined;
    const rawTurns = Array.isArray(item.recentTurns) ? item.recentTurns : [];

    const normalizedTurns: TodaySuggestionRecentChatTurn[] = [];
    for (const turn of rawTurns) {
      if (!turn || (turn.role !== 'USER' && turn.role !== 'ASSISTANT')) {
        continue;
      }
      const boundedText = truncateRecentChatText(
        String(turn.text ?? ''),
        RECENT_CHAT_MAX_TURN_CHARS,
      );
      if (!boundedText) continue;
      normalizedTurns.push({
        role: turn.role,
        text: boundedText,
        createdAt: String(turn.createdAt ?? '').trim(),
      });
    }

    const candidateTurns = normalizedTurns.slice(
      -RECENT_CHAT_MAX_TURNS_PER_SESSION,
    );
    if (!title && !summary && candidateTurns.length === 0) continue;

    validCandidates.push({
      ...(title ? { title } : {}),
      ...(summary ? { summary } : {}),
      updatedAt: String(item.updatedAt ?? ''),
      candidateTurns,
    });
    if (validCandidates.length >= RECENT_CHAT_DIGEST_MAX_SESSIONS) {
      break;
    }
  }

  if (validCandidates.length === 0) return [];

  const activeSlots = validCandidates
    .map((candidate, index) => ({
      index,
      candidatesNewestFirst: [...candidate.candidateTurns].reverse(),
      keptNewestFirst: [] as TodaySuggestionRecentChatTurn[],
      nextIndex: 0,
      usedChars: 0,
    }))
    .filter((slot) => slot.candidatesNewestFirst.length > 0);

  if (activeSlots.length > 0) {
    // Pass 1: guaranteed balanced base budget (800 for 1 active session; 400 each for 2).
    const baseBudget =
      activeSlots.length === 1
        ? RECENT_CHAT_TOTAL_TURNS_CHAR_BUDGET
        : Math.floor(RECENT_CHAT_TOTAL_TURNS_CHAR_BUDGET / activeSlots.length);

    for (const slot of activeSlots) {
      let slotRemaining = baseBudget;
      while (slot.nextIndex < slot.candidatesNewestFirst.length) {
        const turn = slot.candidatesNewestFirst[slot.nextIndex];
        if (turn.text.length <= slotRemaining) {
          slot.keptNewestFirst.push(turn);
          slot.usedChars += turn.text.length;
          slotRemaining -= turn.text.length;
          slot.nextIndex += 1;
          continue;
        }
        if (
          slot.keptNewestFirst.length === 0 &&
          slotRemaining >= RECENT_CHAT_MIN_PARTIAL_TURN_CHARS
        ) {
          const partialText = truncateRecentChatText(turn.text, slotRemaining);
          if (partialText) {
            slot.keptNewestFirst.push({ ...turn, text: partialText });
            slot.usedChars += partialText.length;
            slotRemaining -= partialText.length;
            slot.nextIndex += 1;
          }
        }
        break;
      }
    }

    // Pass 2: roll over unused budget to remaining newest whole turns (newest session first).
    let rolloverBudget =
      RECENT_CHAT_TOTAL_TURNS_CHAR_BUDGET -
      activeSlots.reduce((sum, slot) => sum + slot.usedChars, 0);
    for (const slot of activeSlots) {
      while (
        rolloverBudget > 0 &&
        slot.nextIndex < slot.candidatesNewestFirst.length
      ) {
        const turn = slot.candidatesNewestFirst[slot.nextIndex];
        if (turn.text.length > rolloverBudget) break;
        slot.keptNewestFirst.push(turn);
        slot.usedChars += turn.text.length;
        rolloverBudget -= turn.text.length;
        slot.nextIndex += 1;
      }
    }
  }

  const turnsByIndex = new Map<number, TodaySuggestionRecentChatTurn[]>();
  for (const slot of activeSlots) {
    if (slot.keptNewestFirst.length > 0) {
      turnsByIndex.set(slot.index, slot.keptNewestFirst.reverse());
    }
  }

  return validCandidates
    .map((candidate, index) => {
      const recentTurns = turnsByIndex.get(index);
      if (!candidate.title && !candidate.summary && !recentTurns?.length) {
        return null;
      }
      return {
        ...(candidate.title ? { title: candidate.title } : {}),
        ...(candidate.summary ? { summary: candidate.summary } : {}),
        updatedAt: candidate.updatedAt,
        ...(recentTurns?.length ? { recentTurns } : {}),
      };
    })
    .filter((item): item is TodaySuggestionRecentChatDigest => Boolean(item));
}

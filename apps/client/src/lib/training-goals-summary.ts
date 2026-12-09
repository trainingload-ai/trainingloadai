import { isCalendarDate } from "@shared/plan-calendar";
import type {
  CompetitionEvent,
  CompetitionImportance,
} from "@/api/competition-events";

const GOAL_HEADING_RE =
  /^(?:current\s+goals?|training\s+goals?|goals?|当前目标|训练目标|目标)(?:\s|$|[：:（(])/i;
const CONSTRAINT_HEADING_RE =
  /^(?:preferences\s+and\s+regular\s+constraints|regular\s+constraints|training\s+preferences|preferences|constraints|训练偏好与常规约束|偏好与约束|训练偏好|常规约束|时间约束|约束)(?:\s|$|[：:（(])/i;
const HEADING_RE = /^#{1,6}\s+(.+?)\s*#*\s*$/;
const BULLET_RE = /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/;
const PLACEHOLDER_RE = /^(?:none|n\/a|tbd|null|无|暂无|-|—|\.+)$/i;

/**
 * Temporary/short-term memories carry an explicit expiry (`valid until ...`)
 * or unresolved review tag and should not appear as long-term training goals.
 */
const TEMPORARY_MEMORY_RE =
  /(?:\(\s*(?:valid\s+until|valid_until|expires?|review\s+after)\b[^)]*\)|\[\s*(?:valid\s+until|valid_until|expires?|review\s+after)\b[^\]]*\]|status\s+needs\s+confirmation)/i;

const METADATA_PAREN_RE =
  /\s*(?:\(\s*(?:reported|updated|recorded|observed|added|noted|confirmed|as\s+of|since|source|ref|from|user[- ]edited|edited)\b[^)]*\)|\[\s*(?:reported|updated|source|ref|as\s+of)\b[^\]]*\]|\(\s*\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?\s*\)|_\([^)]*\)_)/gi;

function cleanMarkdownInline(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(METADATA_PAREN_RE, "")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?，。；：！？])/g, "$1")
    .trim();
}

/**
 * Extract up to `maxItems` concise long-term goal & preference bullets from `athlete.md`.
 * Filters out temporary memories carrying `valid until` / expiry metadata and strips
 * machine metadata such as `(reported ...)` timestamps.
 */
export function extractAthleteMemorySummary(
  markdown: string | null | undefined,
  maxItems = 3,
): string[] {
  if (!markdown || maxItems <= 0) return [];

  const goals: string[] = [];
  const constraints: string[] = [];
  let section: "goals" | "constraints" | null = null;

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const headingMatch = HEADING_RE.exec(line);
    if (headingMatch) {
      const heading = cleanMarkdownInline(headingMatch[1]);
      if (GOAL_HEADING_RE.test(heading)) {
        section = "goals";
      } else if (CONSTRAINT_HEADING_RE.test(heading)) {
        section = "constraints";
      } else {
        section = null;
      }
      continue;
    }

    if (!section) continue;
    const bulletMatch = BULLET_RE.exec(rawLine);
    if (!bulletMatch) continue;

    if (TEMPORARY_MEMORY_RE.test(bulletMatch[1])) continue;

    const cleaned = cleanMarkdownInline(bulletMatch[1]);
    if (!cleaned || PLACEHOLDER_RE.test(cleaned)) continue;

    const target = section === "goals" ? goals : constraints;
    if (!target.includes(cleaned)) {
      target.push(cleaned);
    }
  }

  const combined: string[] = [];
  const pushUnique = (item: string | undefined) => {
    if (!item || combined.length >= maxItems || combined.includes(item)) return;
    combined.push(item);
  };

  pushUnique(goals[0]);
  for (const item of constraints) {
    if (combined.length >= maxItems) break;
    pushUnique(item);
  }
  for (const item of goals.slice(1)) {
    if (combined.length >= maxItems) break;
    pushUnique(item);
  }

  return combined;
}

const IMPORTANCE_RANK: Record<CompetitionImportance, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

export type PrimaryUpcomingCompetition = {
  event: CompetitionEvent;
  countdownDays: number;
};

/**
 * Pick the highest-priority upcoming PLANNED competition on or after `todayKey`,
 * breaking ties by earliest start date.
 */
export function selectPrimaryUpcomingCompetition(
  events: readonly CompetitionEvent[] | null | undefined,
  todayKey: string,
): PrimaryUpcomingCompetition | null {
  if (!events?.length || !isCalendarDate(todayKey)) return null;

  const candidates = events
    .filter((event) => {
      if (event.status !== "PLANNED") return false;
      const start = event.startDate.slice(0, 10);
      return isCalendarDate(start) && start >= todayKey;
    })
    .sort((a, b) => {
      const rankDiff =
        (IMPORTANCE_RANK[b.importance] ?? 0) -
        (IMPORTANCE_RANK[a.importance] ?? 0);
      if (rankDiff !== 0) return rankDiff;
      return a.startDate.slice(0, 10).localeCompare(b.startDate.slice(0, 10));
    });

  const primary = candidates[0];
  if (!primary) return null;

  const start = primary.startDate.slice(0, 10);
  const diffMs =
    Date.parse(`${start}T00:00:00Z`) - Date.parse(`${todayKey}T00:00:00Z`);
  return {
    event: primary,
    countdownDays: Math.max(0, Math.round(diffMs / 86_400_000)),
  };
}

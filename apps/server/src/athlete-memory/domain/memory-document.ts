import {
  MemoryValidationError,
  type MemoryValidationErrorCode,
} from './memory-time';

export const MEMORY_POLICY_VERSION = 'athlete-document-v1';

export const MEMORY_DOCUMENT_MAX_LENGTH = 32_000;

const MARKDOWN_HEADING_RE = /^\s*#{1,6}[ \t]+\S/;

// Keep in exact lockstep with onboarding-memory-seeder.ts without creating a
// domain -> onboarding circular dependency. Never exempt arbitrary HTML
// comments so the model cannot smuggle ungrounded prose inside `<!-- ... -->`.
const MANAGED_STRUCTURAL_COMMENT_LINES = new Set([
  '<!-- onboarding:v1:start -->',
  '<!-- onboarding:v1:end -->',
]);

const HTML_COMMENT_LINE_RE = /^\s*<!--.*-->\s*$/;
const BULLET_LINE_RE = /^\s*[-*+]\s+/;
const MISSING_LINEAGE_FEEDBACK_MAX_LINES = 8;
const MISSING_LINEAGE_FEEDBACK_MAX_LINE_LENGTH = 200;

export function isMarkdownHeadingLine(line: string): boolean {
  return MARKDOWN_HEADING_RE.test(line);
}

export function isStructuralMemoryLine(line: string): boolean {
  return (
    isMarkdownHeadingLine(line) ||
    MANAGED_STRUCTURAL_COMMENT_LINES.has(line.trim())
  );
}

function formatMissingLineageFeedbackLines(missingLines: string[]): string {
  const preview = missingLines
    .slice(0, MISSING_LINEAGE_FEEDBACK_MAX_LINES)
    .map((line) =>
      line.length <= MISSING_LINEAGE_FEEDBACK_MAX_LINE_LENGTH
        ? line
        : `${line.slice(0, MISSING_LINEAGE_FEEDBACK_MAX_LINE_LENGTH - 1)}…`,
    );
  const remaining = missingLines.length - MISSING_LINEAGE_FEEDBACK_MAX_LINES;
  const linesBlock = preview.map((line) => `  ${line}`).join('\n');
  return remaining > 0 ? `${linesBlock}\n  (+${remaining} more)` : linesBlock;
}

const READ_REFRESH_SUFFIX_RE =
  / _\(status needs confirmation(?: as of \d{4}-\d{2}-\d{2})?\)_$/;

const NO_EXPIRY_MEMORY_SECTIONS = new Set([
  'training background',
  'preferences and regular constraints',
]);

const REPORTED_DATE_RE =
  /\breported(?:\s+on)?\s+(\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?)/gi;

const PAST_COMPLETED_CONTEXT_RE =
  /\b(?:completed|finished|raced|ran|previous|past|last\s+year|history|historical|pb|pr|personal\s+best|achieved)\b/i;

const EXPLICIT_TARGET_GOAL_DATE_RE =
  /\b(?:target(?:\s+(?:race|event|goal))?\s+date|race\s+date|goal\s+date|event\s+date|(?:race|marathon|half\s+marathon|triathlon|ironman|ultra|10k|5k)\s+on|by|for|on)\s*:?\s*(\d{4}-\d{2}-\d{2})\b/gi;

const GOAL_LINE_CUE_RE =
  /\b(?:target|race|goal|event|marathon|half\s+marathon|triathlon|ironman|ultra|10k|5k|championship|qualifier)\b/i;

const NON_TARGET_DATE_PREFIX_RE =
  /\b(?:reported(?:\s+on)?|as\s+of|since|from|started(?:\s+on)?|updated(?:\s+on)?)\s*:?\s*$/i;

const YMD_DATE_RE = /\b(\d{4}-\d{2}-\d{2})\b/g;

function parseReportedDateMs(raw: string): number | null {
  const value = raw.trim();
  if (!value) return null;
  const iso = value.includes('T') ? value : `${value}T00:00:00.000Z`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function isValidYmd(ymd: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function resolveAnchorLocalDate(args: {
  asOfLocalDate?: string | null;
  sourceCreatedAt?: string | Date;
}): string | null {
  const explicit = String(args.asOfLocalDate ?? '').trim();
  if (isValidYmd(explicit)) return explicit;
  if (args.sourceCreatedAt != null) {
    const ms =
      args.sourceCreatedAt instanceof Date
        ? args.sourceCreatedAt.getTime()
        : Date.parse(String(args.sourceCreatedAt));
    if (Number.isFinite(ms)) {
      return new Date(ms).toISOString().slice(0, 10);
    }
  }
  return null;
}

function computeSuggestedNextUpcomingDate(
  pastYmd: string,
  anchorYmd: string,
): string {
  const [, mmStr, ddStr] = pastYmd.split('-');
  const mm = Number(mmStr);
  const dd = Number(ddStr);
  const anchorYear = Number(anchorYmd.slice(0, 4));
  const candidateSameYear = `${anchorYear}-${mmStr}-${ddStr}`;
  const startYear =
    isValidYmd(candidateSameYear) && candidateSameYear > anchorYmd
      ? anchorYear
      : anchorYear + 1;
  for (let year = startYear; year <= startYear + 4; year += 1) {
    const candidate = `${year}-${mmStr}-${ddStr}`;
    if (isValidYmd(candidate) && candidate > anchorYmd) {
      return candidate;
    }
  }
  const fallbackDay = mm === 2 && dd === 29 ? '28' : ddStr;
  return `${startYear}-${mmStr}-${fallbackDay}`;
}

function extractTargetGoalDatesFromLine(line: string): string[] {
  const found = new Set<string>();
  EXPLICIT_TARGET_GOAL_DATE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = EXPLICIT_TARGET_GOAL_DATE_RE.exec(line)) !== null) {
    const ymd = match[1];
    if (isValidYmd(ymd)) found.add(ymd);
  }
  if (found.size === 0 && GOAL_LINE_CUE_RE.test(line)) {
    YMD_DATE_RE.lastIndex = 0;
    while ((match = YMD_DATE_RE.exec(line)) !== null) {
      const ymd = match[1];
      if (!isValidYmd(ymd)) continue;
      const prefix = line.slice(Math.max(0, match.index - 24), match.index);
      if (NON_TARGET_DATE_PREFIX_RE.test(prefix)) continue;
      found.add(ymd);
    }
  }
  return [...found];
}

export type MemorySemanticDateValidationOptions = {
  asOfLocalDate?: string | null;
  sourceCreatedAt?: string | Date;
};

/**
 * Single shared semantic date validator used by both memory write paths
 * (`memory.propose_update` / `applyDirectUpdate` and `MemoryJudgeService` /
 * `store.apply`). Checks only newly added or rewritten lines so untouched
 * legacy entries never block unrelated edits.
 */
export function validateMemoryDocumentSemanticDates(args: {
  markdown: string;
  previousMarkdown: string;
  asOfLocalDate?: string | null;
  sourceCreatedAt?: string | Date;
}): void {
  const anchorYmd = resolveAnchorLocalDate(args);
  const sourceMs =
    args.sourceCreatedAt != null
      ? args.sourceCreatedAt instanceof Date
        ? args.sourceCreatedAt.getTime()
        : Date.parse(String(args.sourceCreatedAt))
      : anchorYmd
        ? Date.parse(`${anchorYmd}T23:59:59.999Z`)
        : NaN;
  if (!anchorYmd && !Number.isFinite(sourceMs)) return;

  const previousTrimmed = new Set(
    normalizeLineEndings(args.previousMarkdown)
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
  );
  const currentLines = normalizeLineEndings(args.markdown)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const sectionByLine = sectionTitleByTrimmedLine(args.markdown);

  // Allow up to +24h for athlete-local timezone ahead of UTC while strictly
  // blocking future race/target dates written as "reported <future date>".
  const maxAllowedReportedMs = Number.isFinite(sourceMs)
    ? sourceMs + 86_400_000
    : null;

  for (const line of currentLines) {
    if (previousTrimmed.has(line) || isStructuralMemoryLine(line)) continue;

    if (maxAllowedReportedMs != null) {
      REPORTED_DATE_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = REPORTED_DATE_RE.exec(line)) !== null) {
        const matchedDate = match[1];
        const reportedMs = parseReportedDateMs(matchedDate);
        if (reportedMs != null && reportedMs > maxAllowedReportedMs) {
          throw lineageError(
            'INVALID_REPORTED_DATE',
            `reported=${matchedDate}`,
            `Line "${line}" uses a future reported timestamp (${matchedDate}) later than the conversation time. A report date must be the conversation local date (YYYY-MM-DD), never a future race or target date; write future event dates as "target race date YYYY-MM-DD" without "reported".`,
          );
        }
      }
    }

    if (
      anchorYmd &&
      sectionByLine.get(line) === 'current goals' &&
      !PAST_COMPLETED_CONTEXT_RE.test(line)
    ) {
      for (const targetYmd of extractTargetGoalDatesFromLine(line)) {
        if (targetYmd < anchorYmd) {
          const suggestedNextDate = computeSuggestedNextUpcomingDate(
            targetYmd,
            anchorYmd,
          );
          throw lineageError(
            'PAST_TARGET_GOAL_DATE',
            `targetDate=${targetYmd}, asOf=${anchorYmd}`,
            `Line "${line}" under "## Current goals" sets a target/race date (${targetYmd}) earlier than athlete-local today (${anchorYmd}). If the athlete mentioned an upcoming race without a year, roll it forward to the next upcoming date (${suggestedNextDate}). If it is a past completed race, move it under "## Training background".`,
          );
        }
      }
    }
  }
}

function normalizeLineEndings(value: string): string {
  return value.replace(/\r\n?/g, '\n');
}

function sectionTitleByTrimmedLine(markdown: string): Map<string, string> {
  const map = new Map<string, string>();
  let currentSection = '';
  for (const rawLine of normalizeLineEndings(markdown).split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const headingMatch = trimmed.match(/^##\s+(.+)$/);
    if (headingMatch) {
      currentSection = headingMatch[1].trim().toLowerCase();
      continue;
    }
    if (/^#\s+/.test(trimmed)) {
      currentSection = '';
      continue;
    }
    if (currentSection && !map.has(trimmed)) {
      map.set(trimmed, currentSection);
    }
  }
  return map;
}

function registerUniqueLine(
  map: Map<string, string | null>,
  key: string,
  line: string,
) {
  if (!key) return;
  if (!map.has(key)) {
    map.set(key, line);
    return;
  }
  if (map.get(key) !== line) {
    map.set(key, null);
  }
}

function createLineResolver(
  lines: string[],
  options: { allowReadRefreshSuffix: boolean },
) {
  const exact = new Set(lines);
  const byTrimmed = new Map<string, string | null>();
  const byRefreshBase = new Map<string, string | null>();

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    registerUniqueLine(byTrimmed, trimmed, line);
    if (
      options.allowReadRefreshSuffix &&
      READ_REFRESH_SUFFIX_RE.test(trimmed)
    ) {
      const base = trimmed.replace(READ_REFRESH_SUFFIX_RE, '').trim();
      registerUniqueLine(byRefreshBase, base, line);
    }
  }

  return {
    resolve(rawLine: string): string | null {
      const normalized = normalizeLineEndings(rawLine);
      if (exact.has(normalized)) return normalized;
      const trimmed = normalized.trim();
      if (!trimmed || trimmed.includes('\n')) return null;
      if (byTrimmed.has(trimmed)) {
        return byTrimmed.get(trimmed) ?? null;
      }
      if (!trimmed.startsWith('- ')) {
        const bulletKey = `- ${trimmed}`;
        if (byTrimmed.has(bulletKey)) {
          return byTrimmed.get(bulletKey) ?? null;
        }
      }
      if (options.allowReadRefreshSuffix) {
        if (byRefreshBase.has(trimmed)) {
          return byRefreshBase.get(trimmed) ?? null;
        }
        if (!trimmed.startsWith('- ')) {
          const bulletKey = `- ${trimmed}`;
          if (byRefreshBase.has(bulletKey)) {
            return byRefreshBase.get(bulletKey) ?? null;
          }
        }
      }
      return null;
    },
  };
}

function lineageError(
  code: MemoryValidationErrorCode,
  details: string,
  validationFeedback: string,
): MemoryValidationError {
  return new MemoryValidationError(
    `Memory document lineage validation failed [code=${code}${details ? `, ${details}` : ''}]`,
    { code, validationFeedback },
  );
}

export type MemoryDocumentTiming = {
  text: string;
  validUntil?: string;
  reviewAfter?: string;
};

export type MemoryDocumentContent = {
  markdown: string;
  timing: MemoryDocumentTiming[];
};

export type MemoryDocumentUpdate = MemoryDocumentContent & {
  lineage: Array<{
    text: string;
    previousLines: string[];
    usesSourceMessage: boolean;
  }>;
};

export function validateMemoryDocumentUpdate(
  raw: unknown,
  previousDocument: MemoryDocumentContent | string,
  options?: MemorySemanticDateValidationOptions,
): MemoryDocumentUpdate {
  const previousMarkdown = normalizeLineEndings(
    typeof previousDocument === 'string'
      ? previousDocument
      : previousDocument.markdown,
  );
  const content = validateMemoryDocument(raw, previousMarkdown.length);
  const lineage = (raw as Partial<MemoryDocumentUpdate>).lineage;
  if (!Array.isArray(lineage))
    throw lineageError(
      'MISSING_LINEAGE',
      '',
      'lineage must be an array describing every new or rewritten nonempty line in markdown.',
    );

  const previousLines = previousMarkdown
    .split('\n')
    .filter((line) => line.trim());
  const currentLinesList = content.markdown
    .split('\n')
    .filter((line) => line.trim());
  const previous = new Set(previousLines);
  const current = new Set(currentLinesList);
  const previousResolver = createLineResolver(previousLines, {
    allowReadRefreshSuffix: true,
  });
  const currentResolver = createLineResolver(currentLinesList, {
    allowReadRefreshSuffix: false,
  });

  const mergedByTarget = new Map<
    string,
    {
      text: string;
      previousLines: string[];
      usesSourceMessage: boolean;
      firstIndex: number;
    }
  >();

  for (let index = 0; index < lineage.length; index++) {
    const item = lineage[index];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw lineageError(
        'INVALID_LINEAGE_ITEM',
        `index=${index}`,
        `lineage[${index}] must be an object with text, previousLines, and usesSourceMessage.`,
      );
    }
    if (typeof item.text !== 'string' || !item.text.trim()) {
      throw lineageError(
        'INVALID_TARGET_TEXT',
        `index=${index}`,
        `lineage[${index}].text must be a non-empty string copied verbatim from the returned markdown.`,
      );
    }
    if (typeof item.usesSourceMessage !== 'boolean') {
      throw lineageError(
        'INVALID_USES_SOURCE_MESSAGE',
        `index=${index}`,
        `lineage[${index}].usesSourceMessage must be a boolean.`,
      );
    }
    if (!Array.isArray(item.previousLines)) {
      throw lineageError(
        'INVALID_PREVIOUS_LINES_TYPE',
        `index=${index}`,
        `lineage[${index}].previousLines must be an array of complete line strings from input document.markdown.`,
      );
    }
    for (
      let prevIndex = 0;
      prevIndex < item.previousLines.length;
      prevIndex++
    ) {
      if (typeof item.previousLines[prevIndex] !== 'string') {
        throw lineageError(
          'INVALID_PREVIOUS_LINES_TYPE',
          `index=${index}, previousIndex=${prevIndex}`,
          `lineage[${index}].previousLines[${prevIndex}] must be a string referencing a complete line in input document.markdown.`,
        );
      }
    }

    const resolvedTarget = currentResolver.resolve(item.text);
    if (!resolvedTarget) {
      const deletedPrevious = previousResolver.resolve(item.text);
      if (deletedPrevious && !current.has(deletedPrevious)) {
        // Ignore harmless redundant lineage entries referencing removed old lines.
        continue;
      }
      throw lineageError(
        'UNKNOWN_TARGET_LINE',
        `index=${index}`,
        `lineage[${index}].text does not uniquely match any complete line in the returned markdown. Copy the exact complete single line (including any leading "- "), and omit deleted lines from lineage.`,
      );
    }

    if (previous.has(resolvedTarget)) {
      // Unchanged lines preserve their existing provenance in store.apply().
      continue;
    }

    const normalizedPreviousLines: string[] = [];
    for (
      let prevIndex = 0;
      prevIndex < item.previousLines.length;
      prevIndex++
    ) {
      const rawPrevious = item.previousLines[prevIndex];
      if (!rawPrevious.trim()) continue;
      const resolvedPrevious = previousResolver.resolve(rawPrevious);
      if (!resolvedPrevious) {
        throw lineageError(
          'UNKNOWN_PREVIOUS_LINE',
          `index=${index}, previousIndex=${prevIndex}`,
          `lineage[${index}].previousLines[${prevIndex}] does not uniquely match any complete line in input document.markdown. Copy exact complete lines from input document.markdown (including any leading "- "); never quote chat history, substrings, or invented text.`,
        );
      }
      normalizedPreviousLines.push(resolvedPrevious);
    }

    const existing = mergedByTarget.get(resolvedTarget);
    if (existing) {
      existing.usesSourceMessage =
        existing.usesSourceMessage || item.usesSourceMessage;
      for (const prevLine of normalizedPreviousLines) {
        if (!existing.previousLines.includes(prevLine)) {
          existing.previousLines.push(prevLine);
        }
      }
    } else {
      mergedByTarget.set(resolvedTarget, {
        text: resolvedTarget,
        previousLines: [...new Set(normalizedPreviousLines)],
        usesSourceMessage: item.usesSourceMessage,
        firstIndex: index,
      });
    }
  }

  for (const entry of mergedByTarget.values()) {
    if (
      !entry.usesSourceMessage &&
      entry.previousLines.length === 0 &&
      !isStructuralMemoryLine(entry.text)
    ) {
      throw lineageError(
        'UNGROUNDED_NEW_LINE',
        `index=${entry.firstIndex}`,
        `lineage[${entry.firstIndex}] adds or rewrites a non-heading line with usesSourceMessage: false and no previousLines. Set usesSourceMessage: true when supported by the source user message, or reference the exact source line(s) from input document.markdown in previousLines.`,
      );
    }
  }

  const missingLines: string[] = [];
  let headings = 0;
  let comments = 0;
  let bullets = 0;
  let other = 0;
  for (const line of current) {
    if (!previous.has(line) && !mergedByTarget.has(line)) {
      if (isStructuralMemoryLine(line)) {
        mergedByTarget.set(line, {
          text: line,
          previousLines: [],
          usesSourceMessage: false,
          firstIndex: -1,
        });
        continue;
      }
      missingLines.push(line);
      if (isMarkdownHeadingLine(line)) {
        headings += 1;
      } else if (HTML_COMMENT_LINE_RE.test(line)) {
        comments += 1;
      } else if (BULLET_LINE_RE.test(line)) {
        bullets += 1;
      } else {
        other += 1;
      }
    }
  }
  const missingCount = missingLines.length;
  if (missingCount > 0) {
    throw lineageError(
      'MISSING_LINEAGE_FOR_CHANGED_LINE',
      `missingCount=${missingCount}, headings=${headings}, comments=${comments}, bullets=${bullets}, other=${other}`,
      `${missingCount} new or rewritten non-heading line(s) in markdown are missing from lineage. Add a lineage entry for every new or rewritten non-heading line in markdown using its exact complete line text (including any leading "- "). Missing lines:\n${formatMissingLineageFeedbackLines(missingLines)}`,
    );
  }

  if (options?.sourceCreatedAt != null || options?.asOfLocalDate != null) {
    validateMemoryDocumentSemanticDates({
      markdown: content.markdown,
      previousMarkdown,
      asOfLocalDate: options.asOfLocalDate,
      sourceCreatedAt: options.sourceCreatedAt,
    });
  }

  const providedTiming = new Set(
    content.timing.map((rule) => rule.text.trim()),
  );
  const previousTimingByText = new Map(
    typeof previousDocument === 'string'
      ? []
      : previousDocument.timing.map((rule) => [rule.text.trim(), rule]),
  );
  const sectionByLine = sectionTitleByTrimmedLine(content.markdown);
  for (const rule of content.timing) {
    if (!rule.validUntil) continue;
    const key = rule.text.trim();
    const existingRule = previousTimingByText.get(key);
    if (previous.has(key) && existingRule?.validUntil === rule.validUntil) {
      // Preserve legacy untouched timing entries without breaking reads/unrelated edits.
      continue;
    }
    const section = sectionByLine.get(key);
    if (section && NO_EXPIRY_MEMORY_SECTIONS.has(section)) {
      throw lineageError(
        'INVALID_SECTION_TIMING',
        `section=${section}`,
        `Timing rule for "${key}" sets validUntil under "## ${section}", which is forbidden. Recurring habits, standing weekly schedules, and training background do not expire: omit validUntil (and remove any expiry date from the line), or move a genuinely temporary date-bounded constraint under "## Recent context".`,
      );
    }
  }
  const currentLines = new Set(
    content.markdown.split('\n').map((line) => line.trim()),
  );
  const retainedTiming =
    typeof previousDocument === 'string'
      ? []
      : previousDocument.timing.filter(
          (rule) =>
            currentLines.has(rule.text.trim()) &&
            !providedTiming.has(rule.text.trim()),
        );
  return {
    ...validateMemoryDocument(
      { ...content, timing: [...content.timing, ...retainedTiming] },
      previousMarkdown.length,
    ),
    lineage: [...mergedByTarget.values()].map(
      ({ text, previousLines: prevLines, usesSourceMessage }) => ({
        text,
        previousLines: prevLines,
        usesSourceMessage,
      }),
    ),
  };
}

export function validateMemoryDocument(
  raw: unknown,
  previousLength = 0,
  options?: MemorySemanticDateValidationOptions & { previousMarkdown?: string },
): MemoryDocumentContent {
  const value = raw as Partial<MemoryDocumentContent> | null;
  if (
    !value ||
    typeof value.markdown !== 'string' ||
    !Array.isArray(value.timing)
  )
    throw new MemoryValidationError('Invalid memory document');
  const normalizedMarkdown = normalizeLineEndings(value.markdown);
  if (
    normalizedMarkdown.length >
      Math.max(MEMORY_DOCUMENT_MAX_LENGTH, previousLength) ||
    normalizedMarkdown.includes('\u0000')
  )
    throw new MemoryValidationError(
      'Memory document exceeds the length limit or contains invalid characters',
    );
  const lines = new Set(
    normalizedMarkdown.split('\n').map((line) => line.trim()),
  );
  const seen = new Set<string>();
  const normalizedTiming: MemoryDocumentTiming[] = [];
  for (const rule of value.timing) {
    if (!rule || typeof rule.text !== 'string') {
      throw new MemoryValidationError(
        'Memory timing must reference a unique complete document line',
      );
    }
    const normalizedRuleText = normalizeLineEndings(rule.text);
    const trimmedRuleText = normalizedRuleText.trim();
    if (
      !trimmedRuleText ||
      trimmedRuleText.includes('\n') ||
      !lines.has(trimmedRuleText) ||
      seen.has(trimmedRuleText)
    )
      throw new MemoryValidationError(
        'Memory timing must reference a unique complete document line',
      );
    seen.add(trimmedRuleText);
    for (const date of [rule.validUntil, rule.reviewAfter]) {
      if (
        date !== undefined &&
        (typeof date !== 'string' ||
          !/(Z|[+-]\d{2}:\d{2})$/.test(date) ||
          !Number.isFinite(Date.parse(date)))
      )
        throw new MemoryValidationError(
          'Memory timing requires an ISO date with an explicit offset',
        );
    }
    normalizedTiming.push({
      text: trimmedRuleText,
      ...(rule.validUntil
        ? { validUntil: new Date(rule.validUntil).toISOString() }
        : {}),
      ...(rule.reviewAfter
        ? { reviewAfter: new Date(rule.reviewAfter).toISOString() }
        : {}),
    });
  }
  if (options?.asOfLocalDate != null || options?.sourceCreatedAt != null) {
    validateMemoryDocumentSemanticDates({
      markdown: normalizedMarkdown,
      previousMarkdown: options.previousMarkdown ?? '',
      asOfLocalDate: options.asOfLocalDate,
      sourceCreatedAt: options.sourceCreatedAt,
    });
  }
  return {
    markdown: normalizedMarkdown,
    timing: normalizedTiming,
  };
}

export type MemoryDocumentRefreshedDiff = {
  currentVersion: number;
  beforeMarkdown: string;
  afterMarkdown: string;
  addedLines: string[];
  removedLines: string[];
};

export class MemoryDocumentConflictError extends MemoryValidationError {
  readonly refreshedDiff?: MemoryDocumentRefreshedDiff;

  constructor(message: string, refreshedDiff?: MemoryDocumentRefreshedDiff) {
    super(message);
    this.name = 'MemoryDocumentConflictError';
    this.refreshedDiff = refreshedDiff;
  }
}

export function normalizeMemoryBullet(line: string): string {
  const trimmed = line.trim();
  if (!trimmed) return '';
  return trimmed.startsWith('- ') ? trimmed : `- ${trimmed}`;
}

export function computeMemoryLineDiff(
  beforeMarkdown: string,
  afterMarkdown: string,
): { addedLines: string[]; removedLines: string[] } {
  const beforeSet = new Set(
    beforeMarkdown
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#')),
  );
  const afterSet = new Set(
    afterMarkdown
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#')),
  );
  const addedLines = [...afterSet].filter((line) => !beforeSet.has(line));
  const removedLines = [...beforeSet].filter((line) => !afterSet.has(line));
  return { addedLines, removedLines };
}

export function applyMemoryLinePatch(args: {
  beforeMarkdown: string;
  section?: string | null;
  addedLines: string[];
  removedLines: string[];
}): string {
  const removeTargets = args.removedLines
    .map((line) => line.trim().toLowerCase())
    .filter(Boolean);
  const lines = args.beforeMarkdown.trim()
    ? args.beforeMarkdown.split('\n')
    : [
        '# Athlete memory',
        '',
        '## Training background',
        '',
        '## Preferences and regular constraints',
        '',
        '## Current goals',
        '',
        '## Recent context',
      ];

  const filtered = lines.filter((line) => {
    const normalized = line.trim().toLowerCase();
    if (!normalized || normalized.startsWith('#')) return true;
    return !removeTargets.some(
      (target) =>
        normalized === target ||
        normalized === `- ${target}` ||
        (target.startsWith('- ') && normalized === target.slice(2).trim()),
    );
  });

  const normalizedAdds = args.addedLines
    .map(normalizeMemoryBullet)
    .filter(Boolean);

  if (normalizedAdds.length === 0) {
    return filtered
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  const section = args.section?.trim() || 'Preferences and regular constraints';
  const heading = `## ${section}`;
  const headingIdx = filtered.findIndex(
    (line) => line.trim().toLowerCase() === heading.toLowerCase(),
  );

  const existingSet = new Set(
    filtered.map((line) => line.trim().toLowerCase()),
  );
  const toInsert = normalizedAdds.filter(
    (line) => !existingSet.has(line.toLowerCase()),
  );
  if (toInsert.length === 0) {
    return filtered
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  if (headingIdx === -1) {
    const result = [...filtered];
    if (result.length && result[result.length - 1].trim() !== '') {
      result.push('');
    }
    result.push(heading, ...toInsert);
    return result
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  let insertAt = headingIdx + 1;
  while (
    insertAt < filtered.length &&
    !filtered[insertAt].trim().startsWith('## ')
  ) {
    insertAt += 1;
  }
  while (insertAt > headingIdx + 1 && filtered[insertAt - 1].trim() === '') {
    insertAt -= 1;
  }

  const next = [
    ...filtered.slice(0, insertAt),
    ...toInsert,
    ...filtered.slice(insertAt),
  ];
  return next
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Expiry only touches exact lines whose metadata still matches the document. */
export function refreshMemoryDocument(
  content: MemoryDocumentContent,
  asOf: Date,
): MemoryDocumentContent {
  const rules = new Map(content.timing.map((rule) => [rule.text.trim(), rule]));
  const timing: MemoryDocumentTiming[] = [];
  const lines = content.markdown.split('\n').flatMap((line) => {
    const rule = rules.get(line.trim());
    if (!rule) return [line];
    if (rule.validUntil && Date.parse(rule.validUntil) <= asOf.getTime())
      return [];
    if (rule.reviewAfter && Date.parse(rule.reviewAfter) <= asOf.getTime()) {
      const text = `${line} _(status needs confirmation as of ${rule.reviewAfter.slice(0, 10)})_`;
      if (rule.validUntil) timing.push({ text, validUntil: rule.validUntil });
      return [text];
    }
    timing.push(rule);
    return [line];
  });
  return { markdown: lines.join('\n'), timing };
}

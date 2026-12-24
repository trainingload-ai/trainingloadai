import {
  MemoryValidationError,
  type MemoryValidationErrorCode,
} from './memory-time';

export const MEMORY_POLICY_VERSION = 'athlete-document-v1';

export const MEMORY_DOCUMENT_MAX_LENGTH = 32_000;

const READ_REFRESH_SUFFIX_RE =
  / _\(status needs confirmation(?: as of \d{4}-\d{2}-\d{2})?\)_$/;

const NO_EXPIRY_MEMORY_SECTIONS = new Set([
  'training background',
  'preferences and regular constraints',
]);

const REPORTED_DATE_RE =
  /\breported(?:\s+on)?\s+(\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?)/gi;

function parseReportedDateMs(raw: string): number | null {
  const value = raw.trim();
  if (!value) return null;
  const iso = value.includes('T') ? value : `${value}T00:00:00.000Z`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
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
    if (options.allowReadRefreshSuffix && READ_REFRESH_SUFFIX_RE.test(trimmed)) {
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
  options?: { sourceCreatedAt?: string | Date },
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
    for (let prevIndex = 0; prevIndex < item.previousLines.length; prevIndex++) {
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
    for (let prevIndex = 0; prevIndex < item.previousLines.length; prevIndex++) {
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
      !/^#{1,6} /.test(entry.text)
    ) {
      throw lineageError(
        'UNGROUNDED_NEW_LINE',
        `index=${entry.firstIndex}`,
        `lineage[${entry.firstIndex}] adds or rewrites a non-heading line with usesSourceMessage: false and no previousLines. Set usesSourceMessage: true when supported by the source user message, or reference the exact source line(s) from input document.markdown in previousLines.`,
      );
    }
  }

  let missingCount = 0;
  for (const line of current) {
    if (!previous.has(line) && !mergedByTarget.has(line)) {
      missingCount += 1;
    }
  }
  if (missingCount > 0) {
    throw lineageError(
      'MISSING_LINEAGE_FOR_CHANGED_LINE',
      `missingCount=${missingCount}`,
      `${missingCount} new or rewritten nonempty line(s) in markdown are missing from lineage. Add a lineage entry for every new or rewritten line in markdown using its exact complete line text (including any leading "- ").`,
    );
  }

  if (options?.sourceCreatedAt != null) {
    const sourceMs =
      options.sourceCreatedAt instanceof Date
        ? options.sourceCreatedAt.getTime()
        : Date.parse(String(options.sourceCreatedAt));
    if (Number.isFinite(sourceMs)) {
      // Allow up to +24h for athlete-local timezone ahead of UTC while strictly
      // blocking future race/target dates written as "reported <future date>".
      const maxAllowedReportedMs = sourceMs + 86_400_000;
      for (const line of current) {
        if (previous.has(line)) continue;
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
    }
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
    if (
      previous.has(key) &&
      existingRule?.validUntil === rule.validUntil
    ) {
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
    return filtered.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  const section =
    args.section?.trim() || 'Preferences and regular constraints';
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
    return filtered.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  if (headingIdx === -1) {
    const result = [...filtered];
    if (result.length && result[result.length - 1].trim() !== '') {
      result.push('');
    }
    result.push(heading, ...toInsert);
    return result.join('\n').replace(/\n{3,}/g, '\n\n').trim();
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
  return next.join('\n').replace(/\n{3,}/g, '\n\n').trim();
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

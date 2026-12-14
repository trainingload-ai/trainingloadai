import { MemoryValidationError } from './memory-time';

export const MEMORY_POLICY_VERSION = 'athlete-document-v1';

export const MEMORY_DOCUMENT_MAX_LENGTH = 32_000;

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
): MemoryDocumentUpdate {
  const previousMarkdown =
    typeof previousDocument === 'string'
      ? previousDocument
      : previousDocument.markdown;
  const content = validateMemoryDocument(raw, previousMarkdown.length);
  const lineage = (raw as Partial<MemoryDocumentUpdate>).lineage;
  if (!Array.isArray(lineage))
    throw new MemoryValidationError('Memory document lineage is missing');
  const previous = new Set(previousMarkdown.split('\n'));
  const current = new Set(
    content.markdown.split('\n').filter((line) => line.trim()),
  );
  const mapped = new Set<string>();
  for (const item of lineage) {
    if (
      !item ||
      typeof item.text !== 'string' ||
      !current.has(item.text) ||
      mapped.has(item.text) ||
      typeof item.usesSourceMessage !== 'boolean' ||
      (!item.usesSourceMessage &&
        item.previousLines?.length === 0 &&
        !/^#{1,6} /.test(item.text)) ||
      !Array.isArray(item.previousLines) ||
      item.previousLines.some(
        (line) =>
          typeof line !== 'string' || !line.trim() || !previous.has(line),
      )
    )
      throw new MemoryValidationError(
        'Memory document lineage must reference existing complete lines',
      );
    mapped.add(item.text);
  }
  for (const line of current) {
    if (!previous.has(line) && !mapped.has(line))
      throw new MemoryValidationError(
        'Every changed memory line requires lineage',
      );
  }
  const providedTiming = new Set(
    content.timing.map((rule) => rule.text.trim()),
  );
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
    lineage: lineage.map(({ text, previousLines, usesSourceMessage }) => ({
      text,
      previousLines,
      usesSourceMessage,
    })),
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
  if (
    value.markdown.length >
      Math.max(MEMORY_DOCUMENT_MAX_LENGTH, previousLength) ||
    value.markdown.includes('\u0000')
  )
    throw new MemoryValidationError(
      'Memory document exceeds the length limit or contains invalid characters',
    );
  const lines = new Set(value.markdown.split('\n').map((line) => line.trim()));
  const seen = new Set<string>();
  for (const rule of value.timing) {
    if (
      !rule ||
      typeof rule.text !== 'string' ||
      !rule.text.trim() ||
      !lines.has(rule.text.trim()) ||
      seen.has(rule.text.trim())
    )
      throw new MemoryValidationError(
        'Memory timing must reference a unique complete document line',
      );
    seen.add(rule.text.trim());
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
  }
  return {
    markdown: value.markdown,
    timing: value.timing.map((rule) => ({
      text: rule.text,
      ...(rule.validUntil
        ? { validUntil: new Date(rule.validUntil).toISOString() }
        : {}),
      ...(rule.reviewAfter
        ? { reviewAfter: new Date(rule.reviewAfter).toISOString() }
        : {}),
    })),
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

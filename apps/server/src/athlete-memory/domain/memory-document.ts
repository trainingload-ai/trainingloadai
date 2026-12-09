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

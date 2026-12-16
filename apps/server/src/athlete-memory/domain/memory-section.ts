import { MemoryValidationError } from './memory-time';
import {
  validateMemoryDocument,
  type MemoryDocumentContent,
} from './memory-document';

type Deadline = { validUntil?: string; reviewAfter?: string };
export type MemoryLineEdit =
  | { op: 'append'; after: string; timing?: Deadline }
  | { op: 'replace'; before: string; after: string; timing?: Deadline }
  | { op: 'delete'; before: string }
  | { op: 'timing'; before: string; timing: Deadline };

function reject(): never {
  throw new MemoryValidationError(
    'Choose a unique heading and one complete, unambiguous memory line',
  );
}

function heading(line: string) {
  return line.match(/^\s*#{1,6}[ \t]+(.+)/)?.[1].trim();
}

export function editMemorySection(
  current: MemoryDocumentContent,
  section: string,
  edit: MemoryLineEdit,
) {
  const lines = current.markdown.split('\n');
  const headings = lines.flatMap((line, i) =>
    heading(line) === section ? [i] : [],
  );
  if (!section.trim() || headings.length !== 1) reject();
  const start = headings[0] + 1;
  let end = start;
  while (end < lines.length && !heading(lines[end])) end++;
  const count = (text: string) =>
    lines.filter((line) => line.trim() === text.trim()).length;
  const before = 'before' in edit ? edit.before : undefined;
  const index = lines.findIndex(
    (line, i) => i >= start && i < end && line.replace(/\r$/, '') === before,
  );
  if (
    before !== undefined &&
    (index < 0 || !before.trim() || count(before) !== 1)
  )
    reject();
  if (
    'after' in edit &&
    (!edit.after.trim() ||
      count(edit.after) ||
      /[\r\n\u2028\u2029]|^\s*#/.test(edit.after))
  )
    reject();
  const previous = current.timing.find(
    (rule) => rule.text.trim() === before?.trim(),
  );
  const timing = current.timing.filter((rule) => rule !== previous);
  const next = edit.op === 'delete' ? undefined : (edit.timing ?? previous);
  if (next && (next.validUntil || next.reviewAfter)) {
    timing.push({ ...next, text: 'after' in edit ? edit.after : edit.before });
  }
  const cr = lines[headings[0]].endsWith('\r') ? '\r' : '';
  if (edit.op === 'append') {
    while (end > start && !lines[end - 1].trim()) end--;
    lines.splice(end, 0, edit.after + (end < lines.length ? cr : ''));
  } else if (edit.op === 'replace') {
    lines[index] = edit.after + (lines[index].endsWith('\r') ? '\r' : '');
  } else if (edit.op === 'delete') {
    lines.splice(index, 1);
  }
  const result = validateMemoryDocument(
    { markdown: lines.join('\n'), timing },
    current.markdown.length,
  );
  if (edit.op === 'timing') {
    const updated = result.timing.find(
      (rule) => rule.text.trim() === before.trim(),
    );
    if (
      previous?.reviewAfter === updated?.reviewAfter &&
      previous?.validUntil === updated?.validUntil
    )
      reject();
  }
  return result;
}

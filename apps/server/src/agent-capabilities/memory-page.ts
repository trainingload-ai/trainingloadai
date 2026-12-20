import {
  hasEditableSection,
  headingInstructions,
  memorySettingsUrl,
  missingSection,
} from './memory-recovery';
import { z } from 'zod';
import type { MemoryDocumentContent } from '@/athlete-memory/domain/memory-document';
import { CapabilitySanitizerService } from './capability-sanitizer.service';
import {
  CapabilityError,
  type AgentCapabilityExecutionContext,
} from './capability.types';
import { McpCursorService } from './mcp-cursor.service';

export const memoryInput = z
  .object({
    section: z.string().trim().min(1).max(256).optional(),
    version: z.number().int().nonnegative().max(2147483647).optional(),
    cursor: z.string().min(1).max(512).optional(),
  })
  .strict();

const index = z.number().int().nonnegative();
export const memoryOutput = z
  .object({
    version: index,
    updatedAt: z.string(),
    markdown: z.string(),
    start: index,
    end: index,
    totalLength: index,
    complete: z.boolean(),
    nextCursor: z.string().nullable(),
    recovery: z
      .object({ message: z.string(), user_action_url: z.string() })
      .strict()
      .optional(),
    timing: z.array(
      z.object({
        start: index,
        end: index,
        validUntil: z.string().optional(),
        reviewAfter: z.string().optional(),
      }),
    ),
  })
  .strict();

function selectSection(markdown: string, section?: string) {
  if (!section) return markdown;
  const headings = [...markdown.matchAll(/^(#{1,6})[ \t]+(.+?)\r?$/gm)];
  const matches = headings.filter((m) => m[2].trim() === section);
  if (matches.length !== 1)
    throw new CapabilityError(
      'INVALID_ARGUMENTS',
      'Use a unique section heading or read the full document.',
    );
  const current = matches[0];
  const following = headings.find(
    (m) => m.index > current.index && m[1].length <= current[1].length,
  );
  return markdown.slice(current.index, following?.index);
}

export function memoryPage(
  context: AgentCapabilityExecutionContext,
  input: z.infer<typeof memoryInput>,
  doc: MemoryDocumentContent & { version: number; updatedAt: Date },
) {
  const sanitizer = new CapabilitySanitizerService();
  const clean = (s: string) => sanitizer.sanitizeText(s, s.length);
  const noSection = !hasEditableSection(doc.markdown);
  if (noSection && input.section) throw missingSection();
  const markdown = selectSection(clean(doc.markdown), input.section);
  const rules = new Map(
    doc.timing.map((rule) => [clean(rule.text).trim(), rule]),
  );
  const timing = [];
  let offset = 0;
  for (const line of markdown.split('\n')) {
    const rule = rules.get(line.trim());
    if (rule)
      timing.push({
        start: offset,
        end: offset + line.length,
        validUntil: rule.validUntil,
        reviewAfter: rule.reviewAfter,
      });
    offset += line.length + 1;
  }
  const cursor = new McpCursorService();
  const subject = JSON.stringify([
    context.userId,
    context.clientId,
    context.authMethod,
    context.credentialVersion,
    [...context.scopes].sort(),
    doc.version,
    input.section,
    markdown,
    timing,
  ]);
  let start: number;
  try {
    if (input.version !== undefined && input.version !== doc.version)
      throw new Error();
    start = cursor.decode(input.cursor, 'memory', subject);
  } catch {
    throw new CapabilityError(
      'RESET_REQUIRED',
      'The document or access changed. Read again without a cursor or version.',
    );
  }
  // Offsets use UTF-16 code units. Limit each string before the generic sanitizer.
  let end = Math.min(start + 3900, markdown.length);
  for (;;) {
    if (end < markdown.length && /[\uD800-\uDBFF]/.test(markdown[end - 1]))
      end--;
    const complete = end === markdown.length;
    const page = {
      version: doc.version,
      updatedAt: doc.updatedAt.toISOString(),
      markdown: markdown.slice(start, end),
      start,
      end,
      totalLength: markdown.length,
      ...(noSection && start === 0
        ? {
            recovery: {
              message: headingInstructions,
              user_action_url: memorySettingsUrl(),
            },
          }
        : {}),
      complete,
      nextCursor: complete ? null : cursor.encode('memory', subject, end),
      timing: timing.filter((t) => t.start < end && t.end > start),
    };
    if (Buffer.byteLength(JSON.stringify(page)) <= 8192) return page;
    end = start + Math.floor((end - start) / 2);
    if (end <= start)
      throw new CapabilityError(
        'OUTPUT_BUDGET_EXCEEDED',
        'The page exceeds its budget.',
      );
  }
}

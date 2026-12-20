import { createHash } from 'node:crypto';
import { McpCursorService } from '../mcp-cursor.service';
import {
  CapabilityError,
  type AgentCapabilityExecutionContext,
} from '../capability.types';

const cursors = new McpCursorService();
const reset = () =>
  new CapabilityError(
    'RESET_REQUIRED',
    'Data, access or filters changed. Repeat the query without a cursor.',
  );
const oversized = () =>
  new CapabilityError(
    'OUTPUT_BUDGET_EXCEEDED',
    'An evidence record exceeds the page budget. Narrow the requested sections.',
  );

// Validate the continuation before any domain read. A second request uses the
// original cutoff, but must still match the current authorization and facts.
export async function evidencePage<T extends { items: unknown[] }>(
  task: string,
  context: AgentCapabilityExecutionContext,
  input: Record<string, unknown> & { cursor?: string },
  read: (asOf: Date) => Promise<T>,
) {
  const { cursor, ...filters } = input;
  const subject = JSON.stringify([
    task,
    context.userId,
    context.clientId,
    context.authMethod,
    context.credentialVersion,
    context.extendedCatalog === true,
    [...context.scopes].sort(),
    filters,
  ]);
  let at = Date.now(),
    start = 0,
    previous: string | undefined;
  if (cursor) {
    try {
      const { offset, snapshot } = cursors.decodeState(
        cursor,
        'evidence',
        subject,
      );
      if (!snapshot) throw reset();
      at = snapshot.at;
      start = offset;
      previous = snapshot.digest;
    } catch {
      throw reset();
    }
  }
  const result = await read(new Date(at));
  const { items } = result;
  const data = {
    ...result,
    totalItems: items.length,
    nextCursor: null as string | null,
  };
  const json = JSON.stringify(data);
  if (!cursor && Buffer.byteLength(json) <= 8192) return data;
  const digest = createHash('sha256')
    .update(subject)
    .update(json)
    .digest('base64url');
  if (cursor && (previous !== digest || start >= items.length)) throw reset();
  const encode = (offset: number) =>
    cursors.encode('evidence', subject, offset, { at, digest });
  let budget =
    8192 -
    Buffer.byteLength(
      JSON.stringify({ ...data, items: [], nextCursor: encode(items.length) }),
    );
  let end = start;
  while (end < items.length) {
    const bytes =
      Buffer.byteLength(JSON.stringify(items[end])) + (end === start ? 0 : 1);
    if (bytes > budget) break;
    budget -= bytes;
    end++;
  }
  if (end === start) throw oversized();
  data.items = items.slice(start, end);
  data.nextCursor = end === items.length ? null : encode(end);
  return data;
}

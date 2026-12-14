import { AiUsageKind } from '@prisma/client';

type ToolUseBlock = {
  type: 'tool_use';
  id?: string;
  name?: string;
  input?: unknown;
};

type ToolResultBlock = {
  type: 'tool_result';
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
};

type ContentBlock = ToolUseBlock | ToolResultBlock | { type: string; [key: string]: unknown };

type StructuredMessageEvent = {
  type: 'assistant' | 'user';
  message: {
    content: Array<ContentBlock>;
  };
};

const PLAN_ADJUSTMENT_TOOLS = new Set([
  'present_plan_workout_adjustment_draft',
  'coach_decision_apply',
]);

const PLAN_CALENDAR_EDIT_TOOLS = new Set([
  'plan.calendar_edit',
  'plan_calendar_edit',
]);

const ADJUSTMENT_EDIT_KINDS = new Set([
  'MOVE',
  'UPDATE',
  'DELETE',
  'POSTPONE',
  'CANCEL_DRAFT_ITEM',
]);

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseToolResultPayload(content: unknown): Record<string, unknown> | null {
  if (typeof content === 'string') {
    try {
      return asRecord(JSON.parse(content));
    } catch {
      return null;
    }
  }
  return asRecord(content);
}

function classifyCalendarEditCall(
  input: unknown,
  result: ToolResultBlock | undefined,
): { hasAdd: boolean; hasAdjust: boolean } {
  if (result?.is_error === true) {
    return { hasAdd: false, hasAdjust: false };
  }
  const inputRec = asRecord(input);
  const resultRec = parseToolResultPayload(result?.content);
  if (resultRec && resultRec.ok === false) {
    return { hasAdd: false, hasAdjust: false };
  }

  const rawAction = String(
    inputRec?.action ?? resultRec?.requestedAction ?? '',
  )
    .trim()
    .toUpperCase();

  if (rawAction === 'READ' || rawAction === 'RESUME' || rawAction === 'REVIEW') {
    return { hasAdd: false, hasAdjust: false };
  }

  let hasAdd = false;
  let hasAdjust = false;

  if (rawAction === 'CANCEL_DRAFT_ITEM' || rawAction === 'UNDO') {
    hasAdjust = true;
  }

  if (inputRec) {
    if (asRecord(inputRec.operation)) {
      hasAdjust = true;
    }
    if (Array.isArray(inputRec.edits)) {
      for (const edit of inputRec.edits) {
        const kind = String(asRecord(edit)?.kind ?? '')
          .trim()
          .toUpperCase();
        if (kind === 'ADD') hasAdd = true;
        else if (ADJUSTMENT_EDIT_KINDS.has(kind)) hasAdjust = true;
      }
    }
  }

  if (!hasAdd && !hasAdjust && resultRec) {
    const items = Array.isArray(resultRec.items) ? resultRec.items : [];
    for (const item of items) {
      const rec = asRecord(item);
      const kind = String(rec?.kind ?? rec?.changeType ?? '')
        .trim()
        .toUpperCase();
      if (kind === 'ADD' || kind === 'CREATE') hasAdd = true;
      else if (ADJUSTMENT_EDIT_KINDS.has(kind)) hasAdjust = true;
    }
  }

  return { hasAdd, hasAdjust };
}

/** Classifies the delivered coach operation from the tools actually used. */
export function resolveCoachUsageKind(
  events: Array<StructuredMessageEvent | { type: string }>,
): AiUsageKind {
  const toolResultsById = new Map<string, ToolResultBlock>();
  const toolUses: ToolUseBlock[] = [];

  for (const event of events) {
    if (event.type === 'user' && 'message' in event && Array.isArray(event.message?.content)) {
      for (const block of event.message.content) {
        if (block.type === 'tool_result' && typeof block.tool_use_id === 'string') {
          toolResultsById.set(block.tool_use_id, block as ToolResultBlock);
        }
      }
    } else if (
      event.type === 'assistant' &&
      'message' in event &&
      Array.isArray(event.message?.content)
    ) {
      for (const block of event.message.content) {
        if (block.type === 'tool_use') {
          toolUses.push(block as ToolUseBlock);
        }
      }
    }
  }

  const toolNames = toolUses.map((block) => String(block.name ?? '').trim());

  if (toolNames.includes('present_coach_plan_draft')) {
    return AiUsageKind.PLAN_GENERATION;
  }
  if (
    toolNames.some(
      (name) =>
        PLAN_ADJUSTMENT_TOOLS.has(name) || name.startsWith('mutation_plan_'),
    )
  ) {
    return AiUsageKind.PLAN_ADJUSTMENT;
  }

  let calendarHasAdd = false;
  let calendarHasAdjust = false;
  for (const block of toolUses) {
    const name = String(block.name ?? '').trim();
    if (!PLAN_CALENDAR_EDIT_TOOLS.has(name)) continue;
    const result =
      typeof block.id === 'string' ? toolResultsById.get(block.id) : undefined;
    const classified = classifyCalendarEditCall(block.input, result);
    if (classified.hasAdd) calendarHasAdd = true;
    if (classified.hasAdjust) calendarHasAdjust = true;
  }

  if (calendarHasAdjust) {
    return AiUsageKind.PLAN_ADJUSTMENT;
  }
  if (calendarHasAdd) {
    return AiUsageKind.PLAN_GENERATION;
  }

  return AiUsageKind.COACH_CHAT;
}

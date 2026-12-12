import type { AbstractIntlMessages } from "next-intl";

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Pick a subset of namespaces or dotted sub-paths from the full locale message
 * catalog without mutating the source object.
 */
export function pickMessages(
  messages: AbstractIntlMessages,
  paths: readonly string[],
): AbstractIntlMessages {
  const result: Record<string, unknown> = {};

  for (const rawPath of paths) {
    const parts = rawPath.split(".").filter(Boolean);
    if (parts.length === 0) continue;

    let cursor: unknown = messages;
    let found = true;
    for (const part of parts) {
      if (isPlainRecord(cursor) && Object.hasOwn(cursor, part)) {
        cursor = cursor[part];
      } else {
        found = false;
        break;
      }
    }
    if (!found || cursor === undefined) continue;

    let target = result;
    for (let index = 0; index < parts.length - 1; index += 1) {
      const part = parts[index];
      const existing = target[part];
      if (!isPlainRecord(existing)) {
        target[part] = {};
      }
      target = target[part] as Record<string, unknown>;
    }

    const leafKey = parts[parts.length - 1];
    const existingLeaf = target[leafKey];
    if (isPlainRecord(existingLeaf) && isPlainRecord(cursor)) {
      target[leafKey] = mergeMessages(
        existingLeaf as AbstractIntlMessages,
        cursor as AbstractIntlMessages,
      );
    } else {
      target[leafKey] = cursor;
    }
  }

  return result as AbstractIntlMessages;
}

/**
 * Deep-merge route-level messages into parent provider messages so partial
 * shell namespaces (e.g. a single label in TopBar) cleanly extend into full
 * namespaces when entering a dedicated route subtree.
 */
export function mergeMessages(
  base: AbstractIntlMessages,
  extra: AbstractIntlMessages,
): AbstractIntlMessages {
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    const prev = merged[key];
    if (isPlainRecord(prev) && isPlainRecord(value)) {
      merged[key] = mergeMessages(
        prev as AbstractIntlMessages,
        value as AbstractIntlMessages,
      );
    } else {
      merged[key] = value;
    }
  }
  return merged as AbstractIntlMessages;
}

import { Injectable } from '@nestjs/common';
import { CapabilityError } from './capability.types';

const UNSAFE_TEXT =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

export function sanitizeCapabilityText(value: string, maxLength = 4_000) {
  return value.replace(UNSAFE_TEXT, '').slice(0, maxLength);
}

@Injectable()
export class CapabilitySanitizerService {
  sanitize<T>(value: T): T {
    return this.walk(value, new Set(), { remaining: 100_000 }) as T;
  }

  sanitizeText(value: string, maxLength = 4_000) {
    return sanitizeCapabilityText(value, maxLength);
  }

  private walk(
    value: unknown,
    path: Set<object>,
    budget: { remaining: number },
  ): unknown {
    if (--budget.remaining < 0 || path.size > 64) {
      throw new CapabilityError(
        'OUTPUT_BUDGET_EXCEEDED',
        'The capability result is too large or deeply nested.',
      );
    }
    if (typeof value === 'string') return this.sanitizeText(value);
    if (value == null || typeof value !== 'object') return value;
    if (value instanceof Date) return value.toISOString();
    // Only ancestors form cycles. Sibling platform results often share an error.
    if (path.has(value)) return null;
    path.add(value);
    try {
      if (Array.isArray(value))
        return value.map((item) => this.walk(item, path, budget));
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          this.walk(item, path, budget),
        ]),
      );
    } finally {
      path.delete(value);
    }
  }
}

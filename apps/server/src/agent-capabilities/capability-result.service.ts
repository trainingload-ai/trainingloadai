import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { CapabilitySanitizerService } from './capability-sanitizer.service';
import { buildActionableErrorMetadata } from './capability-error-contract';
import {
  CapabilityError,
  type AgentCapabilityCallResult,
  type AgentCapabilityDefinition,
} from './capability.types';

const DEFAULT_OUTPUT_BUDGET_BYTES = 128 * 1024;

@Injectable()
export class CapabilityResultService {
  constructor(private readonly sanitizer: CapabilitySanitizerService) {}

  success(
    definition: AgentCapabilityDefinition,
    rawOutput: unknown,
  ): AgentCapabilityCallResult {
    const sanitized = this.sanitizer.sanitize(rawOutput);
    const parsed = definition.outputSchema.safeParse(sanitized);
    if (!parsed.success) {
      throw new CapabilityError(
        'INVALID_CAPABILITY_OUTPUT',
        'The capability returned data that does not match its public contract.',
      );
    }

    const structuredContent = JSON.parse(JSON.stringify(parsed.data)) as Record<
      string,
      unknown
    >;
    const text = JSON.stringify(structuredContent);
    const budget = definition.outputBudgetBytes ?? DEFAULT_OUTPUT_BUDGET_BYTES;
    if (Buffer.byteLength(text, 'utf8') > budget) {
      throw new CapabilityError(
        'OUTPUT_BUDGET_EXCEEDED',
        `The capability result exceeded its ${budget}-byte output budget.`,
      );
    }

    return {
      content: [{ type: 'text', text }],
      structuredContent,
      _meta: { 'trainingload/untrustedData': true },
    };
  }

  error(
    code: string,
    message: string,
    meta?: Record<string, unknown>,
    details?: Record<string, unknown>,
  ): AgentCapabilityCallResult {
    const actionable = buildActionableErrorMetadata(code, details);
    const structuredContent = {
      error: {
        ...actionable,
        code,
        message,
        ...details,
      },
    };
    return {
      content: [{ type: 'text', text: message }],
      structuredContent,
      isError: true,
      ...(meta ? { _meta: meta } : {}),
    };
  }

  validationMessage(error: z.ZodError) {
    return error.issues
      .slice(0, 4)
      .map((issue) => {
        const path = issue.path.length ? issue.path.join('.') : 'input';
        return `${path}: ${issue.message}`;
      })
      .join('; ');
  }
}

import { Logger } from '@nestjs/common';
import type { I18nService } from 'nestjs-i18n';
import {
  CoachDsmlLeakStreamGuard,
  containsCoachDsmlLeak,
  createCoachDsmlLeakStreamGuard,
  findCoachDsmlLeak,
  findPotentialCoachDsmlPrefixStart,
  sanitizeCoachDsmlLeakForDisplay,
  stripCoachDsmlLeak,
  stripTrailingCoachDsmlPrefix,
  type CoachDsmlLeakKind,
  type CoachDsmlLeakMatch,
  type CoachDsmlStreamPushResult,
} from '@shared/coach-dsml-leak';

export {
  CoachDsmlLeakStreamGuard,
  containsCoachDsmlLeak,
  createCoachDsmlLeakStreamGuard,
  findCoachDsmlLeak,
  findPotentialCoachDsmlPrefixStart,
  sanitizeCoachDsmlLeakForDisplay,
  stripCoachDsmlLeak,
  stripTrailingCoachDsmlPrefix,
  type CoachDsmlLeakKind,
  type CoachDsmlLeakMatch,
  type CoachDsmlStreamPushResult,
};

export const MAX_COACH_DSML_CORRECTION_RETRIES = 1;

export const COACH_DSML_LEAK_ERROR_CATEGORY = 'model_format_blocked' as const;

export const COACH_DSML_LEAK_FALLBACK_I18N_KEY =
  'common.coachRuntime.dsmlLeakFallback' as const;

export const COACH_DSML_LEAK_FALLBACK_DEFAULT_EN =
  'The model encountered a formatting issue while generating the reply, so it was automatically blocked. Please try again or click regenerate.';

export const COACH_DSML_CORRECTION_SYSTEM_INSTRUCTION =
  '\n\nCRITICAL FORMAT CORRECTION: Your previous draft emitted raw internal XML/DSML tool-call markup as plain text, which was blocked and discarded. Never output raw tool-call tags, angle-bracket pipe markers, or pseudo-XML invoke/parameter blocks in visible text. If you still need to run a tool, invoke it strictly through the native structured function-calling interface; otherwise reply directly to the athlete in clean natural language.';

export const COACH_DSML_DELIVERY_ONLY_CORRECTION_SYSTEM_INSTRUCTION =
  '\n\nCRITICAL FORMAT CORRECTION: Your previous draft emitted raw internal XML/DSML tool-call markup as plain text, which was blocked and discarded. Never output raw tool-call tags, angle-bracket pipe markers, or pseudo-XML invoke/parameter blocks in visible text. Tool calls are disabled for this final response—reply directly to the athlete in clean natural language summarizing the completed or staged changes.';

/**
 * Extract a substantive natural-language answer that appeared before a leaked
 * DSML fragment so a corrective retry that already wrote a valid answer before
 * appending a stray tool tag can be delivered safely instead of failing empty.
 */
export function extractUsableTextBeforeDsmlLeak(text: string): string | null {
  const cleaned = stripCoachDsmlLeak(String(text ?? '')).trim();
  if (!cleaned) return null;
  if (containsCoachDsmlLeak(cleaned)) return null;
  // Reject short tool-announcement preambles ending with a colon (e.g. "Let me check:").
  if (/[:：]\s*$/.test(cleaned) && cleaned.length < 120) return null;
  const cjkCount = (cleaned.match(/[\u4e00-\u9fff]/g) ?? []).length;
  if (cleaned.length < 24 && cjkCount < 12) return null;
  return cleaned;
}

const DEFAULT_LOGGER = new Logger('CoachDsmlLeakGuard');

export function resolveCoachDsmlLeakFallbackCopy(args: {
  i18n?: Pick<I18nService, 't'>;
  lang?: string;
}): string {
  const translated = args.i18n?.t(COACH_DSML_LEAK_FALLBACK_I18N_KEY, {
    lang: args.lang ?? 'en',
  });
  if (typeof translated === 'string' && translated.trim()) {
    return translated.trim();
  }
  return COACH_DSML_LEAK_FALLBACK_DEFAULT_EN;
}

export function sanitizeDsmlSampleForLog(sample: string): string {
  // Keep only the short structural prefix (tag/token/tool name) and strip
  // parameter values so private user data is never logged.
  const compact = String(sample ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  const truncatedAtValue = compact.replace(
    /(parameter\b[^>]*>)[\s\S]*$/i,
    '$1[omitted]',
  );
  return truncatedAtValue.slice(0, 96);
}

export function logCoachDsmlLeakWarning(args: {
  logger?: Pick<Logger, 'warn'>;
  source: 'tool_loop' | 'client_output_guard';
  model?: string;
  step?: number;
  sessionId?: string;
  kind?: CoachDsmlLeakKind;
  retryAttempt?: number;
  samplePrefix?: string;
}): void {
  const targetLogger = args.logger ?? DEFAULT_LOGGER;
  const safeSample = sanitizeDsmlSampleForLog(args.samplePrefix ?? '');
  targetLogger.warn(
    `[AI][coach][dsml_leak] blocked source=${args.source} model=${args.model ?? 'unknown'} step=${args.step ?? 0} sessionId=${args.sessionId || 'none'} kind=${args.kind ?? 'dsml_tag'} retryAttempt=${args.retryAttempt ?? 0} sample="${safeSample}"`,
  );
}

import type { I18nService } from 'nestjs-i18n';
import type { CoachUiStreamYield } from './coach-ui-message-stream';
import { COACH_STEP_BUDGET_EXHAUSTED_ERROR_CODE } from '@shared/coach-turn-error';
import {
  coachAssistantBlockIsUiSurface,
  coachSsePayloadForModelUnavailable,
  coachSsePayloadForStepBudgetExhausted,
} from './coach-message.util';
import { sanitizeCoachPublicSummary } from './coach-public-summary';
import {
  containsCoachDsmlLeak,
  createCoachDsmlLeakStreamGuard,
  logCoachDsmlLeakWarning,
  resolveCoachDsmlLeakFallbackCopy,
} from './coach-dsml-leak-guard';

/**
 * Per-turn client output contract shared by typed SSE and UIMessage streams.
 * A successful terminal is valid only after visible text or a renderable card.
 * Also applies a real-time DSML / raw tool-call leak stream buffer before SSE
 * emission so leaked markup can never flash to the client.
 */
export class CoachClientOutputGuard {
  private visibleText = '';
  private hasVisibleSurface = false;
  private hasTerminalResult = false;
  private readonly dsmlGuard = createCoachDsmlLeakStreamGuard();
  private dsmlLeakDetected = false;
  private lastTextDeltaMeta: {
    modelStepId?: string;
    placement?: 'activity' | 'answer';
  } = {};

  constructor(
    private readonly i18n: I18nService,
    private readonly lang: string,
    private readonly logContext?: { model?: string; sessionId?: string },
  ) {}

  get hasDsmlLeak(): boolean {
    return this.dsmlLeakDetected;
  }

  /**
   * Flushes any safe buffered tail (for example a trailing literal `<` at the
   * end of a text segment) before a card or terminal event is emitted.
   */
  flushPendingText(): CoachUiStreamYield | null {
    const tail = this.dsmlGuard.flush();
    if (!tail) return null;
    this.visibleText += tail;
    return {
      type: 'stream_event',
      event: {
        type: 'text_delta',
        text: tail,
        ...(this.lastTextDeltaMeta.modelStepId
          ? { modelStepId: this.lastTextDeltaMeta.modelStepId }
          : {}),
        ...(this.lastTextDeltaMeta.placement
          ? { placement: this.lastTextDeltaMeta.placement }
          : {}),
      },
    };
  }

  handle(event: CoachUiStreamYield): CoachUiStreamYield | null {
    if (event.type === 'activity') {
      const { publicSummary: candidate, ...activity } = event.activity;
      const publicSummary =
        activity.kind === 'analysis'
          ? sanitizeCoachPublicSummary(candidate, this.lang)
          : undefined;
      return {
        type: 'activity',
        activity: { ...activity, ...(publicSummary ? { publicSummary } : {}) },
      };
    }
    if (
      event.type === 'stream_event' &&
      event.event.type === 'reasoning_delta'
    ) {
      return null;
    }

    if (event.type === 'stream_event' && event.event.type === 'text_delta') {
      this.lastTextDeltaMeta = {
        modelStepId: event.event.modelStepId,
        placement: event.event.placement,
      };
      const checked = this.dsmlGuard.push(event.event.text);
      if (checked.newlyDetected) {
        this.dsmlLeakDetected = true;
        logCoachDsmlLeakWarning({
          source: 'client_output_guard',
          model: this.logContext?.model,
          sessionId: this.logContext?.sessionId,
          kind: checked.kind,
          samplePrefix: checked.samplePrefix,
        });
      }
      if (!checked.safeText) {
        return null;
      }
      this.visibleText += checked.safeText;
      if (checked.safeText === event.event.text) {
        return event;
      }
      return {
        ...event,
        event: {
          ...event.event,
          text: checked.safeText,
        },
      };
    }

    if (event.type === 'assistant') {
      this.hasVisibleSurface ||= event.message.content.some(
        (block) =>
          block.type === 'tool_use' && coachAssistantBlockIsUiSurface(block),
      );
      return event;
    }

    if (event.type !== 'result') return event;

    this.hasTerminalResult = true;
    if (event.is_error) {
      return event;
    }
    if (
      this.dsmlLeakDetected &&
      this.visibleText.trim().length === 0 &&
      !this.hasVisibleSurface
    ) {
      return this.dsmlLeakFallbackResult(event.usage);
    }
    if (this.visibleText.trim().length > 0 || this.hasVisibleSurface) {
      if (
        this.dsmlLeakDetected &&
        typeof event.result === 'string' &&
        containsCoachDsmlLeak(event.result)
      ) {
        return {
          ...event,
          result: this.visibleText,
        };
      }
      return event;
    }

    if (event.error_code === COACH_STEP_BUDGET_EXHAUSTED_ERROR_CODE) {
      return this.stepBudgetExhaustedResult(event.usage);
    }

    return this.emptyResponseResult(event.usage);
  }

  missingTerminalResult(): CoachUiStreamYield | null {
    if (this.hasTerminalResult) return null;
    this.hasTerminalResult = true;
    if (
      this.dsmlLeakDetected &&
      this.visibleText.trim().length === 0 &&
      !this.hasVisibleSurface
    ) {
      return this.dsmlLeakFallbackResult();
    }
    return this.emptyResponseResult();
  }

  private dsmlLeakFallbackResult(usage?: unknown): CoachUiStreamYield {
    return {
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      error_code: 'business',
      result: resolveCoachDsmlLeakFallbackCopy({
        i18n: this.i18n,
        lang: this.lang,
      }),
      ...(usage !== undefined ? { usage } : {}),
    };
  }

  private stepBudgetExhaustedResult(usage?: unknown): CoachUiStreamYield {
    const fallback = coachSsePayloadForStepBudgetExhausted({
      i18n: this.i18n,
      lang: this.lang,
    });
    return {
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      error_code: fallback.error_code,
      result: fallback.result,
      ...(usage !== undefined ? { usage } : {}),
    };
  }

  private emptyResponseResult(usage?: unknown): CoachUiStreamYield {
    const fallback = coachSsePayloadForModelUnavailable({
      i18n: this.i18n,
      lang: this.lang,
    });
    return {
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      error_code: fallback.error_code,
      result: fallback.result,
      ...(usage !== undefined ? { usage } : {}),
    };
  }
}

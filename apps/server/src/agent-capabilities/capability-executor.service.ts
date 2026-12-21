import { retiredNames } from './retired-writes';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { CapabilityCatalogService } from './capability-catalog.service';
import { CapabilityPolicyService } from './capability-policy.service';
import { CapabilityResultService } from './capability-result.service';
import { CapabilityAuditService } from './capability-audit.service';
import { CapabilityGuardService } from './capability-guard.service';
import { CapabilityObservabilityService } from './capability-observability.service';
import {
  isBusinessMcpTool,
  MCP_ANALYTICS_PORT,
  type McpAnalyticsPort,
} from './ports/mcp-analytics.port';
import { buildPersonalTokenScopeError } from './auth/mcp-access-token.constants';
import {
  CapabilityError,
  type AgentCapabilityCallResult,
  type AgentCapabilityContext,
  type AgentCapabilityDefinition,
} from './capability.types';

const DEFAULT_TIMEOUT_MS = 8_000;

@Injectable()
export class CapabilityExecutorService {
  private readonly logger = new Logger(CapabilityExecutorService.name);

  constructor(
    private readonly catalog: CapabilityCatalogService,
    private readonly policy: CapabilityPolicyService,
    private readonly results: CapabilityResultService,
    private readonly guard: CapabilityGuardService,
    private readonly audit: CapabilityAuditService,
    private readonly observability: CapabilityObservabilityService,
    @Optional()
    @Inject(MCP_ANALYTICS_PORT)
    private readonly mcpAnalytics?: McpAnalyticsPort,
  ) {}

  async call(
    name: string,
    input: Record<string, unknown> | undefined,
    context: AgentCapabilityContext,
  ): Promise<AgentCapabilityCallResult> {
    const definition = this.catalog.get(name);
    if (!definition) {
      if (retiredNames.has(name))
        await this.audit.record({
          context: { ...context, requestId: undefined },
          toolName: name,
          input: {},
          outcome: 'error',
          errorCode: 'TOOL_NOT_FOUND',
          durationMs: 0,
          outputBytes: 0,
        });
      return this.results.error(
        'TOOL_NOT_FOUND',
        'Unknown tool. Refresh the tool list.',
      );
    }

    const activeCall = this.observability.start(name, context);
    let result: AgentCapabilityCallResult;
    let errorCode: string | undefined;
    try {
      result = await this.executeAuthorized(definition, input, context);
      errorCode = this.errorCode(result);
      if (!errorCode && definition.annotations?.readOnlyHint === false) {
        const status = result.structuredContent?.status;
        if (status === 'partial_success') errorCode = 'PARTIAL_SUCCESS';
        if (status === 'failed') errorCode = 'WRITE_FAILED';
      }
    } catch (error) {
      if (error instanceof CapabilityError) {
        errorCode = error.code;
        const writeConflict =
          error.code === 'CONFLICT' &&
          definition.name !== 'update_athlete_memory';
        result = this.results.error(
          error.code,
          error.message,
          error.retryAfterSeconds
            ? { 'trainingload/retryAfter': error.retryAfterSeconds }
            : undefined,
          error.retryAfterSeconds
            ? { retryAfterSeconds: error.retryAfterSeconds }
            : writeConflict
              ? {
                  category: 'user_action_required',
                  agent_next_action:
                    'verify_current_plan_and_delivery_before_any_retry',
                }
              : undefined,
        );
      } else {
        errorCode = 'CAPABILITY_FAILED';
        this.logger.error(
          `MCP capability ${name} failed`,
          error instanceof Error &&
            name !== 'apply_memory_change' &&
            name !== 'propose_memory_change' &&
            name !== 'get_change_status'
            ? error.stack
            : undefined,
        );
        result = this.results.error(
          errorCode,
          'The query failed. Please try again later.',
        );
      }
    }

    const outputBytes = Buffer.byteLength(
      result.content.map((item) => item.text).join(''),
      'utf8',
    );
    const outcome = result.isError || errorCode ? 'error' : 'success';
    const report =
      name === 'review_training' && outcome === 'success'
        ? result.structuredContent
        : undefined;
    const durationMs = this.observability.end(activeCall, {
      ...(report
        ? {
            reviewSections: {
              activities: !!report.activities,
              load: !!report.load,
              plan: !!report.plan,
              comparison: !!report.comparison,
              more: !!report.nextCursor,
            },
          }
        : {}),
      toolName: name,
      outcome,
      outputBytes,
    });
    const audit = this.audit.record({
      context,
      toolName: name,
      input: input ?? {},
      outcome,
      errorCode,
      durationMs,
      outputBytes,
    });
    // A blocked audit write must not make a shared admission failure unbounded.
    if (errorCode === 'CAPABILITY_BUSY') void audit.catch(() => undefined);
    else await audit;
    if (this.mcpAnalytics) {
      void Promise.resolve()
        .then(() =>
          this.mcpAnalytics?.trackToolCalled({
            userId: context.userId,
            clientId: context.clientId,
            tokenId: context.tokenId,
            clientName: context.clientName,
            userAgent: context.userAgent,
            toolName: name,
            authMethod: context.authMethod ?? 'oauth2',
            outcome,
            errorCode,
            durationMs,
            requestId: context.requestId,
            isBusinessTool: isBusinessMcpTool(name),
          }),
        )
        .catch(() => undefined);
    }
    return result;
  }

  private async executeAuthorized(
    definition: AgentCapabilityDefinition,
    input: Record<string, unknown> | undefined,
    context: AgentCapabilityContext,
  ) {
    const decision = this.policy.evaluate(definition, context, input);
    if (decision.allowed === false) {
      if (decision.code === 'INSUFFICIENT_SCOPE') {
        const missingScopes = decision.missingScopes ?? [];
        if (context.authMethod === 'personal_access_token') {
          const patError = buildPersonalTokenScopeError(missingScopes);
          return this.results.error(
            'INSUFFICIENT_SCOPE',
            patError.message,
            undefined,
            patError.details,
          );
        }
        return this.results.error(
          'INSUFFICIENT_SCOPE',
          `Missing required scopes: ${missingScopes.join(', ')}`,
          { 'mcp/www_authenticate': [context.authChallenge(missingScopes)] },
          { requiredScopes: missingScopes },
        );
      }
      return this.results.error(
        'CAPABILITY_NOT_AVAILABLE',
        'This capability is not available for the current account or client.',
      );
    }

    const parsed = definition.inputSchema.safeParse(input ?? {});
    if (!parsed.success) {
      return this.results.error(
        'INVALID_ARGUMENTS',
        this.results.validationMessage(parsed.error),
      );
    }

    if (context.requestSignal?.aborted)
      throw new CapabilityError(
        'CAPABILITY_CANCELLED',
        'The capability call was cancelled by the client.',
      );
    const lease = await this.guard.enter(definition, context);
    if (context.requestSignal?.aborted) {
      await lease.release();
      throw new CapabilityError(
        'CAPABILITY_CANCELLED',
        'The capability call was cancelled by the client.',
      );
    }
    const controller = new AbortController();
    const timeoutMs = definition.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    let abortCode: 'CAPABILITY_CANCELLED' | 'CAPABILITY_TIMEOUT' =
      'CAPABILITY_TIMEOUT';
    const cancelFromRequest = () => {
      abortCode = 'CAPABILITY_CANCELLED';
      controller.abort();
    };
    if (context.requestSignal?.aborted) cancelFromRequest();
    context.requestSignal?.addEventListener('abort', cancelFromRequest, {
      once: true,
    });
    const timer = setTimeout(() => {
      abortCode = 'CAPABILITY_TIMEOUT';
      controller.abort();
    }, timeoutMs);
    const execution = Promise.resolve().then(async () => {
      const run = () =>
        this.execute(definition, context, parsed.data, controller.signal);
      const args = parsed.data as Record<string, unknown>;
      if (
        definition.annotations?.readOnlyHint === false &&
        typeof args.idempotencyKey === 'string'
      ) {
        return this.guard.runPlanWrite(
          context,
          definition.name,
          args,
          async () => {
            if (controller.signal.aborted) throw rejectAbort();
            const raw = await run();
            return this.results.success(definition, raw).structuredContent!;
          },
        );
      }
      return run();
    });
    const settledExecution = execution.finally(lease.release);
    const rejectAbort = () =>
      new CapabilityError(
        abortCode,
        abortCode === 'CAPABILITY_CANCELLED'
          ? 'The capability call was cancelled by the client.'
          : `The capability exceeded its ${timeoutMs}ms time limit.`,
        abortCode === 'CAPABILITY_TIMEOUT' ? 1 : undefined,
      );
    const aborted = new Promise<never>((_, reject) => {
      const onAbort = () => reject(rejectAbort());
      if (controller.signal.aborted) {
        onAbort();
        return;
      }
      controller.signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      const output = await Promise.race([settledExecution, aborted]);
      return this.results.success(definition, output);
    } finally {
      clearTimeout(timer);
      context.requestSignal?.removeEventListener('abort', cancelFromRequest);
      // Keep the seat while an aborted query winds down. Its last heartbeat
      // expires even when the underlying promise never settles.
      if (controller.signal.aborted) lease.stopRenewing();
      void settledExecution.catch(() => undefined);
    }
  }

  private errorCode(result: AgentCapabilityCallResult) {
    const error = result.structuredContent?.error;
    if (!error || typeof error !== 'object') return undefined;
    const code = (error as Record<string, unknown>).code;
    return typeof code === 'string' ? code : undefined;
  }

  private execute(
    definition: AgentCapabilityDefinition,
    context: AgentCapabilityContext,
    input: unknown,
    signal: AbortSignal,
  ) {
    return definition.execute(
      { ...context, signal },
      input as Record<string, unknown>,
    );
  }
}

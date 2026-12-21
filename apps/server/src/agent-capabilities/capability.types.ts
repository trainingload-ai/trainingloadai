import type { z } from 'zod';

export type AgentCapabilityContext = {
  userId: string;
  clientId: string | null;
  clientName?: string;
  userAgent?: string;
  scopes: string[];
  authMethod?: 'oauth2' | 'personal_access_token';
  entitlements?: string[];
  requestId?: string;
  credentialVersion?: string;
  tokenId?: string;
  source?: 'actions' | 'mcp';
  extendedCatalog?: boolean;
  requestSignal?: AbortSignal;
  authChallenge: (requiredScopes: string[]) => string;
};

export type AgentCapabilitySecurityScheme = {
  type: 'oauth2';
  scopes: string[];
};

export type AgentCapabilityAnnotations = {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
};

export type AgentCapabilityRateLimit = {
  userPerMinute?: number;
  clientPerMinute?: number;
  toolPerMinute?: number;
  maxUserConcurrency?: number;
  maxToolConcurrency?: number;
};

export type AgentCapabilityTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  annotations: AgentCapabilityAnnotations;
  securitySchemes: AgentCapabilitySecurityScheme[];
  _meta: Record<string, unknown>;
};

export type AgentCapabilityExecutionContext = AgentCapabilityContext & {
  signal: AbortSignal;
};

export type AgentCapabilityDefinition<
  TInput extends z.ZodType = z.ZodType,
  TOutput extends z.ZodType = z.ZodType,
> = {
  name: string;
  title: string;
  description: string;
  inputSchema: TInput;
  outputSchema: TOutput;
  requiredScopes: readonly string[];
  anyOfScopes?: readonly string[];
  inputScopes?: (
    input: Record<string, unknown>,
    granted: readonly string[],
  ) => readonly string[];
  requiredEntitlements?: readonly string[];
  /** Tool behavioral annotations; defaults to read-only, non-destructive, idempotent, closed-world. */
  annotations?: Partial<AgentCapabilityAnnotations>;
  /** Optional stricter per-tool rate/concurrency limits (e.g. for outbound platform sync). */
  rateLimit?: AgentCapabilityRateLimit;
  /** Advertise this tool before its optional scope is granted so clients can trigger step-up OAuth. */
  advertiseForScopeUpgrade?: boolean;
  timeoutMs?: number;
  outputBudgetBytes?: number;
  enabledByDefault?: boolean;
  extendedOnly?: boolean;
  execute: (
    context: AgentCapabilityExecutionContext,
    input: z.output<TInput>,
  ) => Promise<z.input<TOutput>>;
};

export type AgentCapabilityProvider = {
  definitions(): AgentCapabilityDefinition[];
};

export type AgentCapabilityCallResult = {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
  _meta?: Record<string, unknown>;
};

export class CapabilityError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'CapabilityError';
  }
}

export class CapabilityInputError extends CapabilityError {
  constructor(message: string) {
    super('INVALID_ARGUMENTS', message);
    this.name = 'CapabilityInputError';
  }
}

export class CapabilityNotFoundError extends CapabilityError {
  constructor(message: string) {
    super('NOT_FOUND', message);
    this.name = 'CapabilityNotFoundError';
  }
}

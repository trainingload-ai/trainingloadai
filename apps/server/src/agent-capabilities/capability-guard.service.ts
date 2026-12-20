import { Inject, Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import {
  InMemoryCapabilityAdmissionStore,
  PostgresCapabilityAdmissionStore,
  isPGliteDialect,
} from './capability-admission.store';
import { runPlanWriteOnce } from './plan-write-receipt';
import type {
  AgentCapabilityContext,
  AgentCapabilityDefinition,
} from './capability.types';
import {
  CAPABILITY_ADMISSION_STORE,
  type CapabilityAdmissionStore,
  type CapabilityRateWindowConfig,
} from './ports/agent-capabilities-extensions.port';

const RATE_WINDOW_MS = 60_000;

@Injectable()
export class CapabilityGuardService {
  private readonly fallbackStore: CapabilityAdmissionStore;

  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    @Inject(CAPABILITY_ADMISSION_STORE)
    private readonly admissionStore?: CapabilityAdmissionStore,
  ) {
    this.fallbackStore = isPGliteDialect()
      ? new InMemoryCapabilityAdmissionStore()
      : new PostgresCapabilityAdmissionStore(prisma);
  }

  runPlanWrite(
    context: AgentCapabilityContext,
    toolName: string,
    input: Record<string, unknown>,
    write: () => Promise<Record<string, unknown>>,
  ) {
    return runPlanWriteOnce(this.prisma, context, toolName, input, write);
  }

  async enter(
    definition: AgentCapabilityDefinition,
    context: AgentCapabilityContext,
  ) {
    const toolName = definition.name;
    const isWriteTool = definition.annotations?.readOnlyHint === false;
    const defaultUserRate =
      definition.rateLimit?.userPerMinute ??
      this.numberEnv(
        isWriteTool
          ? 'MCP_WRITE_RATE_LIMIT_USER_PER_MINUTE'
          : 'MCP_RATE_LIMIT_USER_PER_MINUTE',
        isWriteTool ? 20 : 60,
      );
    const defaultClientRate =
      definition.rateLimit?.clientPerMinute ??
      this.numberEnv(
        isWriteTool
          ? 'MCP_WRITE_RATE_LIMIT_CLIENT_PER_MINUTE'
          : 'MCP_RATE_LIMIT_CLIENT_PER_MINUTE',
        isWriteTool ? 120 : 300,
      );
    const defaultToolRate =
      definition.rateLimit?.toolPerMinute ??
      this.numberEnv(
        `MCP_RATE_LIMIT_TOOL_${toolName.toUpperCase()}_PER_MINUTE`,
        this.numberEnv('MCP_RATE_LIMIT_TOOL_PER_MINUTE', 1_000),
      );
    const userRateKey = isWriteTool
      ? `write:user:${context.userId}`
      : `user:${context.userId}`;
    const clientRateKey = isWriteTool
      ? `write:client:${context.clientId ?? 'unknown'}`
      : `client:${context.clientId ?? 'unknown'}`;
    const rates = new Map<string, CapabilityRateWindowConfig>([
      [userRateKey, { limit: defaultUserRate, windowMs: RATE_WINDOW_MS }],
      [clientRateKey, { limit: defaultClientRate, windowMs: RATE_WINDOW_MS }],
      [
        `tool:${toolName}`,
        { limit: defaultToolRate, windowMs: RATE_WINDOW_MS },
      ],
    ]);
    const store =
      typeof this.admissionStore?.admit === 'function'
        ? this.admissionStore
        : this.fallbackStore;
    return store.admit(context.userId, toolName, rates, {
      total: this.numberEnv('MCP_MAX_CONCURRENCY', 32),
      tool:
        definition.rateLimit?.maxToolConcurrency ??
        this.numberEnv('MCP_MAX_TOOL_CONCURRENCY', isWriteTool ? 4 : 8),
      source:
        definition.rateLimit?.maxUserConcurrency ??
        this.numberEnv('MCP_MAX_USER_CONCURRENCY', isWriteTool ? 1 : 2),
    });
  }

  private numberEnv(name: string, fallback: number) {
    const parsed = Number(process.env[name]);
    return Number.isFinite(parsed) && parsed > 0
      ? Math.floor(parsed)
      : fallback;
  }
}

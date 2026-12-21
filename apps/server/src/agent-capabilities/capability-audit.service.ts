import { acceptedTasks } from './mcp-catalog-version';
import { createHmac } from 'crypto';
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import type { AgentCapabilityContext } from './capability.types';
import { NON_BUSINESS_MCP_TOOLS } from './ports/mcp-analytics.port';

export type McpAuditLogStatus = 'success' | 'denied' | 'error';

export type McpAuditLogAuthType =
  | 'personal_access_token'
  | 'oauth2'
  | 'unknown';

export type McpAuditLogItem = {
  id: string;
  occurredAt: string;
  toolName: string;
  status: McpAuditLogStatus;
  errorCode: string | null;
  durationMs: number;
  authType: McpAuditLogAuthType;
  clientLabel: string | null;
  tokenPrefix: string | null;
};

type AuditRecord = {
  context: AgentCapabilityContext;
  toolName: string;
  input: unknown;
  outcome: 'success' | 'error';
  errorCode?: string;
  durationMs: number;
  outputBytes: number;
};

@Injectable()
export class CapabilityAuditService {
  private readonly logger = new Logger(CapabilityAuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(record: AuditRecord) {
    try {
      await this.prisma.mcpCapabilityAudit.create({
        data: {
          userFingerprint: this.fingerprint(record.context.userId),
          clientFingerprint: this.fingerprint(
            record.context.clientId ?? 'unknown-client',
          ),
          toolName: record.toolName,
          outcome: record.outcome,
          errorCode: record.errorCode,
          durationMs: Math.max(0, Math.round(record.durationMs)),
          outputBytes: Math.max(0, Math.round(record.outputBytes)),
          inputFingerprint: this.fingerprint(this.canonical(record.input)),
          requestId:
            record.context.requestId &&
            [
              'read_athlete_memory',
              'apply_memory_change',
              'propose_memory_change',
              'get_change_status',
            ].includes(record.toolName)
              ? this.fingerprint(record.context.requestId)
              : record.context.requestId?.slice(0, 128),
        },
      });
    } catch (error) {
      this.logger.warn(
        `Unable to persist MCP audit record for ${record.toolName}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }

  /**
   * Count up to 2 successful business tool invocations for the given athlete.
   * Reuses the private HMAC fingerprint key so callers never duplicate secret handling.
   */
  async countSuccessfulBusinessToolCalls(
    userId: string,
    excludedTools: readonly string[] = NON_BUSINESS_MCP_TOOLS,
  ): Promise<number | null> {
    if (!userId) return 0;
    try {
      const rows = await this.prisma.mcpCapabilityAudit.findMany({
        where: {
          userFingerprint: this.fingerprint(userId),
          outcome: 'success',
          toolName: { notIn: [...excludedTools] },
        },
        select: { id: true },
        take: 2,
      });
      return rows.length;
    } catch (error) {
      this.logger.warn(
        `Unable to query MCP business tool history: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      return null;
    }
  }

  // Aggregate all matching calls, independent of the short activity feed.
  // Discovery, connection checks and static documentation never count as reads.
  async withActivity<T>(
    userId: string,
    rows: T[],
    clientId: (row: T) => string,
    startedAt: (row: T) => string,
  ) {
    if (!rows.length) return [];
    const reads = acceptedTasks
      .filter(
        (t) =>
          !t.mutates &&
          ![
            'get_bridge_guide',
            'get_connection_status',
            'get_change_status',
          ].includes(t.name),
      )
      .map((t) => t.name);
    const key = (row: T) => this.fingerprint(clientId(row));
    const latest = await this.prisma.mcpCapabilityAudit.groupBy({
      by: ['clientFingerprint', 'outcome', 'toolName', 'errorCode'],
      where: {
        userFingerprint: this.fingerprint(userId),
        clientFingerprint: { in: rows.map(key) },
        OR: [
          { outcome: 'success', toolName: { in: reads } },
          { outcome: 'error' },
        ],
      },
      _max: { occurredAt: true },
      orderBy: { _max: { occurredAt: 'desc' } },
    });
    const history = new Map<
      string,
      { at: string; toolName: string; errorCode: string | null }
    >();
    for (const entry of latest) {
      const id = entry.clientFingerprint + entry.outcome;
      if (history.has(id) || !entry._max.occurredAt) continue;
      history.set(id, {
        at: entry._max.occurredAt.toISOString(),
        toolName: entry.toolName,
        errorCode:
          entry.errorCode?.replace(/[^A-Za-z0-9_:-]/g, '').slice(0, 64) || null,
      });
    }
    // OAuth can reuse a client ID after revocation. Only show events
    // belonging to the current authorization, even in a full history.
    return rows.map((row) => {
      const since = startedAt(row);
      const current = (outcome: 'success' | 'error') => {
        const event = history.get(key(row) + outcome);
        return event && event.at >= since ? event : null;
      };
      return {
        ...row,
        lastRead: current('success'),
        lastFailure: current('error'),
      };
    });
  }

  async listRecentForUser(
    userId: string,
    rawLimit = 20,
  ): Promise<McpAuditLogItem[]> {
    const limit = Math.min(Math.max(Math.floor(rawLimit || 20), 1), 50);
    const userFingerprint = this.fingerprint(userId);
    const [rows, patRows, consentRows] = await Promise.all([
      this.prisma.mcpCapabilityAudit.findMany({
        where: { userFingerprint },
        orderBy: { occurredAt: 'desc' },
        take: limit,
        select: {
          id: true,
          occurredAt: true,
          clientFingerprint: true,
          toolName: true,
          outcome: true,
          errorCode: true,
          durationMs: true,
        },
      }),
      this.prisma.mcpAccessToken
        ?.findMany({
          where: { userId },
          select: { id: true, name: true, tokenPrefix: true },
        })
        .catch(() => []) ?? Promise.resolve([]),
      this.prisma.oauthConsent
        ?.findMany({
          where: { userId },
          select: {
            clientId: true,
            client: { select: { name: true } },
          },
        })
        .catch(() => []) ?? Promise.resolve([]),
    ]);

    const clientLookup = new Map<
      string,
      {
        authType: McpAuditLogAuthType;
        clientLabel: string | null;
        tokenPrefix: string | null;
      }
    >();
    for (const token of patRows ?? []) {
      clientLookup.set(this.fingerprint(`pat:${token.id}`), {
        authType: 'personal_access_token',
        clientLabel: token.name,
        tokenPrefix: token.tokenPrefix,
      });
    }
    for (const consent of consentRows ?? []) {
      const fp = this.fingerprint(consent.clientId);
      if (!clientLookup.has(fp)) {
        clientLookup.set(fp, {
          authType: 'oauth2',
          clientLabel: consent.client?.name?.trim() || 'OAuth Client',
          tokenPrefix: null,
        });
      }
    }

    return rows.map((row) => {
      const sanitizedCode = row.errorCode
        ? row.errorCode.replace(/[^A-Za-z0-9_:-]/g, '').slice(0, 64) || null
        : null;
      const status: McpAuditLogStatus =
        row.outcome === 'success'
          ? 'success'
          : sanitizedCode === 'INSUFFICIENT_SCOPE' ||
              sanitizedCode === 'TOOL_NOT_FOUND' ||
              sanitizedCode === 'CAPABILITY_NOT_AVAILABLE'
            ? 'denied'
            : 'error';
      const resolvedClient = clientLookup.get(row.clientFingerprint);
      return {
        id: String(row.id),
        occurredAt: row.occurredAt.toISOString(),
        toolName: row.toolName,
        status,
        errorCode: sanitizedCode,
        durationMs: row.durationMs,
        authType: resolvedClient?.authType ?? 'unknown',
        clientLabel: resolvedClient?.clientLabel ?? null,
        tokenPrefix: resolvedClient?.tokenPrefix ?? null,
      };
    });
  }

  private fingerprint(value: string) {
    return createHmac('sha256', this.secret()).update(value).digest('hex');
  }

  private canonical(value: unknown): string {
    if (Array.isArray(value)) {
      return `[${value.map((item) => this.canonical(item)).join(',')}]`;
    }
    if (value && typeof value === 'object') {
      return `{${Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => `${JSON.stringify(key)}:${this.canonical(item)}`)
        .join(',')}}`;
    }
    return JSON.stringify(value) ?? 'null';
  }

  private secret() {
    const secret =
      process.env.MCP_AUDIT_SECRET ?? process.env.BETTER_AUTH_SECRET;
    if (secret) return secret;
    if (process.env.NODE_ENV === 'production') {
      throw new Error('MCP_AUDIT_SECRET must be configured in production');
    }
    return 'trainingload-mcp-development-audit-secret';
  }
}

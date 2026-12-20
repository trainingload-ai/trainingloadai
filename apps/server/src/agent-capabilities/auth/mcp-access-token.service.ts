import {
  canApproveMcp,
  effectiveMcpScopes,
} from '@shared/mcp-permissions';
import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import type { OAuthBearerIdentity } from '@/oauth/oauth-bearer.service';
import { isSelfHostEnvironment } from '@/runtime-capabilities/runtime-capability.resolver';
import { z } from 'zod';
import {
  MCP_DEPLOYMENT_MODE,
  type McpDeploymentMode,
} from '../ports/agent-capabilities-extensions.port';
import {
  MCP_ACCESS_TOKEN_DISPLAY_PREFIX_LENGTH,
  MCP_ACCESS_TOKEN_PREFIX,
  MCP_ACCESS_TOKEN_RANDOM_BYTES,
  MCP_ACCESS_TOKEN_REGEX,
  MCP_PAT_ALLOWED_SCOPES,
  MCP_PAT_ALLOWED_SCOPE_SET,
  MCP_PAT_DEFAULT_EXPIRES_IN_DAYS,
  MCP_PAT_DEFAULT_SCOPES,
  MCP_PAT_LAST_USED_THROTTLE_MS,
  MCP_PAT_MAX_ACTIVE_TOKENS_PER_USER,
  MCP_PAT_MAX_EXPIRES_IN_DAYS,
} from './mcp-access-token.constants';

export type AgentAuthMethod = 'oauth2' | 'personal_access_token';

export type AgentAuthenticatedIdentity = OAuthBearerIdentity & {
  authMethod: AgentAuthMethod;
  tokenId?: string;
  extendedCatalog?: boolean;
  credentialVersion?: string;
};

export type PersonalMcpTokenStatus = 'active' | 'expired' | 'revoked';

export type PersonalMcpTokenSummary = {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: string[];
  status: PersonalMcpTokenStatus;
  extendedCatalog: boolean;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

export type CreatePersonalMcpTokenResult = {
  token: string;
  accessToken: PersonalMcpTokenSummary;
};

export type PersonalTokenVerificationResult =
  | { ok: true; identity: AgentAuthenticatedIdentity }
  | { ok: false; reason: 'invalid_token' | 'verification_unavailable' };

const createTokenInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Token name is required')
      .max(64, 'Token name must be at most 64 characters'),
    scopes: z
      .array(z.string().trim().min(1))
      .min(1, 'At least one scope must be selected')
      .max(MCP_PAT_ALLOWED_SCOPES.length)
      .optional(),
    expiresInDays: z
      .union([
        z
          .number()
          .int()
          .min(1, 'expiresInDays must be at least 1 day')
          .max(
            MCP_PAT_MAX_EXPIRES_IN_DAYS,
            `expiresInDays must be at most ${MCP_PAT_MAX_EXPIRES_IN_DAYS} days`,
          ),
        z.null(),
      ])
      .optional(),
  })
  .strict();

export type CreatePersonalMcpTokenInput = z.input<
  typeof createTokenInputSchema
>;

type StoredTokenRow = {
  extendedCatalog: boolean;
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: string[];
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
};

@Injectable()
export class McpAccessTokenService {
  private readonly logger = new Logger(McpAccessTokenService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    @Inject(MCP_DEPLOYMENT_MODE)
    private readonly configuredMode?: McpDeploymentMode,
  ) {}

  allowsNeverExpire(): boolean {
    const mode =
      this.configuredMode ?? (isSelfHostEnvironment() ? 'local' : 'cloud');
    return mode === 'local';
  }

  isPersonalTokenFormat(rawToken: string): boolean {
    return rawToken.startsWith(MCP_ACCESS_TOKEN_PREFIX);
  }

  hashToken(rawToken: string): string {
    return createHash('sha256').update(rawToken, 'utf8').digest('hex');
  }

  async createToken(
    userId: string,
    rawInput: unknown,
    now = new Date(),
  ): Promise<CreatePersonalMcpTokenResult> {
    const parsed = createTokenInputSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      throw new BadRequestException(
        parsed.error.issues
          .slice(0, 4)
          .map(
            (issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`,
          )
          .join('; '),
      );
    }

    const requestedScopes = parsed.data.scopes ?? [...MCP_PAT_DEFAULT_SCOPES];
    const invalidScopes = requestedScopes.filter(
      (scope) => !MCP_PAT_ALLOWED_SCOPE_SET.has(scope),
    );
    if (invalidScopes.length > 0) {
      throw new BadRequestException(
        `Unsupported personal MCP token scopes: ${invalidScopes.join(', ')}. Allowed scopes: ${MCP_PAT_ALLOWED_SCOPES.join(', ')}.`,
      );
    }
    const scopes = [...new Set(requestedScopes)];

    if (!canApproveMcp(scopes))
      throw new BadRequestException(
        'Proposing changes requires matching read permissions. Delivery also requires profile:read.',
      );
    const activeCount = await this.prisma.mcpAccessToken.count({
      where: {
        userId,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
    });
    if (activeCount >= MCP_PAT_MAX_ACTIVE_TOKENS_PER_USER) {
      throw new ConflictException(
        `You already have ${MCP_PAT_MAX_ACTIVE_TOKENS_PER_USER} active personal MCP access tokens. Revoke an unused token before creating a new one.`,
      );
    }

    const expiresInDays =
      parsed.data.expiresInDays === undefined
        ? MCP_PAT_DEFAULT_EXPIRES_IN_DAYS
        : parsed.data.expiresInDays;
    if (expiresInDays === null && !this.allowsNeverExpire()) {
      throw new BadRequestException(
        'Never-expiring personal MCP access tokens are only allowed in local or self-hosted deployments.',
      );
    }
    const expiresAt =
      expiresInDays === null
        ? null
        : new Date(now.getTime() + expiresInDays * 24 * 60 * 60 * 1000);

    const token = `${MCP_ACCESS_TOKEN_PREFIX}${randomBytes(MCP_ACCESS_TOKEN_RANDOM_BYTES).toString('base64url')}`;
    const tokenPrefix = token.slice(0, MCP_ACCESS_TOKEN_DISPLAY_PREFIX_LENGTH);
    const tokenHash = this.hashToken(token);

    const created = await this.prisma.mcpAccessToken.create({
      data: {
        userId,
        name: parsed.data.name,
        tokenPrefix,
        tokenHash,
        scopes,
        expiresAt,
      },
      select: {
        id: true,
        name: true,
        tokenPrefix: true,
        scopes: true,
        expiresAt: true,
        lastUsedAt: true,
        extendedCatalog: true,
        revokedAt: true,
        createdAt: true,
      },
    });

    return {
      token,
      accessToken: this.toSummary(created, now),
    };
  }

  async listTokens(
    userId: string,
    now = new Date(),
  ): Promise<PersonalMcpTokenSummary[]> {
    const rows = await this.prisma.mcpAccessToken.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }],
      select: {
        id: true,
        name: true,
        tokenPrefix: true,
        scopes: true,
        expiresAt: true,
        lastUsedAt: true,
        extendedCatalog: true,
        revokedAt: true,
        createdAt: true,
      },
    });
    return rows.map((row) => this.toSummary(row, now));
  }

  async revokeToken(
    userId: string,
    tokenId: string,
    now = new Date(),
  ): Promise<{ id: string; revoked: true; revokedAt: string }> {
    const normalizedId = tokenId?.trim();
    if (!normalizedId) {
      throw new NotFoundException('Personal MCP access token not found');
    }

    const existing = await this.prisma.mcpAccessToken.findFirst({
      where: { id: normalizedId, userId },
      select: { id: true, revokedAt: true },
    });
    if (!existing) {
      throw new NotFoundException('Personal MCP access token not found');
    }

    if (existing.revokedAt) {
      return {
        id: existing.id,
        revoked: true,
        revokedAt: existing.revokedAt.toISOString(),
      };
    }

    const updated = await this.prisma.mcpAccessToken.update({
      where: { id: existing.id },
      data: { revokedAt: now },
      select: { id: true, revokedAt: true },
    });

    return {
      id: updated.id,
      revoked: true,
      revokedAt: (updated.revokedAt ?? now).toISOString(),
    };
  }

  async verifyToken(
    rawToken: string,
    now = new Date(),
  ): Promise<PersonalTokenVerificationResult> {
    if (!MCP_ACCESS_TOKEN_REGEX.test(rawToken)) {
      return { ok: false, reason: 'invalid_token' };
    }

    const tokenHash = this.hashToken(rawToken);
    let record: {
      extendedCatalog: boolean;
      id: string;
      scopes: string[];
      expiresAt: Date | null;
      lastUsedAt: Date | null;
      revokedAt: Date | null;
      user: {
        id: string;
        name: string | null;
        email: string | null;
        emailVerified: boolean;
        accountDeletionRequestedAt: Date | null;
      } | null;
    } | null;

    try {
      record = await this.prisma.mcpAccessToken.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          scopes: true,
          expiresAt: true,
          lastUsedAt: true,
          extendedCatalog: true,
          revokedAt: true,
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              emailVerified: true,
              accountDeletionRequestedAt: true,
            },
          },
        },
      });
    } catch (error) {
      this.logger.warn(
        `Personal MCP token verification unavailable: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      return { ok: false, reason: 'verification_unavailable' };
    }

    if (!record || record.revokedAt) {
      return { ok: false, reason: 'invalid_token' };
    }
    if (record.expiresAt && record.expiresAt <= now) {
      return { ok: false, reason: 'invalid_token' };
    }
    if (!record.user || record.user.accountDeletionRequestedAt) {
      return { ok: false, reason: 'invalid_token' };
    }

    const grantedScopes = effectiveMcpScopes(record.scopes).filter((scope) =>
      MCP_PAT_ALLOWED_SCOPE_SET.has(scope),
    );

    if (!grantedScopes.length) return { ok: false, reason: 'invalid_token' };
    if (
      !record.lastUsedAt ||
      now.getTime() - record.lastUsedAt.getTime() >=
        MCP_PAT_LAST_USED_THROTTLE_MS
    ) {
      void this.prisma.mcpAccessToken
        .updateMany({
          where: {
            id: record.id,
            revokedAt: null,
            OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: now } }],
          },
          data: { lastUsedAt: now },
        })
        .catch(() => undefined);
    }

    return {
      ok: true,
      identity: {
        user: {
          id: record.user.id,
          name: record.user.name,
          email: record.user.email,
          emailVerified: record.user.emailVerified,
        },
        clientId: `pat:${record.id}`,
        audience: 'personal-mcp-token',
        scopes: grantedScopes,
        authMethod: 'personal_access_token',
        tokenId: record.id,
        credentialVersion: record.id,
        extendedCatalog: record.extendedCatalog,
      },
    };
  }

  private toSummary(row: StoredTokenRow, now: Date): PersonalMcpTokenSummary {
    const status: PersonalMcpTokenStatus = row.revokedAt
      ? 'revoked'
      : row.expiresAt && row.expiresAt <= now
        ? 'expired'
        : 'active';
    return {
      id: row.id,
      name: row.name,
      extendedCatalog: row.extendedCatalog,
      tokenPrefix: row.tokenPrefix,
      scopes: effectiveMcpScopes(row.scopes).filter((scope) =>
        MCP_PAT_ALLOWED_SCOPE_SET.has(scope),
      ),
      status,
      expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
      lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    };
  }
}

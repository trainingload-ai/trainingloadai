import { allPermissions } from '@shared/mcp-permissions';
import {
  Controller,
  Delete,
  Get,
  Headers,
  HttpStatus,
  Inject,
  Optional,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import type { AuthInfo } from '@modelcontextprotocol/server';
import type { Request, Response } from 'express';
import {
  isCorsOriginAllowed,
  parseOriginList,
} from '@/bootstrap/cors-origin';
import { RequiresRuntimeCapability } from '@/runtime-capabilities/requires-runtime-capability.decorator';
import { isSelfHostEnvironment } from '@/runtime-capabilities/runtime-capability.resolver';
import {
  AgentBearerAuthService,
  type AgentBearerVerificationResult,
} from './auth/agent-bearer-auth.service';
import type { AgentAuthenticatedIdentity } from './auth/mcp-access-token.service';
import { buildPersonalTokenScopeError } from './auth/mcp-access-token.constants';
import { buildActionableErrorMetadata } from './capability-error-contract';
import { MAX_MCP_BODY_BYTES, McpServerService } from './mcp-server.service';
import {
  buildMcpSetupGuideMarkdown,
  resolveSetupGuideAppOrigin,
} from './mcp-setup-guide.builder';
import {
  MCP_DEPLOYMENT_MODE,
  type McpDeploymentMode,
} from './ports/agent-capabilities-extensions.port';
import {
  MCP_ANALYTICS_PORT,
  type McpAnalyticsPort,
} from './ports/mcp-analytics.port';
import { getRequestId } from '@/observability/request-context';

function extractHostName(hostHeader: string | undefined): string | null {
  if (!hostHeader) return null;
  const raw = hostHeader.trim().toLowerCase();
  if (!raw || raw !== hostHeader.toLowerCase() || /\s|[/@?#\\]/.test(raw)) {
    return null;
  }
  try {
    const parsed = new URL(`http://${raw}`);
    const expectedHost =
      parsed.port === '' && raw.endsWith(':80')
        ? `${parsed.hostname}:80`
        : parsed.host;
    if (expectedHost.toLowerCase() !== raw) {
      return null;
    }
    return parsed.hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

export function resolveLocalPublicOrigin(
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  for (const raw of [
    env.CLIENT_PUBLIC_URL,
    env.SELF_HOST_SITE_ADDRESS,
    env.NEXT_PUBLIC_APP_URL,
  ]) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Ignore invalid or non-origin values.
    }
  }
  return undefined;
}

function collectAllowedLocalHosts(
  env: NodeJS.ProcessEnv = process.env,
): Set<string> {
  const hosts = new Set<string>(['localhost', '127.0.0.1', '[::1]', '::1']);
  if (env.DEPLOYMENT_MODE?.trim().toLowerCase() === 'self-host') {
    // Docker Compose self-host BFF reaches the private server container as http://server:3001.
    // External Host validation is enforced at the Next.js BFF edge before proxying.
    hosts.add('server');
  }
  const candidates = [
    env.CLIENT_PUBLIC_URL,
    env.SELF_HOST_SITE_ADDRESS,
    env.NEXT_PUBLIC_API_URL,
    env.NEXT_PUBLIC_APP_URL,
    ...parseOriginList(env.TRUSTED_ORIGINS),
  ];
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.hostname) {
        hosts.add(parsed.hostname.toLowerCase());
      }
    } catch {
      // Ignore non-URL bind templates such as "http://:80".
    }
  }
  return hosts;
}

function collectAllowedLocalOrigins(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const origins = [...parseOriginList(env.TRUSTED_ORIGINS)];
  for (const raw of [
    env.CLIENT_PUBLIC_URL,
    env.SELF_HOST_SITE_ADDRESS,
    env.NEXT_PUBLIC_APP_URL,
    env.NEXT_PUBLIC_API_URL,
  ]) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    try {
      origins.push(new URL(trimmed).origin);
    } catch {
      // Ignore malformed env values.
    }
  }
  return origins;
}

export function isLocalMcpHostAllowed(
  hostHeader: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const hostname = extractHostName(hostHeader);
  if (!hostname) return false;
  return collectAllowedLocalHosts(env).has(hostname);
}

export function isLocalMcpOriginAllowed(
  originHeader: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (originHeader === undefined) return true;
  if (!originHeader || originHeader !== originHeader.trim()) return false;
  let parsed: URL;
  try {
    parsed = new URL(originHeader);
  } catch {
    return false;
  }
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.origin !== originHeader
  ) {
    return false;
  }
  return isCorsOriginAllowed(
    parsed.origin,
    env.DOMAIN_BASE?.trim(),
    collectAllowedLocalOrigins(env),
  );
}

@Controller('mcp')
@RequiresRuntimeCapability('agent-api')
@Throttle({ default: { limit: 600, ttl: 60_000 } })
@SkipThrottle({ ai: true, aiCoachRead: true })
export class McpController {
  constructor(
    private readonly bearer: AgentBearerAuthService,
    private readonly mcpServer: McpServerService,
    @Optional()
    @Inject(MCP_DEPLOYMENT_MODE)
    private readonly configuredMode?: McpDeploymentMode,
    @Optional()
    @Inject(MCP_ANALYTICS_PORT)
    private readonly mcpAnalytics?: McpAnalyticsPort,
  ) {}

  private deploymentMode(): McpDeploymentMode {
    if (this.configuredMode) return this.configuredMode;
    return isSelfHostEnvironment() ? 'local' : 'cloud';
  }

  private enforceLocalTransportSecurity(req: Request, res: Response): boolean {
    if (this.deploymentMode() !== 'local') return true;

    const hostHeader = Array.isArray(req.headers.host)
      ? req.headers.host[0]
      : req.headers.host;
    if (!isLocalMcpHostAllowed(hostHeader)) {
      res.status(HttpStatus.FORBIDDEN).json({
        error: 'forbidden_host',
        message: 'Host header is not allowed for local TrainingLoad.ai MCP.',
      });
      return false;
    }

    const originHeader = Array.isArray(req.headers.origin)
      ? req.headers.origin[0]
      : req.headers.origin;
    if (originHeader !== undefined && !isLocalMcpOriginAllowed(originHeader)) {
      res.status(HttpStatus.FORBIDDEN).json({
        error: 'forbidden_origin',
        message: 'Origin is not allowed for local TrainingLoad.ai MCP.',
      });
      return false;
    }

    return true;
  }

  @Post()
  @AllowAnonymous()
  async handle(
    @Headers('authorization') authorization: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (!this.enforceLocalTransportSecurity(req, res)) {
      return;
    }

    if (!this.isJsonRequest(req)) {
      return res.status(HttpStatus.UNSUPPORTED_MEDIA_TYPE).json({
        jsonrpc: '2.0',
        error: {
          code: -32600,
          message: 'Content-Type must be application/json',
        },
        id: null,
      });
    }

    const verification = await this.verify(req, authorization);
    if (verification.ok === false) {
      return this.authFailure(req, res, verification, !authorization);
    }

    let body: unknown;
    try {
      body = await this.readJsonBody(req);
    } catch (error) {
      const bodyTooLarge =
        error instanceof Error && error.name === 'RequestBodyTooLargeError';
      return res.status(bodyTooLarge ? 413 : HttpStatus.BAD_REQUEST).json({
        jsonrpc: '2.0',
        error: {
          code: bodyTooLarge ? -32600 : -32700,
          message:
            error instanceof Error
              ? error.message
              : 'Request body is not valid JSON',
        },
        id: null,
      });
    }

    res.setHeader('Cache-Control', 'no-store');
    return this.mcpServer.handle(
      req,
      res,
      body,
      verification.identity,
      this.authInfo(req, authorization, verification.identity),
    );
  }

  @Get('setup.md')
  @AllowAnonymous()
  setupGuide(@Req() req: Request, @Res() res: Response) {
    if (!this.enforceLocalTransportSecurity(req, res)) {
      return;
    }
    const mode = this.deploymentMode();
    const localPublicOrigin =
      mode === 'local' ? resolveLocalPublicOrigin() : undefined;
    const apiOrigin = localPublicOrigin || this.bearer.getBaseUrl(req);
    const appOrigin =
      localPublicOrigin || resolveSetupGuideAppOrigin(apiOrigin);
    const markdown = buildMcpSetupGuideMarkdown({
      apiOrigin,
      appOrigin,
      mode,
    });
    return res
      .status(HttpStatus.OK)
      .setHeader('Content-Type', 'text/markdown; charset=utf-8')
      .setHeader('Cache-Control', 'public, max-age=300')
      .setHeader('X-Content-Type-Options', 'nosniff')
      .send(markdown);
  }

  @Get()
  @AllowAnonymous()
  async get(
    @Headers('authorization') authorization: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    return this.methodNotAllowed(req, res, authorization);
  }

  @Delete()
  @AllowAnonymous()
  async delete(
    @Headers('authorization') authorization: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    return this.methodNotAllowed(req, res, authorization);
  }

  private async methodNotAllowed(
    req: Request,
    res: Response,
    authorization?: string,
  ) {
    if (!this.enforceLocalTransportSecurity(req, res)) {
      return;
    }
    const verification = await this.verify(req, authorization);
    if (verification.ok === false) {
      return this.authFailure(req, res, verification, !authorization);
    }

    return res
      .status(HttpStatus.METHOD_NOT_ALLOWED)
      .setHeader('Allow', 'POST')
      .json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed' },
        id: null,
      });
  }

  private verify(req: Request, authorization?: string) {
    return this.bearer.verifyRequestDetailed(req, authorization, {
      resourcePath: '/mcp',
    });
  }

  private authFailure(
    req: Request,
    res: Response,
    verification: Extract<AgentBearerVerificationResult, { ok: false }>,
    initial: boolean,
  ) {
    const authMethod =
      verification.authMethod ??
      (this.bearer.hasOAuthSupport?.() === false
        ? 'personal_access_token'
        : 'unknown');
    // Unauthenticated first probes trigger RFC 9728 / OAuth 2.1 discovery and are not auth failures.
    if (!initial || verification.reason === 'verification_unavailable') {
      void Promise.resolve()
        .then(() =>
          this.mcpAnalytics?.trackAuthFailed({
            reason: verification.reason,
            authMethod,
            missingScopeCount: verification.missingScopes?.length ?? 0,
            requestId:
              getRequestId() ??
              (req as Request & { requestId?: string }).requestId,
          }),
        )
        .catch(() => undefined);
    }
    if (verification.reason === 'verification_unavailable') {
      const actionable = buildActionableErrorMetadata(
        'TEMPORARILY_UNAVAILABLE',
        { retryAfterSeconds: 5 },
      );
      return res
        .status(HttpStatus.SERVICE_UNAVAILABLE)
        .setHeader('Retry-After', '5')
        .json({
          error: 'temporarily_unavailable',
          message: 'Token verification is temporarily unavailable.',
          ...actionable,
        });
    }
    const insufficientScope = verification.reason === 'insufficient_scope';
    if (
      verification.authMethod === 'personal_access_token' ||
      this.bearer.hasOAuthSupport?.() === false
    ) {
      if (insufficientScope) {
        const patError = buildPersonalTokenScopeError(
          verification.missingScopes ?? [],
        );
        const actionable = buildActionableErrorMetadata(
          'INSUFFICIENT_SCOPE',
          patError.details,
        );
        return res.status(HttpStatus.FORBIDDEN).json({
          error: 'insufficient_scope',
          message: patError.message,
          ...actionable,
          ...patError.details,
        });
      }
      const actionable = buildActionableErrorMetadata('INVALID_TOKEN', {
        authMethod: 'personal_access_token',
      });
      return res
        .status(HttpStatus.UNAUTHORIZED)
        .setHeader(
          'WWW-Authenticate',
          'Bearer error="invalid_token", error_description="Personal MCP access token is invalid, expired, or revoked"',
        )
        .json({
          error: 'invalid_token',
          authMethod: 'personal_access_token',
          message: 'Personal MCP access token is invalid, expired, or revoked.',
          ...actionable,
        });
    }
    const actionable = buildActionableErrorMetadata(
      insufficientScope ? 'INSUFFICIENT_SCOPE' : 'INVALID_TOKEN',
      {
        authMethod: 'oauth2',
        requiredScopes: verification.missingScopes,
      },
    );
    return res
      .status(
        insufficientScope ? HttpStatus.FORBIDDEN : HttpStatus.UNAUTHORIZED,
      )
      .setHeader(
        'WWW-Authenticate',
        this.bearer.unauthorizedHeader(req, {
          resourcePath: '/mcp',
          requiredScopes: initial ? allPermissions : verification.missingScopes,
          error: insufficientScope ? 'insufficient_scope' : 'invalid_token',
          errorDescription: insufficientScope
            ? 'Review the requested permissions and authorize this connection again'
            : 'Connect or reconnect Trainingload.ai in your AI client and approve access again',
        }),
      )
      .json({
        error: verification.reason,
        ...actionable,
      });
  }

  private authInfo(
    req: Request,
    authorization: string | undefined,
    identity: AgentAuthenticatedIdentity,
  ): AuthInfo {
    const resourceMetadataUrl = this.bearer.getProtectedResourceMetadataUrl(
      req,
      '/mcp',
    );
    return {
      token: this.bearer.parseBearerToken(authorization) ?? '',
      clientId: identity.clientId ?? 'unknown-client',
      scopes: identity.scopes,
      resource: new URL(this.bearer.getResourceUrl(req, '/mcp')),
      ...(resourceMetadataUrl ? { resourceMetadataUrl } : {}),
    };
  }

  private isJsonRequest(req: Request) {
    const contentType = req.headers['content-type'];
    const value = Array.isArray(contentType) ? contentType[0] : contentType;
    return value?.split(';', 1)[0].trim().toLowerCase() === 'application/json';
  }

  private async readJsonBody(req: Request): Promise<unknown> {
    const declaredLength = Number(req.headers['content-length']);
    if (
      Number.isFinite(declaredLength) &&
      declaredLength > MAX_MCP_BODY_BYTES
    ) {
      throw this.bodyTooLarge();
    }

    if (req.body !== undefined) {
      const bytes = Buffer.byteLength(JSON.stringify(req.body), 'utf8');
      if (bytes > MAX_MCP_BODY_BYTES) throw this.bodyTooLarge();
      return req.body;
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buffer.length;
      if (totalBytes > MAX_MCP_BODY_BYTES) throw this.bodyTooLarge();
      chunks.push(buffer);
    }

    const rawBody = Buffer.concat(chunks).toString('utf8').trim();
    if (!rawBody) throw new Error('MCP request body is empty');
    return JSON.parse(rawBody) as unknown;
  }

  private bodyTooLarge() {
    const error = new Error('MCP request body exceeds 1 MiB');
    error.name = 'RequestBodyTooLargeError';
    return error;
  }
}

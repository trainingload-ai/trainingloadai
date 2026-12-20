import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Request } from 'express';
import {
  OAuthBearerService,
  type OAuthChallengeOptions,
} from '@/oauth/oauth-bearer.service';
import {
  AGENT_OAUTH_VERIFIER,
  type AgentOAuthVerifierPort,
} from '../ports/agent-capabilities-extensions.port';
import {
  McpAccessTokenService,
  type AgentAuthMethod,
  type AgentAuthenticatedIdentity,
} from './mcp-access-token.service';

export type AgentBearerVerificationOptions = {
  resourcePath: `/${string}`;
  /**
   * Optional secondary OAuth audiences accepted by non-MCP endpoints
   * (for example Custom GPT Actions static OAuth clients using `/oauth`).
   */
  fallbackResourcePaths?: Array<`/${string}`>;
  requiredScopes?: string[];
};

export type AgentBearerVerificationResult =
  | {
      ok: true;
      identity: AgentAuthenticatedIdentity;
    }
  | {
      ok: false;
      reason:
        | 'invalid_token'
        | 'insufficient_scope'
        | 'verification_unavailable';
      authMethod: AgentAuthMethod;
      missingScopes?: string[];
    };

/**
 * Unified Bearer authenticator for all external agent surfaces (`/mcp` and Custom GPT Actions).
 * Always verifies `tl_mcp_*` Personal MCP Access Tokens natively via `McpAccessTokenService`.
 * When `AGENT_OAUTH_VERIFIER` is injected (Managed Cloud), non-PAT bearer tokens are delegated
 * to OAuth 2.1 + Grants verification; otherwise (Self-host / Desktop), only PAT tokens are accepted.
 */
@Injectable()
export class AgentBearerAuthService {
  constructor(
    private readonly oauthBearer: OAuthBearerService,
    private readonly accessTokens: McpAccessTokenService,
    @Optional()
    @Inject(AGENT_OAUTH_VERIFIER)
    private readonly oauthVerifier?: AgentOAuthVerifierPort,
  ) {}

  hasOAuthSupport(): boolean {
    return Boolean(this.oauthVerifier);
  }

  parseBearerToken(header?: string | string[]): string | null {
    return this.oauthBearer.parseBearerToken(header);
  }

  async verifyRequestDetailed(
    req: Request,
    authorization: string | string[] | undefined,
    options: AgentBearerVerificationOptions,
  ): Promise<AgentBearerVerificationResult> {
    const token = this.parseBearerToken(
      authorization ?? req.headers.authorization,
    );
    if (!token) {
      return {
        ok: false,
        reason: 'invalid_token',
        authMethod: this.oauthVerifier ? 'oauth2' : 'personal_access_token',
      };
    }

    if (this.accessTokens.isPersonalTokenFormat(token)) {
      const verification = await this.accessTokens.verifyToken(token);
      if (verification.ok === false) {
        return {
          ok: false,
          reason: verification.reason,
          authMethod: 'personal_access_token',
        };
      }
      const requiredScopes = options.requiredScopes ?? [];
      const missingScopes = requiredScopes.filter(
        (scope) => !verification.identity.scopes.includes(scope),
      );
      if (missingScopes.length > 0) {
        return {
          ok: false,
          reason: 'insufficient_scope',
          authMethod: 'personal_access_token',
          missingScopes,
        };
      }
      return {
        ok: true,
        identity: verification.identity,
      };
    }

    if (!this.oauthVerifier) {
      return {
        ok: false,
        reason: 'invalid_token',
        authMethod: 'personal_access_token',
      };
    }

    const result = await this.oauthVerifier.verifyOAuthToken(
      req,
      authorization,
      token,
      options,
    );
    if (result.ok === true) {
      return result;
    }
    return {
      ok: false,
      reason: result.reason,
      missingScopes: result.missingScopes,
      authMethod: 'oauth2',
    };
  }

  unauthorizedHeader(req: Request, options: OAuthChallengeOptions = {}) {
    if (this.oauthVerifier) {
      return this.oauthVerifier.unauthorizedHeader(req, options);
    }
    const description =
      options.errorDescription ??
      'Provide a valid TrainingLoad.ai personal MCP access token';
    const error = options.error ?? 'invalid_token';
    return `Bearer realm="trainingloadai-mcp", error="${error}", error_description="${description}"`;
  }

  getResourceUrl(req: Request, resourcePath: `/${string}` = '/mcp') {
    return this.oauthBearer.getResourceUrl(req, resourcePath);
  }

  getProtectedResourceMetadataUrl(
    req: Request,
    resourcePath: `/${string}` = '/mcp',
  ): string | undefined {
    if (!this.oauthVerifier) return undefined;
    return this.oauthVerifier.getProtectedResourceMetadataUrl(req, resourcePath);
  }

  getBaseUrl(req: Request) {
    return this.oauthBearer.getBaseUrl(req);
  }
}

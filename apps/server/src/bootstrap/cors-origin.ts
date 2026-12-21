const PUBLIC_MCP_CORS_PATHS = new Set([
  '/mcp',
  '/mcp/setup.md',
  '/.well-known/oauth-protected-resource',
  '/.well-known/oauth-protected-resource/mcp',
  '/.well-known/oauth-protected-resource/oauth',
  '/.well-known/oauth-authorization-server',
  '/.well-known/oauth-authorization-server/auth',
  '/.well-known/openid-configuration',
  '/auth/oauth2/register',
  '/auth/oauth2/token',
  '/auth/oauth2/revoke',
  '/auth/jwks',
]);

export const PUBLIC_MCP_CORS_ALLOWED_HEADERS = [
  'Authorization',
  'Content-Type',
  'Accept',
  'MCP-Protocol-Version',
  'Mcp-Session-Id',
  'Last-Event-ID',
  'X-Request-Id',
] as const;

export const PUBLIC_MCP_CORS_EXPOSED_HEADERS = [
  'WWW-Authenticate',
  'Mcp-Session-Id',
  'Retry-After',
  'X-Request-Id',
] as const;

export const TRUSTED_CORS_EXPOSED_HEADERS = [
  'Content-Disposition',
  'X-Custom-Header',
  'WWW-Authenticate',
  'Mcp-Session-Id',
  'Retry-After',
  'X-Request-Id',
] as const;

function escapeRegex(input: string) {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function stripCredentialsForWildcardCors(res: {
  getHeader(name: string): number | string | string[] | undefined;
  removeHeader(name: string): void;
}): void {
  if (res.getHeader('Access-Control-Allow-Origin') === '*') {
    res.removeHeader('Access-Control-Allow-Credentials');
  }
}

export function parseOriginList(input?: string): string[] {
  return (input ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Matches bearer-only MCP and public OAuth 2.1 discovery/registration/token
 * endpoints that must remain callable from browser-based MCP clients (such as
 * MCP Inspector) without cookies or credentials.
 */
export function isPublicMcpCorsPath(pathname: string): boolean {
  const normalized =
    pathname.length > 1 && pathname.endsWith('/')
      ? pathname.slice(0, -1)
      : pathname;
  return PUBLIC_MCP_CORS_PATHS.has(normalized);
}

export function isCorsOriginAllowed(
  origin: string | undefined,
  domainBase?: string,
  trustedOrigins: readonly string[] = [],
): boolean {
  // curl, mobile clients, and same-origin server requests typically omit Origin.
  if (!origin) return true;

  const allowedOrigins = new Set([
    'http://localhost:3000',
    'http://localhost:3001',
    'http://localhost:3002',
    'http://localhost:3003',
    'http://localhost:80',
    'http://localhost',
    ...trustedOrigins,
  ]);
  const normalizedDomainBase = domainBase?.trim();
  if (normalizedDomainBase) {
    allowedOrigins.add(`https://${normalizedDomainBase}.ai`);
    allowedOrigins.add(`https://www.${normalizedDomainBase}.ai`);
    allowedOrigins.add(`https://api.${normalizedDomainBase}.ai`);
    allowedOrigins.add(`https://app.${normalizedDomainBase}.ai`);
  }

  if (allowedOrigins.has(origin)) return true;

  const wildcardMatch = normalizedDomainBase
    ? new RegExp(
        `^https:\\/\\/([a-zA-Z0-9-]+\\.)*${escapeRegex(normalizedDomainBase)}\\.ai$`,
      )
    : null;
  const localhostMatch = /^http:\/\/localhost(:\d+)?$/;
  const localIpMatch = /^http:\/\/127\.0\.0\.1(:\d+)?$/;

  return (
    Boolean(wildcardMatch?.test(origin)) ||
    localhostMatch.test(origin) ||
    localIpMatch.test(origin)
  );
}

export interface ResolvedRequestCorsOptions {
  origin: boolean | '*';
  credentials: boolean;
  methods: string[];
  allowedHeaders: string[];
  exposedHeaders: string[];
  optionsSuccessStatus: number;
}

export function resolveCorsOptionsForRequest(input: {
  origin?: string;
  pathname: string;
  domainBase?: string;
  trustedOrigins: readonly string[];
  trustedAllowedHeaders: readonly string[];
  allowWildcardPublicMcpCors?: boolean;
}): ResolvedRequestCorsOptions {
  if (
    isCorsOriginAllowed(input.origin, input.domainBase, input.trustedOrigins)
  ) {
    return {
      origin: true,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
      allowedHeaders: [...input.trustedAllowedHeaders],
      exposedHeaders: [...TRUSTED_CORS_EXPOSED_HEADERS],
      optionsSuccessStatus: 204,
    };
  }

  if (
    input.allowWildcardPublicMcpCors !== false &&
    input.origin &&
    isPublicMcpCorsPath(input.pathname)
  ) {
    return {
      origin: '*',
      credentials: false,
      methods: ['GET', 'HEAD', 'POST', 'DELETE', 'OPTIONS'],
      allowedHeaders: [...PUBLIC_MCP_CORS_ALLOWED_HEADERS],
      exposedHeaders: [...PUBLIC_MCP_CORS_EXPOSED_HEADERS],
      optionsSuccessStatus: 204,
    };
  }

  return {
    origin: false,
    credentials: false,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
    allowedHeaders: [...input.trustedAllowedHeaders],
    exposedHeaders: [...TRUSTED_CORS_EXPOSED_HEADERS],
    optionsSuccessStatus: 204,
  };
}

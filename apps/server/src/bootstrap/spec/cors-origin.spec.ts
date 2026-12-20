import { describe, expect, it } from '@jest/globals';

import {
  isCorsOriginAllowed,
  isPublicMcpCorsPath,
  parseOriginList,
  resolveCorsOptionsForRequest,
  stripCredentialsForWildcardCors,
} from '../cors-origin';

describe('CORS origin policy', () => {
  it('allows non-browser requests without an Origin header', () => {
    expect(isCorsOriginAllowed(undefined)).toBe(true);
  });

  it('does not infer a production domain when DOMAIN_BASE is absent', () => {
    expect(isCorsOriginAllowed('https://app.trainingload.ai')).toBe(false);
    expect(isCorsOriginAllowed('http://127.0.0.1:43210')).toBe(true);
  });

  it('allows the product domains, subdomains and explicit trusted origins', () => {
    const trusted = parseOriginList(
      'https://preview.example.test, https://partner.example.test ',
    );

    expect(
      isCorsOriginAllowed('https://app.trainingload.ai', 'trainingload'),
    ).toBe(true);
    expect(
      isCorsOriginAllowed('https://preview.trainingload.ai', 'trainingload'),
    ).toBe(true);
    expect(
      isCorsOriginAllowed(
        'https://preview.example.test',
        'trainingload',
        trusted,
      ),
    ).toBe(true);
  });

  it('rejects deceptive suffixes, insecure production origins and unknown sites', () => {
    expect(
      isCorsOriginAllowed(
        'https://trainingload.ai.attacker.test',
        'trainingload',
      ),
    ).toBe(false);
    expect(
      isCorsOriginAllowed('http://app.trainingload.ai', 'trainingload'),
    ).toBe(false);
    expect(isCorsOriginAllowed('https://dxxs3.com', 'trainingload')).toBe(
      false,
    );
  });

  it('escapes a configured domain base before building the wildcard matcher', () => {
    expect(
      isCorsOriginAllowed('https://app.train.ingload.ai', 'train.ingload'),
    ).toBe(true);
    expect(
      isCorsOriginAllowed('https://app.trainXingload.ai', 'train.ingload'),
    ).toBe(false);
  });
});

describe('Public MCP and OAuth CORS path policy', () => {
  it('recognizes bearer-only MCP and public OAuth discovery/token endpoints', () => {
    for (const path of [
      '/mcp',
      '/mcp/',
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
    ]) {
      expect(isPublicMcpCorsPath(path)).toBe(true);
    }
  });

  it('never opens cookie-authenticated auth or product endpoints to arbitrary origins', () => {
    for (const path of [
      '/auth/oauth2/authorize',
      '/auth/oauth2/consent',
      '/auth/oauth2/consent-context',
      '/auth/get-session',
      '/auth/sign-in/email',
      '/api/v1/activities',
      '/oauth/me',
      '/mcp/internal-secret',
    ]) {
      expect(isPublicMcpCorsPath(path)).toBe(false);
    }
  });

  it('grants credential-less wildcard CORS with MCP expose headers for external browser clients on public MCP/OAuth paths', () => {
    const options = resolveCorsOptionsForRequest({
      origin: 'https://inspector.modelcontextprotocol.io',
      pathname: '/mcp',
      domainBase: 'trainingload',
      trustedOrigins: [],
      trustedAllowedHeaders: ['Content-Type', 'Authorization'],
    });

    expect(options.origin).toBe('*');
    expect(options.credentials).toBe(false);
    expect(options.exposedHeaders).toEqual(
      expect.arrayContaining(['WWW-Authenticate', 'Mcp-Session-Id', 'Retry-After']),
    );
    expect(options.allowedHeaders).toEqual(
      expect.arrayContaining([
        'Authorization',
        'Content-Type',
        'Accept',
        'MCP-Protocol-Version',
        'Mcp-Session-Id',
        'Last-Event-ID',
      ]),
    );
  });

  it('preserves credentialed origin reflection for trusted product origins', () => {
    const options = resolveCorsOptionsForRequest({
      origin: 'https://app.trainingload.ai',
      pathname: '/mcp',
      domainBase: 'trainingload',
      trustedOrigins: [],
      trustedAllowedHeaders: ['Content-Type', 'Authorization'],
    });

    expect(options.origin).toBe(true);
    expect(options.credentials).toBe(true);
  });

  it('rejects untrusted origins on cookie-authenticated endpoints', () => {
    const options = resolveCorsOptionsForRequest({
      origin: 'https://evil.example.test',
      pathname: '/auth/oauth2/consent',
      domainBase: 'trainingload',
      trustedOrigins: [],
      trustedAllowedHeaders: ['Content-Type', 'Authorization'],
    });

    expect(options.origin).toBe(false);
    expect(options.credentials).toBe(false);
  });

  it('disables wildcard CORS on /mcp when local/self-host mode forbids wildcard MCP origins', () => {
    const options = resolveCorsOptionsForRequest({
      origin: 'https://evil.example.test',
      pathname: '/mcp',
      trustedOrigins: [],
      trustedAllowedHeaders: ['Content-Type', 'Authorization'],
      allowWildcardPublicMcpCors: false,
    });

    expect(options.origin).toBe(false);
    expect(options.credentials).toBe(false);
  });

  it('strips Access-Control-Allow-Credentials when Access-Control-Allow-Origin is wildcard', () => {
    const headers = new Map<string, string>([
      ['Access-Control-Allow-Origin', '*'],
      ['Access-Control-Allow-Credentials', 'true'],
    ]);
    stripCredentialsForWildcardCors({
      getHeader: (name) => headers.get(name),
      removeHeader: (name) => headers.delete(name),
    });
    expect(headers.has('Access-Control-Allow-Credentials')).toBe(false);

    const trustedHeaders = new Map<string, string>([
      ['Access-Control-Allow-Origin', 'https://app.trainingload.ai'],
      ['Access-Control-Allow-Credentials', 'true'],
    ]);
    stripCredentialsForWildcardCors({
      getHeader: (name) => trustedHeaders.get(name),
      removeHeader: (name) => trustedHeaders.delete(name),
    });
    expect(trustedHeaders.get('Access-Control-Allow-Credentials')).toBe('true');
  });
});

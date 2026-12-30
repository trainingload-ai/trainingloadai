import { describe, expect, it, jest } from '@jest/globals';

const mockAuthInstance = {
  api: {
    getOAuthServerConfig: jest.fn(),
    getOpenIdConfig: jest.fn(),
  },
};
const getAuthConfigMock = jest.fn(() => mockAuthInstance);
const authorizationServerHandler = jest.fn(
  async () =>
    new Response(JSON.stringify({ issuer: 'https://api.example.test/auth' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
);
const openIdConfigurationHandler = jest.fn(
  async () =>
    new Response(JSON.stringify({ issuer: 'https://api.example.test/auth' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
);
const getDeploymentOAuthMetadataHandlersMock = jest.fn((_auth: typeof mockAuthInstance) => ({
  authorizationServer: authorizationServerHandler,
  openIdConfiguration: openIdConfigurationHandler,
}));
const hasDeploymentOAuthMetadataFactoryMock = jest.fn(() => true);

jest.mock('@thallesp/nestjs-better-auth', () => ({
  AllowAnonymous: () => () => undefined,
}));
jest.mock('better-auth/oauth2', () => ({
  verifyBearerToken: jest.fn(),
}));
jest.mock('@/auth', () => ({
  getAuthConfig: getAuthConfigMock,
}));
jest.mock('@/auth/deployment-oauth-metadata', () => ({
  getDeploymentOAuthMetadataHandlers: getDeploymentOAuthMetadataHandlersMock,
  hasDeploymentOAuthMetadataFactory: hasDeploymentOAuthMetadataFactoryMock,
}));

import { OAuthMetadataController } from '../oauth-metadata.controller';

describe('OAuthMetadataController', () => {
  const request = {
    protocol: 'https',
    method: 'GET',
    originalUrl: '/.well-known/oauth-authorization-server',
    headers: { host: 'api.example.test' },
    get: (name: string) =>
      name.toLowerCase() === 'host' ? 'api.example.test' : undefined,
  } as never;

  function response() {
    const res = {
      json: jest.fn(),
      setHeader: jest.fn(),
      status: jest.fn(),
      send: jest.fn(),
    };
    res.json.mockReturnValue(res);
    res.status.mockReturnValue(res);
    res.send.mockReturnValue(res);
    return res;
  }

  function controller() {
    const bearer = {
      getBaseUrl: () => 'https://api.example.test',
      getResourceUrl: (_req: unknown, resourcePath: string) =>
        `https://api.example.test${resourcePath}`,
    };
    return new OAuthMetadataController(bearer as never);
  }

  it('uses MCP metadata for the root compatibility endpoint', () => {
    const res = response();

    controller().protectedResource(request, res as never);

    expect(res.json).toHaveBeenCalledWith({
      resource: 'https://api.example.test/mcp',
      authorization_servers: ['https://api.example.test/auth'],
      scopes_supported: [
        'profile:read',
        'training:read',
        'activity:read',
        'plan:read',
        'health:read',
        'competition:read',
        'plan:draft',
        'plan:update',
        'plan:delete',
        'plan:link',
        'activity:import',
      ],
      bearer_methods_supported: ['header'],
    });
  });

  it('publishes a dedicated OAuth REST resource document', () => {
    const res = response();

    controller().oauthProtectedResource(request, res as never);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ resource: 'https://api.example.test/oauth' }),
    );
  });

  it('lazily reuses the shared getAuthConfig() singleton for OAuth metadata endpoints', async () => {
    getAuthConfigMock.mockClear();
    getDeploymentOAuthMetadataHandlersMock.mockClear();

    const ctrl = controller();
    expect(getAuthConfigMock).not.toHaveBeenCalled();

    const res1 = response();
    await ctrl.authorizationServer(request, res1 as never);
    const res2 = response();
    await ctrl.authorizationServerWithIssuerPath(request, res2 as never);
    const res3 = response();
    await ctrl.openIdConfiguration(request, res3 as never);

    expect(getAuthConfigMock).toHaveBeenCalledTimes(3);
    expect(getDeploymentOAuthMetadataHandlersMock).toHaveBeenCalledTimes(3);
    for (const call of getDeploymentOAuthMetadataHandlersMock.mock.calls) {
      expect(call[0]).toBe(mockAuthInstance);
    }
    expect(res1.status).toHaveBeenCalledWith(200);
    expect(res2.status).toHaveBeenCalledWith(200);
    expect(res3.status).toHaveBeenCalledWith(200);
  });

  it('returns 404 when no deployment OAuth metadata factory is registered', async () => {
    hasDeploymentOAuthMetadataFactoryMock.mockReturnValueOnce(false);
    const res = response();

    expect(() =>
      controller().protectedResource(request, res as never),
    ).toThrow('OAuth metadata is not enabled in this deployment');

    hasDeploymentOAuthMetadataFactoryMock.mockReturnValueOnce(false);
    await expect(
      controller().authorizationServer(request, res as never),
    ).rejects.toThrow('OAuth metadata is not enabled in this deployment');
  });
});

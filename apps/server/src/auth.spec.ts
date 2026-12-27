import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

const betterAuthMock = jest.fn();
const prismaAdapterMock = jest.fn((..._args: unknown[]) => ({ id: 'mock-prisma-adapter' }));
const getDeploymentAuthPluginsMock = jest.fn((..._args: unknown[]) => []);

jest.mock('better-auth', () => ({
  betterAuth: (...args: unknown[]) => betterAuthMock(...args),
}));
jest.mock('better-auth/api', () => ({
  APIError: class APIError extends Error {},
  createAuthEndpoint: jest.fn((...args: unknown[]) => args),
  createAuthMiddleware: (fn: unknown) => fn,
  getOAuthState: jest.fn(),
}));
jest.mock('better-auth/cookies', () => ({
  setSessionCookie: jest.fn(),
}));
jest.mock('better-auth/plugins', () => ({
  bearer: () => ({ id: 'bearer' }),
  emailOTP: () => ({ id: 'email-otp' }),
  jwt: () => ({ id: 'jwt' }),
}));
jest.mock('better-auth/adapters/prisma', () => ({
  prismaAdapter: (...args: unknown[]) => prismaAdapterMock(...args),
}));
jest.mock('@prisma/client', () => ({
  PrismaClient: jest.fn(() => ({})),
}));
jest.mock('./auth/deployment-auth-plugins', () => ({
  getDeploymentAuthPlugins: (...args: unknown[]) =>
    getDeploymentAuthPluginsMock(...args),
  getDeploymentAuthMailDelivery: jest.fn(() => null),
  getDeploymentTrustedOrigins: jest.fn(() => []),
  getDeploymentSocialProviders: jest.fn(() => ({})),
}));

import * as authModule from './auth';

describe('auth.ts lazy Better Auth singleton', () => {
  beforeEach(() => {
    authModule.resetAuthConfigForTests();
    betterAuthMock.mockReset();
    prismaAdapterMock.mockClear();
    getDeploymentAuthPluginsMock.mockReset();
    getDeploymentAuthPluginsMock.mockReturnValue([]);
  });

  afterEach(() => {
    authModule.resetAuthConfigForTests();
  });

  it('does not eagerly invoke betterAuth() on module import and does not export a top-level auth instance', () => {
    expect(betterAuthMock).not.toHaveBeenCalled();
    expect('auth' in authModule).toBe(false);
  });

  it('memoizes getAuthConfig() to a single Better Auth instance and supports resetAuthConfigForTests()', () => {
    let seq = 0;
    betterAuthMock.mockImplementation(() => ({
      instanceId: ++seq,
      api: {},
    }));

    const first = authModule.getAuthConfig();
    const second = authModule.getAuthConfig();

    expect(first).toBe(second);
    expect(betterAuthMock).toHaveBeenCalledTimes(1);

    authModule.resetAuthConfigForTests();
    const third = authModule.getAuthConfig();

    expect(third).not.toBe(first);
    expect(betterAuthMock).toHaveBeenCalledTimes(2);
  });

  it('runs empty t_oauth_resource seedResources() only once (2 INSERTs, 0 unique key conflicts) across repeated getAuthConfig() calls', async () => {
    const seededIdentifiers = new Set<string>();
    const insertAttempts: string[] = [];
    const uniqueKeyErrors: Error[] = [];
    let initRoundCount = 0;
    const pendingInits: Array<Promise<void>> = [];

    // Models @better-auth/oauth-provider's findOne -> create seedResources()
    // behavior on an empty t_oauth_resource table with a unique identifier index.
    const oauthResources = [
      'http://127.0.0.1:3001/mcp',
      'http://127.0.0.1:3001/oauth',
    ];
    getDeploymentAuthPluginsMock.mockReturnValue([
      {
        id: 'oauth-provider',
        init: async () => {
          initRoundCount += 1;
          for (const identifier of oauthResources) {
            const exists = seededIdentifiers.has(identifier);
            // Yield microtask to mirror async adapter.findOne() before create().
            await Promise.resolve();
            if (!exists) {
              insertAttempts.push(identifier);
              if (seededIdentifiers.has(identifier)) {
                const err = new Error(
                  'duplicate key value violates unique constraint "t_oauth_resource_identifier_key"',
                );
                uniqueKeyErrors.push(err);
                continue;
              }
              seededIdentifiers.add(identifier);
            }
          }
        },
      },
    ]);

    betterAuthMock.mockImplementation(
      (options: { plugins?: Array<{ init?: () => Promise<void> }> }) => {
        for (const plugin of options.plugins ?? []) {
          if (typeof plugin?.init === 'function') {
            pendingInits.push(plugin.init());
          }
        }
        return { api: {} };
      },
    );

    // Simulate AppModule.forRoot(getAuthConfig()) + OAuthMetadataController reading getAuthConfig().
    const instanceFromAppModule = authModule.getAuthConfig();
    const instanceFromMetadataController = authModule.getAuthConfig();
    await Promise.all(pendingInits);

    expect(instanceFromMetadataController).toBe(instanceFromAppModule);
    expect(betterAuthMock).toHaveBeenCalledTimes(1);
    expect(initRoundCount).toBe(1);
    expect(insertAttempts).toEqual(oauthResources);
    expect(seededIdentifiers.size).toBe(2);
    expect(uniqueKeyErrors).toEqual([]);
  });
});

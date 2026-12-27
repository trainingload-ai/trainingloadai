import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';
import { PUBLIC_DEMO_CAPABILITIES } from '@shared/public-demo-policy';
import { PUBLIC_DEMO_ACCESS_METADATA } from '@/public-demo/allow-public-demo.decorator';
import { isGloballyThrottledApiPath } from '@/guard/api-throttler.guard';

jest.mock('../../../auth', () => ({
  getAuthConfig: jest.fn(),
  sendOtpEmailInternal: jest.fn(),
}));
jest.mock('@thallesp/nestjs-better-auth', () => ({
  AuthService: class {},
  Optional: () => () => undefined,
  AllowAnonymous: () => () => undefined,
}));
jest.mock('better-auth/node', () => ({
  fromNodeHeaders: (headers: unknown) => headers,
}));

import { UsersController } from '../user.controller';
import { AiDataConsentService } from '@/ai-data-consent/ai-data-consent.service';
import { UserLocationContextService } from '@/weather/user-location-context.service';

function createController(userLocationContext: {
  upsertFromClient: jest.Mock;
}) {
  return new UsersController(
    {} as never,
    {} as never,
    {} as never,
    { t: (key: string) => key } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    userLocationContext as never,
  );
}

describe('UsersController PUT /users/location-context', () => {
  it('registers Public Demo metadata and global API throttling on /users/location-context', () => {
    const capability = Reflect.getMetadata(
      PUBLIC_DEMO_ACCESS_METADATA,
      UsersController.prototype.updateLocationContext,
    );
    expect(capability).toBe(PUBLIC_DEMO_CAPABILITIES.AI_PASSIVE_GENERATION);
    expect(isGloballyThrottledApiPath('/users/location-context')).toBe(true);
  });

  it('returns an idempotent IGNORED no-op in Public Demo without writing to DB', async () => {
    const upsertFromClient = jest.fn();
    const controller = createController({ upsertFromClient });

    const result = await controller.updateLocationContext(
      'demo-owner',
      { subject: 'demo_guest', ownerUserId: 'demo-owner' } as never,
      {
        latitude: 31.23,
        longitude: 121.47,
        capturedAt: new Date().toISOString(),
        accuracyMeters: 200,
      },
    );

    expect(result).toEqual({
      ok: true,
      status: 'IGNORED',
      observedAt: null,
    });
    expect(upsertFromClient).not.toHaveBeenCalled();
  });

  it('delegates valid payloads to UserLocationContextService and never echoes coordinates', async () => {
    const capturedAt = new Date().toISOString();
    const upsertFromClient = jest.fn(async () => ({
      ok: true as const,
      status: 'UPDATED' as const,
      observedAt: capturedAt,
    }));
    const controller = createController({ upsertFromClient });

    const result = await controller.updateLocationContext('user-1', null, {
      latitude: 31.23456,
      longitude: 121.47891,
      capturedAt,
      accuracyMeters: 150,
    });

    expect(result).toEqual({
      ok: true,
      status: 'UPDATED',
      observedAt: capturedAt,
    });
    expect(JSON.stringify(result)).not.toMatch(/31\.23|121\.47/);
    expect(upsertFromClient).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        latitude: 31.23456,
        longitude: 121.47891,
        capturedAt,
        accuracyMeters: 150,
      }),
    );
  });

  it('returns THROTTLED and CONSENT_REQUIRED statuses transparently', async () => {
    const capturedAt = new Date().toISOString();
    const upsertFromClient = jest
      .fn<() => Promise<{ ok: boolean; status: 'CONSENT_REQUIRED' | 'THROTTLED'; observedAt: string | null }>>()
      .mockResolvedValueOnce({
        ok: true,
        status: 'THROTTLED',
        observedAt: capturedAt,
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 'CONSENT_REQUIRED',
        observedAt: null,
      });
    const controller = createController({ upsertFromClient });

    await expect(
      controller.updateLocationContext('user-1', null, {
        latitude: 31.23,
        longitude: 121.47,
        capturedAt,
      }),
    ).resolves.toEqual({
      ok: true,
      status: 'THROTTLED',
      observedAt: capturedAt,
    });

    await expect(
      controller.updateLocationContext('user-1', null, {
        latitude: 31.23,
        longitude: 121.47,
        capturedAt,
      }),
    ).resolves.toEqual({
      ok: true,
      status: 'CONSENT_REQUIRED',
      observedAt: null,
    });
  });

  it('rejects invalid coordinates, stale/future timestamps, and out-of-range accuracyMeters with 400', async () => {
    const upsertFromClient = jest.fn();
    const controller = createController({ upsertFromClient });
    const nowIso = new Date().toISOString();

    await expect(
      controller.updateLocationContext('user-1', null, {
        latitude: 0,
        longitude: 0,
        capturedAt: nowIso,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      controller.updateLocationContext('user-1', null, {
        latitude: 95,
        longitude: 121.47,
        capturedAt: nowIso,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      controller.updateLocationContext('user-1', null, {
        latitude: 31.23,
        longitude: 121.47,
        capturedAt: new Date(Date.now() - 31 * 60_000).toISOString(),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      controller.updateLocationContext('user-1', null, {
        latitude: 31.23,
        longitude: 121.47,
        capturedAt: new Date(Date.now() + 3 * 60_000).toISOString(),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      controller.updateLocationContext('user-1', null, {
        latitude: 31.23,
        longitude: 121.47,
        capturedAt: nowIso,
        accuracyMeters: 25_000,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(upsertFromClient).not.toHaveBeenCalled();
  });

  it('gates PUT /users/location-context by Cloud AI consent (CONSENT_REQUIRED) while allowing Self-host with zero DB AI_DATA_CONSENT rows (UPDATED)', async () => {
    const prevSelfHost = process.env.SELF_HOST_MODE;
    const prevDeployment = process.env.DEPLOYMENT_MODE;
    const prevProvider = process.env.AI_PROVIDER;
    const prevOpenAiKey = process.env.OPENAI_API_KEY;
    const capturedAt = new Date().toISOString();

    const makeStack = () => {
      const findSetting = jest.fn(async () => null);
      const findUser = jest.fn(async () => ({
        accountDeletionRequestedAt: null,
      }));
      const usersQuery = {
        settings: () => ({ findUnique: findSetting }),
        users: () => ({ findUnique: findUser }),
      };
      const consentService = new AiDataConsentService(usersQuery as never);
      const queryRaw = jest.fn(async () => [
        {
          observedAt: new Date(capturedAt),
        },
      ]);
      const prisma = {
        $queryRaw: queryRaw,
      };
      const locationService = new UserLocationContextService(
        prisma as never,
        consentService,
        usersQuery as never,
      );
      const controller = new UsersController(
        {} as never,
        {} as never,
        {} as never,
        { t: (key: string) => key } as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        locationService,
      );
      return { controller, findSetting, queryRaw, locationService };
    };

    try {
      // 1. Cloud mode without DB AI_DATA_CONSENT row -> CONSENT_REQUIRED, zero DB location writes
      delete process.env.SELF_HOST_MODE;
      delete process.env.DEPLOYMENT_MODE;
      process.env.AI_PROVIDER = 'openai';
      process.env.OPENAI_API_KEY = 'sk-test-key';

      const cloud = makeStack();
      const cloudRes = await cloud.controller.updateLocationContext(
        'cloud-user',
        null,
        {
          latitude: 31.23,
          longitude: 121.47,
          capturedAt,
          accuracyMeters: 200,
        },
      );
      expect(cloudRes).toEqual({
        ok: true,
        status: 'CONSENT_REQUIRED',
        observedAt: null,
      });
      expect(cloud.findSetting).toHaveBeenCalledTimes(1);
      expect(cloud.queryRaw).not.toHaveBeenCalled();
      cloud.locationService.onModuleDestroy();

      // 2. Self-host mode with ZERO DB AI_DATA_CONSENT rows -> UPDATED without touching AI_DATA_CONSENT setting
      process.env.SELF_HOST_MODE = 'true';
      const selfHost = makeStack();
      const selfHostRes = await selfHost.controller.updateLocationContext(
        'selfhost-owner',
        null,
        {
          latitude: 31.23,
          longitude: 121.47,
          capturedAt,
          accuracyMeters: 200,
        },
      );
      expect(selfHostRes).toEqual({
        ok: true,
        status: 'UPDATED',
        observedAt: capturedAt,
      });
      expect(selfHost.findSetting).not.toHaveBeenCalled();
      expect(selfHost.queryRaw).toHaveBeenCalledTimes(1);
      selfHost.locationService.onModuleDestroy();
    } finally {
      if (prevSelfHost === undefined) delete process.env.SELF_HOST_MODE;
      else process.env.SELF_HOST_MODE = prevSelfHost;
      if (prevDeployment === undefined) delete process.env.DEPLOYMENT_MODE;
      else process.env.DEPLOYMENT_MODE = prevDeployment;
      if (prevProvider === undefined) delete process.env.AI_PROVIDER;
      else process.env.AI_PROVIDER = prevProvider;
      if (prevOpenAiKey === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = prevOpenAiKey;
    }
  });
});

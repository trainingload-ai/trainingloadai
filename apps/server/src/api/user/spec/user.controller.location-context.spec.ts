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
      .fn()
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
});

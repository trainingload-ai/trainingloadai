import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, jest } from '@jest/globals';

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

describe('UsersController settings atomic swim-pool & preferredLocale (SA-06, SA-09)', () => {
  function createController() {
    const upserts: Array<{ category: string; value: string }> = [];
    const tx = {
      userSetting: {
        upsert: jest.fn(async ({ create }: { create: { category: string; value: string } }) => {
          upserts.push({ category: create.category, value: create.value });
          return create;
        }),
      },
    };
    const prisma = {
      $transaction: jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) =>
        cb(tx),
      ),
    };
    const users = {
      settings: (client?: typeof tx) =>
        client?.userSetting ?? {
          findMany: jest.fn(async () => [
            { category: 'UNIT_SYSTEM', value: 'metric' },
            { category: 'SWIM_POOL_LENGTH', value: '50' },
            { category: 'SWIM_POOL_LENGTH_UNIT', value: 'METER' },
          ]),
        },
      users: () => ({
        findUnique: jest.fn(async () => ({ preferredLocale: 'zh' })),
      }),
    };
    const controller = Object.create(UsersController.prototype) as UsersController;
    Object.assign(controller, { prisma, users });
    return { controller, prisma, tx, upserts };
  }

  it('persists both swim pool length and unit inside one transaction and returns normalized values (SA-06)', async () => {
    const { controller, prisma, upserts } = createController();
    const res = await controller.updateSwimPoolSettings('user-1', {
      length: '25.00',
      unit: 'YARD',
    });

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(upserts).toEqual([
      { category: 'SWIM_POOL_LENGTH', value: '25' },
      { category: 'SWIM_POOL_LENGTH_UNIT', value: 'YARD' },
    ]);
    expect(res).toEqual({
      SWIM_POOL_LENGTH: '25',
      SWIM_POOL_LENGTH_UNIT: 'YARD',
    });
  });

  it('rejects invalid unit or length before writing either field (SA-06)', async () => {
    const { controller, prisma, upserts } = createController();
    await expect(
      controller.updateSwimPoolSettings('user-1', {
        length: 25,
        unit: 'FEET',
      }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      controller.updateSwimPoolSettings('user-1', {
        length: 2,
        unit: 'METER',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(upserts).toEqual([]);
  });

  it('includes preferredLocale in GET /users/settings (SA-09)', async () => {
    const { controller } = createController();
    const settings = await controller.getUserSettings('user-1');
    expect(settings).toEqual({
      UNIT_SYSTEM: 'metric',
      SWIM_POOL_LENGTH: '50',
      SWIM_POOL_LENGTH_UNIT: 'METER',
      preferredLocale: 'zh',
    });
  });
});

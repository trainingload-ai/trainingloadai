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

function createHarness() {
  const settings = {
    createMany: jest.fn(async () => ({ count: 0 })),
    upsert: jest.fn(async () => undefined),
  };
  const controller = new UsersController(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { settings: () => settings } as never,
    {} as never,
  );

  return { controller, settings };
}

describe('UsersController.updateUserSetting', () => {
  it('initializes a legacy week preference without overwriting an existing account setting', async () => {
    const { controller, settings } = createHarness();
    await controller.updateUserSetting('user-week', 'calendar_week_start', { value: 'sunday', onlyIfUnset: true });
    expect(settings.createMany).toHaveBeenCalledWith({
      data: [{ userId: 'user-week', category: 'CALENDAR_WEEK_START', value: 'sunday' }], skipDuplicates: true,
    });
    expect(settings.upsert).not.toHaveBeenCalled();
  });
  it.each(['monday', 'sunday'])('persists the calendar week start %s', async (value) => {
    const { controller, settings } = createHarness();
    await expect(controller.updateUserSetting('user-week', 'calendar_week_start', { value }))
      .resolves.toBe(true);
    expect(settings.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: { userId: 'user-week', category: 'CALENDAR_WEEK_START', value },
    }));
  });

  it.each(['Sunday', '0', '7', 'tuesday'])('rejects invalid calendar week start %s', async (value) => {
    const { controller, settings } = createHarness();
    await expect(controller.updateUserSetting('user-week', 'calendar_week_start', { value }))
      .rejects.toThrow();
    expect(settings.upsert).not.toHaveBeenCalled();
  });
  it('rejects writes to settings outside the public Core contract', async () => {
    const { controller, settings } = createHarness();

    await expect(
      controller.updateUserSetting(
        'user-1',
        'ai_plan',
        { value: 'PLUS' },
        undefined,
      ),
    ).rejects.toMatchObject({
      response: {
        code: 10003,
        message: 'This setting is not user-configurable',
      },
    });
    expect(settings.upsert).not.toHaveBeenCalled();
  });
});

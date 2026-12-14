import { jest } from '@jest/globals';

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

import { FeatureAccessController } from '@/access/feature-access.controller';
import { AthleteMemoryController } from '@/athlete-memory/presentation/athlete-memory.controller';
import { NotificationController } from '@/api/notification/notification.controller';
import { UsersController } from '@/api/user/user.controller';
import { PUBLIC_DEMO_ACCESS_METADATA } from '@/public-demo/allow-public-demo.decorator';
import { PUBLIC_DEMO_CAPABILITIES } from '@shared/public-demo-policy';

function capability(controller: { prototype: object }, handler: string) {
  return Reflect.getMetadata(
    PUBLIC_DEMO_ACCESS_METADATA,
    (controller.prototype as Record<string, unknown>)[handler],
  );
}

describe('Public Demo account reads', () => {
  it.each([
    [UsersController, 'getUserSettings'],
    [UsersController, 'listOAuthAuthorizations'],
    [FeatureAccessController, 'getFeatures'],
  ])('allows the profile read capability for %p.%s', (controller, handler) => {
    expect(capability(controller, handler)).toBe(
      PUBLIC_DEMO_CAPABILITIES.PROFILE_READ,
    );
  });

  it.each([
    [AthleteMemoryController, 'document'],
    [AthleteMemoryController, 'preference'],
  ])('allows the AI history capability for %p.%s', (controller, handler) => {
    expect(capability(controller, handler)).toBe(
      PUBLIC_DEMO_CAPABILITIES.AI_HISTORY_READ,
    );
  });

  it('allows the notifications read capability for NotificationController.list', () => {
    expect(capability(NotificationController, 'list')).toBe(
      PUBLIC_DEMO_CAPABILITIES.NOTIFICATIONS_READ,
    );
  });

  it.each([
    [UsersController, 'updateUserSetting'],
    [UsersController, 'revokeOAuthAuthorization'],
    [AthleteMemoryController, 'save'],
    [AthleteMemoryController, 'setPreference'],
    [NotificationController, 'read'],
    [NotificationController, 'readAll'],
  ])('keeps the mutation %p.%s denied by default', (controller, handler) => {
    expect(capability(controller, handler)).toBeUndefined();
  });
});

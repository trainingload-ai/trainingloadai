import { describe, expect, it, jest } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { ModulesContainer } from '@nestjs/core';
import { featureAccessSnapshot } from '../access/feature-access.types';
import * as path from 'node:path';
import * as os from 'node:os';

import { LocalAccountDeletionObligationsService } from '../account-lifecycle/local-account-deletion-obligations.service';
import { MonthlyHealthBaselineSchedulerService } from '../health-data/monthly-baseline/monthly-health-baseline.scheduler';
import { MonthlyHealthBaselineService } from '../health-data/monthly-baseline/monthly-health-baseline.service';

jest.mock('@garmin/fitsdk', () => ({
  Encoder: jest.fn(),
  Profile: {},
}));

jest.mock('@thallesp/nestjs-better-auth', () => {
  const { Global, Module } =
    jest.requireActual<typeof import('@nestjs/common')>('@nestjs/common');

  class AuthService {
    readonly api = { getSession: jest.fn() };
  }

  class TestAuthModule {}
  Global()(TestAuthModule);
  Module({ providers: [AuthService], exports: [AuthService] })(TestAuthModule);

  const decorator = () => () => undefined;
  return {
    AuthModule: { forRoot: () => TestAuthModule },
    AuthService,
    AllowAnonymous: decorator,
    Optional: decorator,
    Session: decorator,
  };
});

jest.mock('better-auth/node', () => ({
  fromNodeHeaders: jest.fn((headers: unknown) => headers),
}));

jest.mock('better-auth/oauth2', () => ({
  verifyBearerToken: jest.fn(),
}));

jest.mock('../auth', () => ({
  getAuthConfig: jest.fn(() => ({})),
  sendOtpEmailInternal: jest.fn(),
}));

describe('self-host AppModule dependency injection', () => {
  it('compiles with the local account billing adapter and no cloud adapter', async () => {
    const previous = {
      SELF_HOST_MODE: process.env.SELF_HOST_MODE,
      BILLING_PROVIDER: process.env.BILLING_PROVIDER,
      STORAGE_STRATEGY: process.env.STORAGE_STRATEGY,
      LOCAL_STORAGE_PATH: process.env.LOCAL_STORAGE_PATH,
    };
    process.env.SELF_HOST_MODE = 'core-local';
    process.env.BILLING_PROVIDER = 'none';
    process.env.STORAGE_STRATEGY = 'LOCAL';
    process.env.LOCAL_STORAGE_PATH = path.join(
      os.tmpdir(),
      'starshards-self-host-app-module-di-storage',
    );

    const { SelfHostAppModule } = await import('../self-host-app.module');
    const { AppModule } = await import('../app.module');
    const { PersonalIntegrationsModule } =
      await import('../api/personal/personal.module');
    const importedModules = (root: any, visited = new Set<any>()): Set<any> => {
      if (!root || visited.has(root)) return visited;
      visited.add(root);
      if (root.module) importedModules(root.module, visited);
      for (const child of root.imports ??
        Reflect.getMetadata('imports', root) ??
        [])
        importedModules(child.forwardRef ? child.forwardRef() : child, visited);
      return visited;
    };
    // ManagedAppModule composes the common AppModule, never SelfHostAppModule.
    // Verify the real module graph so an accidental transitive import is caught.
    expect(importedModules(AppModule).has(PersonalIntegrationsModule)).toBe(
      false,
    );
    expect(
      importedModules(SelfHostAppModule).has(PersonalIntegrationsModule),
    ).toBe(true);
    try {
      const moduleRef = await Test.createTestingModule({
        imports: [SelfHostAppModule],
      }).compile();

      expect(
        moduleRef.get(LocalAccountDeletionObligationsService, {
          strict: false,
        }),
      ).toBeInstanceOf(LocalAccountDeletionObligationsService);
      expect(
        moduleRef.get(MonthlyHealthBaselineService, { strict: false }),
      ).toBeInstanceOf(MonthlyHealthBaselineService);
      expect(
        moduleRef.get(MonthlyHealthBaselineSchedulerService, { strict: false }),
      ).toBeInstanceOf(MonthlyHealthBaselineSchedulerService);
      const modules = moduleRef.get(ModulesContainer, { strict: false });
      const liveProviders = [...modules.values()].flatMap((module) =>
        [...module.providers.values()].map((provider) => provider.name),
      );
      expect(liveProviders).toEqual(
        expect.arrayContaining([
          'AthleteStateDecisionService',
          'ActivityAiReviewService',
          'ReviewDigestQueryService',
        ]),
      );
      const retired = [
        'ReviewCronService',
        'ReviewWorkerService',
        'ActivityAiReviewWorkerService',
        'ReviewScheduleService',
        'CoachPeriodReviewRuntimeService',
        'ReviewDigestService',
      ];
      expect(
        liveProviders.filter((name) => retired.includes(String(name))),
      ).toEqual([]);
      expect(
        [...modules.values()].flatMap((module) =>
          [...module.controllers.values()].map((controller) => controller.name),
        ),
      ).not.toContain('ReviewScheduleController');
      await moduleRef.close();
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }, 30_000);
});

it('keeps the v1 entitlement key disabled for retired period reports', () => {
  const granted = featureAccessSnapshot({ allowed: true, reason: 'GRANTED' });
  expect(granted.features['ai.periodReview']).toEqual({
    allowed: false,
    reason: 'FEATURE_DISABLED',
  });
  expect(granted.features['ai.activityReview'].allowed).toBe(true);
});

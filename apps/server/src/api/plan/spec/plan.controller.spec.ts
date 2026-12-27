jest.mock('@thallesp/nestjs-better-auth', () => ({
  AuthService: class {},
}));
jest.mock('better-auth/node', () => ({
  fromNodeHeaders: jest.fn((headers) => headers),
}));
jest.mock('better-auth/oauth2', () => ({
  verifyBearerToken: jest.fn(),
}));

import {
  ConflictException,
  GoneException,
  RequestMethod,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { OAuthHybridAuthGuard } from '@/oauth/oauth-hybrid-auth.guard';
import { PUBLIC_DEMO_ACCESS_METADATA } from '@/public-demo/allow-public-demo.decorator';
import { PUBLIC_DEMO_CAPABILITIES } from '@shared/public-demo-policy';
import { PlanController } from '../controllers/plan.controller';
import type { PlanService } from '../plan.service';
import type { PlanSummaryService } from '../application/plan-summary.service';
import type { PlanStartService } from '../application/plan-start.service';
import type { PlanQueryService } from '../application/plan-query.service';
import type { PlanCalendarDraftService } from '../application/plan-calendar-draft.service';
import type { UpdatePlanDto } from '../dto/update-plan.dto';

function createControllerHarness() {
  const planService = {
    getPlanDetail: jest.fn(),
    updatePlan: jest.fn(),
  };
  const planSummary = {
    summarize: jest.fn(),
  };
  const starts = {
    confirmCalendarAdjustment: jest.fn(),
  };
  const queries = {};
  const calendarDrafts = {
    proposalContext: jest.fn(),
  };

  const controller = new PlanController(
    planService as unknown as PlanService,
    planSummary as unknown as PlanSummaryService,
    starts as unknown as PlanStartService,
    queries as unknown as PlanQueryService,
    calendarDrafts as unknown as PlanCalendarDraftService,
  );

  return {
    controller,
    planService,
    starts,
    calendarDrafts,
  };
}

describe('PlanController', () => {
  describe('GET /plans/:planId/automation legacy read-only compatibility fallback', () => {
    it('registers a read-only GET :planId/automation route with the same auth and public-demo metadata as GET :planId', () => {
      expect(Reflect.getMetadata(PATH_METADATA, PlanController)).toBe('plans');
      expect(Reflect.getMetadata(GUARDS_METADATA, PlanController)).toEqual(
        expect.arrayContaining([OAuthHybridAuthGuard]),
      );

      expect(
        Reflect.getMetadata(
          PATH_METADATA,
          PlanController.prototype.getAutomationStatus,
        ),
      ).toBe(':planId/automation');
      expect(
        Reflect.getMetadata(
          METHOD_METADATA,
          PlanController.prototype.getAutomationStatus,
        ),
      ).toBe(RequestMethod.GET);
      expect(
        Reflect.getMetadata(
          PUBLIC_DEMO_ACCESS_METADATA,
          PlanController.prototype.getAutomationStatus,
        ),
      ).toBe(PUBLIC_DEMO_CAPABILITIES.PLANS_READ);

      // Ensure no write endpoint (PUT/POST/PATCH/DELETE) is registered on :planId/automation.
      const automationRoutes = Object.getOwnPropertyNames(
        PlanController.prototype,
      )
        .filter((name) => name !== 'constructor')
        .map((name) => {
          const handler = (
            PlanController.prototype as unknown as Record<string, unknown>
          )[name];
          if (typeof handler !== 'function') return null;
          const path = Reflect.getMetadata(PATH_METADATA, handler);
          const method = Reflect.getMetadata(METHOD_METADATA, handler);
          return path === ':planId/automation' ? { name, method } : null;
        })
        .filter((entry): entry is { name: string; method: RequestMethod } =>
          Boolean(entry),
        );

      expect(automationRoutes).toEqual([
        { name: 'getAutomationStatus', method: RequestMethod.GET },
      ]);
    });

    it('returns a harmless retired empty-state DTO for the plan owner without triggering legacy Mobile warning branches', async () => {
      const { controller, planService } = createControllerHarness();
      planService.getPlanDetail.mockResolvedValue({
        plan: { id: 'plan-1', userId: 'user-1', status: 'ACTIVE' },
      });

      const result = await controller.getAutomationStatus('plan-1', 'user-1');

      expect(planService.getPlanDetail).toHaveBeenCalledWith(
        'user-1',
        'plan-1',
        { scope: 'home' },
      );
      expect(result).toEqual({
        enabled: false,
        retired: true,
        revision: null,
        blockedReason: null,
        jobs: [],
      });

      // Mirror legacy Mobile RollingPlanAutomationNotice guards so the banner stays hidden.
      const scheduling = result as Record<string, unknown>;
      const canRestore = Boolean(
        scheduling.hasAuthorization && !scheduling.enabled,
      );
      const needsAttentionFromMissingAuth =
        scheduling.hasAuthorization === false;
      const latest = result.jobs.at(0) as { state?: string } | undefined;
      const interrupted =
        latest?.state === 'BLOCKED' || latest?.state === 'FAILED';

      expect(canRestore).toBe(false);
      expect(needsAttentionFromMissingAuth).toBe(false);
      expect(result.blockedReason).toBeNull();
      expect(interrupted).toBe(false);
    });

    it('rejects requests for another user plan or non-existent plan using GET /plans/:planId ownership enforcement', async () => {
      const { controller, planService } = createControllerHarness();
      const ownership = new Map<string, string>([['plan-1', 'user-1']]);

      planService.getPlanDetail.mockImplementation(
        async (userId: string, planId: string) => {
          if (ownership.get(planId) !== userId) {
            throw new UnprocessableEntityException('Plan not found');
          }
          return { plan: { id: planId, userId } };
        },
      );

      await expect(
        controller.getAutomationStatus('plan-1', 'user-2'),
      ).rejects.toThrow(UnprocessableEntityException);
      await expect(
        controller.getAutomationStatus('plan-1', 'user-2'),
      ).rejects.toThrow('Plan not found');

      await expect(
        controller.getAutomationStatus('missing-plan', 'user-1'),
      ).rejects.toThrow(UnprocessableEntityException);
      await expect(
        controller.getAutomationStatus('missing-plan', 'user-1'),
      ).rejects.toThrow('Plan not found');
    });
  });

  describe('write security red lines', () => {
    it('keeps requireDeleteExpectedRevision: true enforced on PUT /plans/:planId', async () => {
      const { controller, planService } = createControllerHarness();
      const dto = {
        deletedWorkoutIds: ['w-1'],
      } as unknown as UpdatePlanDto;
      planService.updatePlan.mockRejectedValue(
        new ConflictException('WORKOUT_REVISION_REQUIRED'),
      );

      await expect(
        controller.updatePlan('plan-1', 'user-1', dto),
      ).rejects.toThrow(ConflictException);

      expect(planService.updatePlan).toHaveBeenCalledWith(
        'user-1',
        'plan-1',
        dto,
        undefined,
        { requireDeleteExpectedRevision: true },
      );
    });

    it('keeps retired multi-plan lifecycle write routes returning 410 Gone', async () => {
      const { controller } = createControllerHarness();

      await expect(controller.createPlan('user-1')).rejects.toThrow(
        GoneException,
      );
      await expect(
        controller.startOfficialDraft('plan-1', 'user-1', {} as never),
      ).rejects.toThrow(GoneException);
      await expect(
        controller.saveOfficialStartDate('plan-1', 'user-1', {} as never),
      ).rejects.toThrow(GoneException);
      await expect(
        controller.startConversation('plan-1', 'user-1'),
      ).rejects.toThrow(GoneException);
      await expect(controller.activatePlan('plan-1', 'user-1')).rejects.toThrow(
        GoneException,
      );
      await expect(controller.pausePlan('plan-1', 'user-1')).rejects.toThrow(
        GoneException,
      );
      await expect(controller.completePlan('plan-1', 'user-1')).rejects.toThrow(
        GoneException,
      );
      await expect(controller.cancelPlan('plan-1', 'user-1')).rejects.toThrow(
        GoneException,
      );
    });

    it('keeps 409 conflict acknowledgement guard intact on confirmCalendarAdjustment', async () => {
      const { controller, starts, calendarDrafts } = createControllerHarness();
      calendarDrafts.proposalContext.mockResolvedValue({
        conflicts: [{ date: '2026-12-15', kind: 'DAY_MARKER' }],
        confirmationToken: 'expected-token',
      });
      starts.confirmCalendarAdjustment.mockImplementation(
        async (
          _userId: string,
          _planId: string,
          _id: string,
          _versionId: string,
          _meta: unknown,
          guard: (presentation: unknown, tx: unknown) => Promise<void>,
        ) => {
          await guard({ edits: [] }, {});
        },
      );

      await expect(
        controller.confirmCalendarAdjustment(
          'user-1',
          'plan-1',
          'adj-1',
          'ver-1',
          { conflictAcknowledgement: 'wrong-token' },
        ),
      ).rejects.toThrow(ConflictException);
    });
  });
});

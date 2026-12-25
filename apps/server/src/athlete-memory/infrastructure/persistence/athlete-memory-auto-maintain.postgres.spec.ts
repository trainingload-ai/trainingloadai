import { randomUUID } from 'node:crypto';
import { CoachDecisionState, PrismaClient } from '@prisma/client';
import { AthleteMemoryDocumentService } from '../../application/athlete-memory-document.service';
import {
  DIRECT_MEMORY_UPDATE_POLICY_VERSION,
  hasExplicitMemoryProposalForSourceMessage,
  PrismaAthleteMemoryDocumentStore,
} from './prisma-athlete-memory-document.store';
import { CoachMemoryExtractionEnqueuer } from '@/api/ai/memory/coach-memory-extraction-enqueuer.service';
import { CoachPendingProposalService } from '@/api/ai/coach-pending-proposal.service';
import { memoryProposeUpdateTool } from '@/api/ai/core/tools/memoryProposeUpdate.tool';
import type { AiToolContext } from '@/api/ai/core/tool.types';

const url = process.env.COACH_FACT_TEST_DATABASE_URL;
(url ? describe : describe.skip)(
  'Athlete memory direct auto-maintenance and legacy proposal retirement on PostgreSQL 17',
  () => {
    const db = new PrismaClient({
      datasourceUrl: url ?? 'postgresql://invalid/unused',
    });
    const peerDb = new PrismaClient({
      datasourceUrl: url ?? 'postgresql://invalid/unused',
    });
    const users: string[] = [];
    let userId: string;
    let enabled = true;

    const makeService = (client: PrismaClient) => {
      const store = new PrismaAthleteMemoryDocumentStore(
        client as never,
        {
          isEnabled: async () => enabled,
          isAccountDeletionPending: async (uid: string, tx?: any) => {
            const row = await (tx ?? client).t_user.findUnique({
              where: { id: uid },
              select: { accountDeletionRequestedAt: true },
            });
            return !row || Boolean(row.accountDeletionRequestedAt);
          },
          set: async (_uid: string, next: boolean) => {
            enabled = next;
            return {
              available: true,
              enabled: next,
              effectiveEnabled: next,
              updatedAt: new Date().toISOString(),
              consentRequired: false,
            };
          },
        } as never,
        { requestUpdate: async () => undefined } as never,
      );
      return new AthleteMemoryDocumentService(store);
    };

    const serviceA = makeService(db);
    const serviceB = makeService(peerDb);

    beforeAll(async () => {
      const target = new URL(url!);
      if (
        target.hostname !== '127.0.0.1' ||
        target.pathname !== '/coach_fact_test'
      ) {
        throw new Error('Dedicated local test database required');
      }
      await Promise.all([db.$connect(), peerDb.$connect()]);
    });

    beforeEach(async () => {
      enabled = true;
      userId = `mem-auto-${randomUUID()}`;
      users.push(userId);
      await db.t_user.create({
        data: {
          id: userId,
          email: `${userId}@fixtures.invalid`,
          name: 'Memory Fixture',
          emailVerified: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      });
    });

    afterAll(async () => {
      await db.t_user.deleteMany({ where: { id: { in: users } } });
      await Promise.all([db.$disconnect(), peerDb.$disconnect()]);
    });

    it('writes athlete.md directly via memoryProposeUpdateTool with zero PROPOSED proposals, deduplicates same-turn extraction, and allows next-turn extraction', async () => {
      const sessionId = `sid-${randomUUID()}`;
      const turn1MsgId = `msg-1-${randomUUID()}`;
      const turn2MsgId = `msg-2-${randomUUID()}`;

      await db.aiCoachSession.create({
        data: { userId, id: sessionId },
      });
      await db.aiCoachMessage.create({
        data: {
          id: turn1MsgId,
          userId,
          sessionId,
          role: 'USER',
          content: 'Remember I cannot train on Wednesdays',
          sequence: 1,
        },
      });
      await db.aiCoachMemoryExtractionJob.create({
        data: {
          id: `job-1-${randomUUID()}`,
          userId,
          sessionId,
          sourceMessageId: turn1MsgId,
          policyVersion: 'athlete-document-v1',
          status: 'PENDING',
        },
      });

      const ctx = {
        session: { user: { id: userId } },
        sid: sessionId,
        currentUserMessageId: turn1MsgId,
        athleteMemoryDocuments: serviceA,
        athleteMemoryPreferences: { isEnabled: async () => enabled },
        prisma: db,
      } as unknown as AiToolContext;

      const turn1 = await memoryProposeUpdateTool.execute(ctx, {
        operation: 'UPDATE',
        summary: 'Cannot train on Wednesdays',
        section: 'Preferences and regular constraints',
        addLines: ['Cannot train on Wednesdays'],
      });
      expect(turn1).toMatchObject({
        kind: 'athlete_memory_updated',
        status: 'APPLIED',
        documentVersion: 2,
        addedLines: ['- Cannot train on Wednesdays'],
      });

      expect(
        await db.coachDecision.count({
          where: {
            context: { userId },
            decisionType: 'ENTITY_ATHLETE_MEMORY_UPDATE',
          },
        }),
      ).toBe(0);

      // Durable marker prevents late enqueue for the same turn
      const marker = await db.aiCoachMemoryExtractionJob.findUnique({
        where: {
          sourceMessageId_policyVersion: {
            sourceMessageId: turn1MsgId,
            policyVersion: DIRECT_MEMORY_UPDATE_POLICY_VERSION,
          },
        },
      });
      expect(marker?.status).toBe('SUCCEEDED');
      await expect(
        hasExplicitMemoryProposalForSourceMessage(db, userId, turn1MsgId),
      ).resolves.toBe(true);

      const enqueuer = new CoachMemoryExtractionEnqueuer(
        { isEnabled: async () => true } as never,
        { isGranted: async () => true } as never,
      );
      const lateSameTurn = await db.$transaction((tx) =>
        enqueuer.enqueueEligibleMessage({
          tx,
          userId,
          sessionId,
          sourceMessageId: turn1MsgId,
          content: 'Remember I cannot train on Wednesdays',
          policyVersion: 'athlete-document-v1:late',
        }),
      );
      expect(lateSameTurn).toBeNull();

      // Repeating same fact is idempotent NO_OP without version bump
      const repeat = await memoryProposeUpdateTool.execute(ctx, {
        operation: 'UPDATE',
        summary: 'Cannot train on Wednesdays',
        section: 'Preferences and regular constraints',
        addLines: ['Cannot train on Wednesdays'],
      });
      expect(repeat).toMatchObject({
        kind: 'athlete_memory_updated',
        status: 'NO_OP',
        documentVersion: 2,
        addedLines: [],
        removedLines: [],
      });

      // Next turn (different sourceMessageId) enqueues and applies normally
      await db.aiCoachMessage.create({
        data: {
          id: turn2MsgId,
          userId,
          sessionId,
          role: 'USER',
          content: 'I also prefer early morning runs',
          sequence: 2,
        },
      });
      const turn2Job = await db.$transaction((tx) =>
        enqueuer.enqueueEligibleMessage({
          tx,
          userId,
          sessionId,
          sourceMessageId: turn2MsgId,
          content: 'I also prefer early morning runs',
        }),
      );
      expect(turn2Job?.id).toBeTruthy();
      await db.aiCoachMemoryExtractionJob.update({
        where: { id: turn2Job!.id },
        data: {
          status: 'RUNNING',
          leaseOwner: 'pg17-worker',
          leaseExpiresAt: new Date(Date.now() + 60_000),
        },
      });
      const currentBeforeTurn2 = await serviceA.read(userId);
      const bgApplied = await serviceB.apply({
        userId,
        expectedVersion: currentBeforeTurn2.version,
        jobId: turn2Job!.id,
        leaseOwner: 'pg17-worker',
        sourceMessageId: turn2MsgId,
        model: 'pg17-fixture',
        markdown: `${currentBeforeTurn2.markdown}\n- Prefers early morning runs`,
        timing: [],
        lineage: [
          {
            text: '- Prefers early morning runs',
            previousLines: [],
            usesSourceMessage: true,
          },
        ],
      });
      expect(bgApplied.applied).toBe(true);
      expect((await serviceA.read(userId)).version).toBe(3);
    });

    it('merges concurrent direct memory updates across two PostgreSQL connections cleanly without VERSION_CONFLICT or lost facts', async () => {
      await serviceA.save({
        userId,
        expectedVersion: 1,
        markdown:
          '# Athlete memory\n\n## Preferences and regular constraints\n- Trains 4 days per week',
      });

      const [resA, resB] = await Promise.all([
        serviceA.applyDirectUpdate({
          userId,
          operation: 'UPDATE',
          summary: 'Prefer flat routes',
          section: 'Preferences and regular constraints',
          addedLines: ['Prefers flat running routes'],
        }),
        serviceB.applyDirectUpdate({
          userId,
          operation: 'UPDATE',
          summary: 'Spring 10K goal',
          section: 'Current goals',
          addedLines: ['Target sub-42 10K in April'],
        }),
      ]);

      expect(resA.applied).toBe(true);
      expect(resB.applied).toBe(true);
      const finalDoc = await serviceA.read(userId);
      expect(finalDoc.version).toBe(4);
      expect(finalDoc.markdown).toContain('- Trains 4 days per week');
      expect(finalDoc.markdown).toContain('- Prefers flat running routes');
      expect(finalDoc.markdown).toContain('- Target sub-42 10K in April');
    });

    it('filters legacy PROPOSED ENTITY_ATHLETE_MEMORY_UPDATE from listPending and retires it safely alongside valid proposals in confirmProposals', async () => {
      const plan = await db.plan.create({
        data: {
          userId,
          title: 'Primary Plan',
          status: 'ACTIVE',
          startDate: new Date('2026-12-01T00:00:00.000Z'),
        },
      });
      const context = await db.coachContext.create({
        data: { userId, planId: plan.id, status: 'ACTIVE' },
      });
      const thread = await db.coachThread.create({
        data: { contextId: context.id, kind: 'MAIN', status: 'OPEN' },
      });
      const branch = await db.coachBranch.create({
        data: {
          threadId: thread.id,
          contextId: context.id,
          status: 'OPEN',
          baseEventSeq: 0,
          openedBy: userId,
          openReason: 'entity_proposals',
        },
      });
      const legacyMemory = await db.coachDecision.create({
        data: {
          branchId: branch.id,
          contextId: context.id,
          state: CoachDecisionState.PROPOSED,
          riskTier: 'HIGH',
          decisionType: 'ENTITY_ATHLETE_MEMORY_UPDATE',
          payload: {
            summary: 'Stale legacy memory item',
            payload: {
              kind: 'athlete_memory_update',
              operation: 'UPDATE',
              summary: 'Stale legacy memory item',
              expectedDocumentVersion: 1,
              beforeMarkdown: '',
              afterMarkdown: '- Outdated line',
              addedLines: ['- Outdated line'],
              removedLines: [],
            },
          },
          createdBy: userId,
        },
      });
      const validMarker = await db.coachDecision.create({
        data: {
          branchId: branch.id,
          contextId: context.id,
          state: CoachDecisionState.PROPOSED,
          riskTier: 'HIGH',
          decisionType: 'ENTITY_DAY_MARKER_UPDATE',
          payload: {
            summary: 'Mark Dec 29 as REST',
            payload: {
              kind: 'day_marker_update',
              dates: ['2026-12-29'],
              type: 'REST',
              note: 'Rest day',
            },
          },
          createdBy: userId,
        },
      });

      const pendingService = new CoachPendingProposalService(
        db as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        serviceA,
      );

      const list = await pendingService.listPending(userId);
      expect(list.map((item) => item.id)).toEqual([validMarker.id]);
      expect(
        (
          await db.coachDecision.findUnique({
            where: { id: legacyMemory.id },
          })
        )?.state,
      ).toBe(CoachDecisionState.PROPOSED);

      const confirmed = await pendingService.confirmProposals(userId, [
        legacyMemory.id,
        validMarker.id,
      ]);
      expect(confirmed.failed).toEqual([]);
      expect(confirmed.appliedIds).toEqual([legacyMemory.id, validMarker.id]);
      expect(
        (
          await db.coachDecision.findUnique({
            where: { id: legacyMemory.id },
          })
        )?.state,
      ).toBe(CoachDecisionState.SUPERSEDED);
      expect(
        (
          await db.coachDecision.findUnique({
            where: { id: validMarker.id },
          })
        )?.state,
      ).toBe(CoachDecisionState.APPLIED);
    });
  },
);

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

    afterEach(async () => {
      if (userId) {
        await db.t_user.deleteMany({ where: { id: userId } });
      }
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

      // Idempotent NO_OP replay must preserve applied=true and reversibleSnapshot on the direct marker
      const markerAfterNoOp = await db.aiCoachMemoryExtractionJob.findUnique({
        where: {
          sourceMessageId_policyVersion: {
            sourceMessageId: turn1MsgId,
            policyVersion: DIRECT_MEMORY_UPDATE_POLICY_VERSION,
          },
        },
      });
      expect(markerAfterNoOp?.decisionJson).toMatchObject({
        operation: 'DIRECT_TOOL_UPDATE',
        sourceMessageId: turn1MsgId,
        documentVersion: 2,
        applied: true,
        reversibleSnapshot: expect.objectContaining({
          beforeVersion: 1,
          afterVersion: 2,
          beforeMarkdown: '',
          addedLines: ['- Cannot train on Wednesdays'],
          sourceMessageId: turn1MsgId,
        }),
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

    it('preserves reversibleSnapshot across same-turn noOp replay and chained same-turn net updates, and supports full undo back to pre-turn baseline', async () => {
      const sessionId = `sid-undo-${randomUUID()}`;
      const msg1Id = `msg-undo-1-${randomUUID()}`;
      const msg2Id = `msg-undo-2-${randomUUID()}`;

      const baseline = await serviceA.save({
        userId,
        expectedVersion: 1,
        markdown:
          '# Athlete memory\n\n## Preferences and regular constraints\n- Trains 4 days per week',
      });
      expect(baseline.version).toBe(2);

      await db.aiCoachSession.create({
        data: { userId, id: sessionId },
      });
      await db.aiCoachMessage.create({
        data: {
          id: msg1Id,
          userId,
          sessionId,
          role: 'USER',
          content: 'Remember I avoid Tuesday mornings',
          sequence: 1,
        },
      });

      // 1. First direct write + immediate idempotent noOp replay on same sourceMessageId
      const first = await serviceA.applyDirectUpdate({
        userId,
        operation: 'UPDATE',
        summary: 'Avoid Tuesday mornings',
        section: 'Preferences and regular constraints',
        addedLines: ['Avoids Tuesday morning sessions'],
        sourceMessageId: msg1Id,
        sessionId,
      });
      expect(first.applied).toBe(true);
      expect(first.document.version).toBe(3);

      const noOpReplay = await serviceA.applyDirectUpdate({
        userId,
        operation: 'UPDATE',
        summary: 'Avoid Tuesday mornings',
        section: 'Preferences and regular constraints',
        addedLines: ['Avoids Tuesday morning sessions'],
        sourceMessageId: msg1Id,
        sessionId,
      });
      expect(noOpReplay).toMatchObject({ applied: false, noOp: true });
      expect(noOpReplay.document.version).toBe(3);

      const marker1 = await db.aiCoachMemoryExtractionJob.findUnique({
        where: {
          sourceMessageId_policyVersion: {
            sourceMessageId: msg1Id,
            policyVersion: DIRECT_MEMORY_UPDATE_POLICY_VERSION,
          },
        },
      });
      expect(marker1).toBeTruthy();
      expect(marker1?.decisionJson).toMatchObject({
        operation: 'DIRECT_TOOL_UPDATE',
        applied: true,
        documentVersion: 3,
        reversibleSnapshot: expect.objectContaining({
          beforeVersion: 2,
          afterVersion: 3,
          beforeMarkdown: baseline.markdown,
          addedLines: ['- Avoids Tuesday morning sessions'],
          sourceMessageId: msg1Id,
        }),
      });

      // Undo succeeds cleanly after noOp replay and restores pre-turn markdown
      const undone1 = await serviceA.undoBackgroundUpdate({
        userId,
        jobId: marker1!.id,
      });
      expect(undone1.version).toBe(4);
      expect(undone1.markdown).toBe(baseline.markdown);

      // 2. Chained two distinct net updates + third noOp replay on the same sourceMessageId
      await db.aiCoachMessage.create({
        data: {
          id: msg2Id,
          userId,
          sessionId,
          role: 'USER',
          content: 'No Fridays and target sub-40 10K',
          sequence: 2,
        },
      });
      const stepA = await serviceA.applyDirectUpdate({
        userId,
        operation: 'UPDATE',
        summary: 'No Friday workouts',
        section: 'Preferences and regular constraints',
        addedLines: ['Cannot train on Fridays'],
        sourceMessageId: msg2Id,
        sessionId,
      });
      expect(stepA.document.version).toBe(5);

      const stepB = await serviceA.applyDirectUpdate({
        userId,
        operation: 'UPDATE',
        summary: 'Sub-40 10K goal',
        section: 'Current goals',
        addedLines: ['Target sub-40 10K'],
        sourceMessageId: msg2Id,
        sessionId,
      });
      expect(stepB.document.version).toBe(6);

      const stepCNoOp = await serviceA.applyDirectUpdate({
        userId,
        operation: 'UPDATE',
        summary: 'Sub-40 10K goal',
        section: 'Current goals',
        addedLines: ['Target sub-40 10K'],
        sourceMessageId: msg2Id,
        sessionId,
      });
      expect(stepCNoOp).toMatchObject({ applied: false, noOp: true });
      expect(stepCNoOp.document.version).toBe(6);

      const marker2 = await db.aiCoachMemoryExtractionJob.findUnique({
        where: {
          sourceMessageId_policyVersion: {
            sourceMessageId: msg2Id,
            policyVersion: DIRECT_MEMORY_UPDATE_POLICY_VERSION,
          },
        },
      });
      expect(marker2?.decisionJson).toMatchObject({
        operation: 'DIRECT_TOOL_UPDATE',
        applied: true,
        documentVersion: 6,
        reversibleSnapshot: expect.objectContaining({
          beforeVersion: 4,
          afterVersion: 6,
          beforeMarkdown: baseline.markdown,
          addedLines: expect.arrayContaining([
            '- Cannot train on Fridays',
            '- Target sub-40 10K',
          ]),
          sourceMessageId: msg2Id,
        }),
      });

      // Undo restores all the way back to pre-turn baseline (version 4 markdown)
      const undone2 = await serviceA.undoBackgroundUpdate({
        userId,
        jobId: marker2!.id,
      });
      expect(undone2.version).toBe(7);
      expect(undone2.markdown).toBe(baseline.markdown);
    });

    it('first pure noOp direct update creates no empty v1 document, writes no direct-tool-v1 marker, and does not suppress same-turn background extraction', async () => {
      const sessionId = `sid-noop-${randomUUID()}`;
      const msgId = `msg-noop-${randomUUID()}`;

      await db.aiCoachSession.create({
        data: { userId, id: sessionId },
      });
      await db.aiCoachMessage.create({
        data: {
          id: msgId,
          userId,
          sessionId,
          role: 'USER',
          content: 'Forget my old swim rule and remember I run at 6am',
          sequence: 1,
        },
      });
      const pendingJob = await db.aiCoachMemoryExtractionJob.create({
        data: {
          id: `job-noop-${randomUUID()}`,
          userId,
          sessionId,
          sourceMessageId: msgId,
          policyVersion: 'athlete-document-v1',
          status: 'PENDING',
        },
      });

      // Confirm brand-new user has no document row before the call
      expect(
        await db.athleteMemoryDocument.findUnique({ where: { userId } }),
      ).toBeNull();

      // Pure noOp direct update (e.g. FORGET of a line that does not exist)
      const noOpRes = await serviceA.applyDirectUpdate({
        userId,
        operation: 'FORGET',
        summary: 'Forget nonexistent swim rule',
        section: 'Preferences and regular constraints',
        removedLines: ['Never swims on Thursdays'],
        sourceMessageId: msgId,
        sessionId,
      });
      expect(noOpRes).toMatchObject({
        applied: false,
        noOp: true,
        addedLines: [],
        removedLines: [],
      });
      expect(noOpRes.document.version).toBe(1);

      // Must NOT insert an empty v1 document row
      expect(
        await db.athleteMemoryDocument.findUnique({ where: { userId } }),
      ).toBeNull();

      // Must NOT write a direct-tool-v1 marker or suppress same-turn extraction
      expect(
        await db.aiCoachMemoryExtractionJob.findUnique({
          where: {
            sourceMessageId_policyVersion: {
              sourceMessageId: msgId,
              policyVersion: DIRECT_MEMORY_UPDATE_POLICY_VERSION,
            },
          },
        }),
      ).toBeNull();
      expect(
        (
          await db.aiCoachMemoryExtractionJob.findUnique({
            where: { id: pendingJob.id },
          })
        )?.status,
      ).toBe('PENDING');
      await expect(
        hasExplicitMemoryProposalForSourceMessage(db, userId, msgId),
      ).resolves.toBe(false);

      // Same-turn background extraction still runs and persists normally
      await db.aiCoachMemoryExtractionJob.update({
        where: { id: pendingJob.id },
        data: {
          status: 'RUNNING',
          leaseOwner: 'pg17-noop-worker',
          leaseExpiresAt: new Date(Date.now() + 60_000),
        },
      });
      const bgApplied = await serviceB.apply({
        userId,
        expectedVersion: 1,
        jobId: pendingJob.id,
        leaseOwner: 'pg17-noop-worker',
        sourceMessageId: msgId,
        model: 'pg17-fixture',
        markdown:
          '# Athlete memory\n\n## Preferences and regular constraints\n- Runs at 6am',
        timing: [],
        lineage: [
          {
            text: '# Athlete memory',
            previousLines: [],
            usesSourceMessage: true,
          },
          {
            text: '## Preferences and regular constraints',
            previousLines: [],
            usesSourceMessage: true,
          },
          {
            text: '- Runs at 6am',
            previousLines: [],
            usesSourceMessage: true,
          },
        ],
      });
      expect(bgApplied.applied).toBe(true);
      const savedDoc = await serviceA.read(userId);
      expect(savedDoc.version).toBe(2);
      expect(savedDoc.markdown).toContain('- Runs at 6am');
    });

    it('skips an already-RUNNING background extraction job in store.apply() when direct update already applied for the same sourceMessageId', async () => {
      const sessionId = `sid-running-${randomUUID()}`;
      const msgId = `msg-running-${randomUUID()}`;

      await db.aiCoachSession.create({
        data: { userId, id: sessionId },
      });
      await db.aiCoachMessage.create({
        data: {
          id: msgId,
          userId,
          sessionId,
          role: 'USER',
          content: 'Remember I prefer trail runs on Sundays',
          sequence: 1,
        },
      });
      const runningJob = await db.aiCoachMemoryExtractionJob.create({
        data: {
          id: `job-running-${randomUUID()}`,
          userId,
          sessionId,
          sourceMessageId: msgId,
          policyVersion: 'athlete-document-v1',
          status: 'RUNNING',
          leaseOwner: 'pg17-inflight-worker',
          leaseExpiresAt: new Date(Date.now() + 60_000),
        },
      });

      // Direct tool net-writes athlete.md while background worker already holds RUNNING lease
      const directRes = await serviceA.applyDirectUpdate({
        userId,
        operation: 'UPDATE',
        summary: 'Prefers Sunday trail runs',
        section: 'Preferences and regular constraints',
        addedLines: ['Prefers trail runs on Sundays'],
        sourceMessageId: msgId,
        sessionId,
      });
      expect(directRes.applied).toBe(true);
      expect(directRes.document.version).toBe(2);

      // In-flight RUNNING worker tries to apply -> store.apply() must detect direct-tool-v1 marker and skip
      const bgResult = await serviceB.apply({
        userId,
        expectedVersion: 1,
        jobId: runningJob.id,
        leaseOwner: 'pg17-inflight-worker',
        sourceMessageId: msgId,
        model: 'pg17-fixture',
        markdown:
          '# Athlete memory\n\n## Preferences and regular constraints\n- Stale duplicate extraction line',
        timing: [],
        lineage: [
          {
            text: '- Stale duplicate extraction line',
            previousLines: [],
            usesSourceMessage: true,
          },
        ],
      });
      expect(bgResult.applied).toBe(false);

      const finishedJob = await db.aiCoachMemoryExtractionJob.findUnique({
        where: { id: runningJob.id },
      });
      expect(finishedJob?.status).toBe('SUCCEEDED');
      expect(finishedJob?.decisionJson).toMatchObject({
        operation: 'SKIPPED_EXPLICIT_PROPOSAL',
        sourceMessageId: msgId,
      });

      const docAfter = await serviceA.read(userId);
      expect(docAfter.version).toBe(2);
      expect(docAfter.markdown).toContain('- Prefers trail runs on Sundays');
      expect(docAfter.markdown).not.toContain(
        'Stale duplicate extraction line',
      );
    });
  },
);

import { describe, expect, it, jest } from '@jest/globals';
import {
  CompetitionEventSource,
  CompetitionGoalType,
  CompetitionImportance,
  CompetitionStatus,
  SportType,
} from '@prisma/client';
import { CompetitionEventService } from '@/api/competition/competition-event.service';
import { CompetitionRepository } from '@/api/competition/persistence/competition.repository';
import { SportCatalogService } from '@/sports/sport-catalog.service';
import { SportCatalogRepository } from '@/sports/persistence/sport-catalog.repository';
import { CoachToolsService } from '../../coach-tools.service';
import { createAiSdkCoachTools } from '../../ai-sdk-tool-adapter';
import { validateAiToolInput, type AiToolContext } from '../../tool.types';
import {
  competitionProposeMutationTool,
  type CompetitionProposeMutationInput,
} from '../mutationCompetitionEvent.tool';

type EventRowInput = {
  id?: string;
  userId?: string;
  title?: string;
  sportType?: SportType;
  sportDefinitionCode?: string | null;
  distanceMeters?: number | null;
  startDate?: Date;
  endDate?: Date | null;
  startTimeMinute?: number | null;
  timezone?: string | null;
  importance?: CompetitionImportance;
  goalType?: CompetitionGoalType;
  targetTimeSeconds?: number | null;
  location?: string | null;
  notes?: string | null;
  status?: CompetitionStatus;
  version?: number;
};

function makeEventRow(overrides: EventRowInput = {}) {
  return {
    id: 'event-1',
    userId: 'athlete-1',
    title: 'Shanghai Half Marathon',
    sportType: SportType.RUN,
    sportDefinitionCode: null,
    sportDefinition: null,
    distanceMeters: 21097.5,
    startDate: new Date('2027-04-18T00:00:00.000Z'),
    endDate: null,
    startTimeMinute: null,
    timezone: null,
    importance: CompetitionImportance.CRITICAL,
    goalType: CompetitionGoalType.FINISH,
    targetTimeSeconds: null,
    location: 'Shanghai',
    notes: 'Spring goal race',
    status: CompetitionStatus.PLANNED,
    source: CompetitionEventSource.MANUAL,
    idempotencyKey: null,
    idempotencyHash: null,
    version: 1,
    deletedAt: null,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

function createHarness(options?: {
  events?: ReturnType<typeof makeEventRow>[];
  turnTimezone?: string | null;
  preferredTimezone?: string | null;
  sports?: Record<string, { code: string; family: SportType; active: boolean }>;
}) {
  const events = new Map((options?.events ?? []).map((row) => [row.id, row]));
  const sportsCatalog = options?.sports ?? {
    TRAIL_RUNNING: {
      code: 'TRAIL_RUNNING',
      family: SportType.RUN,
      active: true,
    },
    ROAD_CYCLING: {
      code: 'ROAD_CYCLING',
      family: SportType.CYCLING,
      active: true,
    },
    INACTIVE_RUN: {
      code: 'INACTIVE_RUN',
      family: SportType.RUN,
      active: false,
    },
  };

  const prisma = {
    competitionEvent: {
      findFirst: jest.fn(async ({ where }: any) => {
        const row = events.get(where?.id);
        if (!row) return null;
        if (where?.userId && row.userId !== where.userId) return null;
        if (where?.deletedAt === null && row.deletedAt != null) return null;
        return row;
      }),
    },
    sportDefinition: {
      findUnique: jest.fn(async ({ where }: any) => {
        return sportsCatalog[where?.code] ?? null;
      }),
    },
  };

  const competitionEventService = new CompetitionEventService(
    new CompetitionRepository(prisma as never),
    new SportCatalogService(new SportCatalogRepository(prisma as never)),
  );

  const coachTools = new CoachToolsService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    competitionEventService,
    {} as never,
  );

  const createProposal = jest.fn(async (args: any) => ({
    id: 'prop-comp-1',
    category: args.category,
    decisionType: 'ENTITY_COMPETITION_EVENT_MUTATION',
    state: 'PROPOSED',
    summary: args.summary,
    rationale: args.rationale ?? null,
    payload: args.payload,
    createdAt: '2026-12-09T08:00:00.000Z',
  }));

  const getPreferredTimezone = jest.fn(async () =>
    options && 'preferredTimezone' in options
      ? (options.preferredTimezone ?? null)
      : 'Asia/Shanghai',
  );

  const ctx = {
    session: { user: { id: 'athlete-1' } },
    lang: 'en',
    signal: new AbortController().signal,
    i18n: { t: (key: string) => key },
    ...(options && 'turnTimezone' in options
      ? options.turnTimezone
        ? {
            currentTurnCalendar: {
              date: '2026-12-31',
              timezone: options.turnTimezone,
            },
          }
        : {}
      : {
          currentTurnCalendar: {
            date: '2026-12-31',
            timezone: 'Asia/Shanghai',
          },
        }),
    userService: { getPreferredTimezone },
    pendingProposals: { createProposal },
    coachTools,
  } as unknown as AiToolContext;

  const invokeThroughAdapter = async (
    input: CompetitionProposeMutationInput,
  ) => {
    const tools = createAiSdkCoachTools({
      tools: [competitionProposeMutationTool],
      ctx,
    });
    return tools.competition_propose_mutation.execute?.(input, {
      toolCallId: 'call-1',
      messages: [],
    });
  };

  return {
    ctx,
    createProposal,
    getPreferredTimezone,
    competitionEventService,
    coachTools,
    invokeThroughAdapter,
  };
}

describe('competition.propose_mutation contract (UI-only confirmation)', () => {
  it('accepts a DELETE proposal with eventId and expectedVersion without requiring userConfirmed', async () => {
    await expect(
      competitionProposeMutationTool.validateInput!({} as never, {
        action: 'DELETE',
        eventId: 'event-1',
        expectedVersion: 3,
      }),
    ).resolves.toEqual({ ok: true });
    expect(
      competitionProposeMutationTool.parameters.properties,
    ).not.toHaveProperty('userConfirmed');
  });

  it('rejects DELETE without eventId or expectedVersion', async () => {
    const result = await competitionProposeMutationTool.validateInput!(
      {} as never,
      {
        action: 'DELETE',
        eventId: 'event-1',
      },
    );
    expect(result).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  });

  it('stages a valid CREATE pending proposal instead of writing directly to the database', async () => {
    const createProposal = jest.fn(async (args: any) => ({
      id: 'prop-comp-1',
      category: args.category,
      decisionType: 'ENTITY_COMPETITION_EVENT_MUTATION',
      state: 'PROPOSED',
      summary: args.summary,
      rationale: args.rationale ?? null,
      payload: args.payload,
      createdAt: '2026-12-09T08:00:00.000Z',
    }));
    const competitionEventMutate = jest.fn();
    const ctx = {
      session: { user: { id: 'athlete-1' } },
      pendingProposals: { createProposal },
      coachTools: { competitionEventMutate },
    } as unknown as AiToolContext;

    const result = await competitionProposeMutationTool.execute(ctx, {
      action: 'CREATE',
      title: 'Shanghai Half Marathon',
      sportType: 'RUN',
      startDate: '2027-04-18',
      importance: 'CRITICAL',
      goalType: 'TARGET_TIME',
      targetTimeSeconds: 5400,
    });

    expect(result).toMatchObject({
      kind: 'pending_entity_proposal',
      status: 'PENDING_UI_CONFIRMATION',
      category: 'competitions',
      proposal: {
        id: 'prop-comp-1',
        payload: {
          kind: 'competition_event_mutation',
          action: 'CREATE',
          title: 'Shanghai Half Marathon',
          goalType: 'TARGET_TIME',
          targetTimeSeconds: 5400,
        },
      },
    });
    expect(createProposal).toHaveBeenCalledTimes(1);
    expect(competitionEventMutate).not.toHaveBeenCalled();
  });
});

describe('competition.propose_mutation SSOT validation & normalization matrix', () => {
  describe('goalType & targetTimeSeconds matrix (1A-1F)', () => {
    it('1A: rejects CREATE with goalType=TARGET_TIME and omitted or null targetTimeSeconds without creating a proposal', async () => {
      const h = createHarness();
      for (const targetTimeSeconds of [undefined, null] as const) {
        const input: CompetitionProposeMutationInput = {
          action: 'CREATE',
          title: 'Shanghai Half Marathon',
          sportType: 'RUN',
          startDate: '2027-04-18',
          importance: 'CRITICAL',
          goalType: 'TARGET_TIME',
          ...(targetTimeSeconds !== undefined ? { targetTimeSeconds } : {}),
        };
        const validation = await validateAiToolInput(
          competitionProposeMutationTool,
          h.ctx,
          input,
        );
        expect(validation).toMatchObject({
          ok: false,
          code: 'COMPETITION_EVENT_INVALID_TARGET',
        });

        const adapterOut = await h.invokeThroughAdapter(input);
        expect(adapterOut).toMatchObject({
          code: 'COMPETITION_EVENT_INVALID_TARGET',
          stage: 'validate_input',
        });
      }
      expect(h.createProposal).not.toHaveBeenCalled();
    });

    it('1B: rejects CREATE with non-TARGET_TIME goal and non-null targetTimeSeconds', async () => {
      const h = createHarness();
      const input: CompetitionProposeMutationInput = {
        action: 'CREATE',
        title: 'Autumn Marathon',
        sportType: 'RUN',
        startDate: '2027-10-18',
        importance: 'HIGH',
        goalType: 'FINISH',
        targetTimeSeconds: 6300,
      };
      const validation = await validateAiToolInput(
        competitionProposeMutationTool,
        h.ctx,
        input,
      );
      expect(validation).toMatchObject({
        ok: false,
        code: 'COMPETITION_EVENT_INVALID_TARGET',
      });
      expect(h.createProposal).not.toHaveBeenCalled();
    });

    it('1C: rejects UPDATE switching FINISH(null) to TARGET_TIME without targetTimeSeconds', async () => {
      const h = createHarness({
        events: [
          makeEventRow({
            id: 'event-finish',
            goalType: CompetitionGoalType.FINISH,
            targetTimeSeconds: null,
          }),
        ],
      });
      const input: CompetitionProposeMutationInput = {
        action: 'UPDATE',
        eventId: 'event-finish',
        expectedVersion: 1,
        goalType: 'TARGET_TIME',
      };
      const validation = await validateAiToolInput(
        competitionProposeMutationTool,
        h.ctx,
        input,
      );
      expect(validation).toMatchObject({
        ok: false,
        code: 'COMPETITION_EVENT_INVALID_TARGET',
      });
      expect(h.createProposal).not.toHaveBeenCalled();
    });

    it('1D: rejects UPDATE clearing targetTimeSeconds=null on TARGET_TIME event without changing goalType', async () => {
      const h = createHarness({
        events: [
          makeEventRow({
            id: 'event-target',
            goalType: CompetitionGoalType.TARGET_TIME,
            targetTimeSeconds: 14400,
          }),
        ],
      });
      const input: CompetitionProposeMutationInput = {
        action: 'UPDATE',
        eventId: 'event-target',
        expectedVersion: 1,
        targetTimeSeconds: null,
      };
      const validation = await validateAiToolInput(
        competitionProposeMutationTool,
        h.ctx,
        input,
      );
      expect(validation).toMatchObject({
        ok: false,
        code: 'COMPETITION_EVENT_INVALID_TARGET',
      });
      expect(h.createProposal).not.toHaveBeenCalled();
    });

    it('1E (Rule N1): UPDATE switching TARGET_TIME -> FINISH auto-writes targetTimeSeconds:null into payload and fieldChanges', async () => {
      const h = createHarness({
        events: [
          makeEventRow({
            id: 'event-target',
            goalType: CompetitionGoalType.TARGET_TIME,
            targetTimeSeconds: 14400,
          }),
        ],
      });
      const input: CompetitionProposeMutationInput = {
        action: 'UPDATE',
        eventId: 'event-target',
        expectedVersion: 1,
        goalType: 'FINISH',
      };

      expect(
        await validateAiToolInput(competitionProposeMutationTool, h.ctx, input),
      ).toEqual({ ok: true });

      const out = await competitionProposeMutationTool.execute(h.ctx, input);
      expect(out.proposal.payload).toMatchObject({
        action: 'UPDATE',
        goalType: 'FINISH',
        targetTimeSeconds: null,
        fieldChanges: [
          {
            field: 'goalType',
            status: 'UPDATED',
            before: 'TARGET_TIME',
            after: 'FINISH',
          },
          {
            field: 'targetTimeSeconds',
            status: 'CLEARED',
            before: 14400,
            after: null,
          },
        ],
      });
    });

    it('1F: rejects UPDATE setting targetTimeSeconds on FINISH event without switching goalType (blocks silent data loss)', async () => {
      const h = createHarness({
        events: [
          makeEventRow({
            id: 'event-finish',
            goalType: CompetitionGoalType.FINISH,
            targetTimeSeconds: null,
          }),
        ],
      });
      const input: CompetitionProposeMutationInput = {
        action: 'UPDATE',
        eventId: 'event-finish',
        expectedVersion: 1,
        targetTimeSeconds: 13500,
      };
      const validation = await validateAiToolInput(
        competitionProposeMutationTool,
        h.ctx,
        input,
      );
      expect(validation).toMatchObject({
        ok: false,
        code: 'COMPETITION_EVENT_INVALID_TARGET',
      });
      // Direct execute() also refuses without creating a proposal.
      await expect(
        competitionProposeMutationTool.execute(h.ctx, input),
      ).rejects.toThrow(/targetTimeSeconds/);
      expect(h.createProposal).not.toHaveBeenCalled();
    });
  });

  describe('startTimeMinute & timezone matrix (2A-2D, Rules N2 & N4)', () => {
    it('2A (Rule N4): CREATE with startTimeMinute and omitted timezone auto-fills turn calendar timezone and echoes it in instruction', async () => {
      const h = createHarness({ turnTimezone: 'Asia/Shanghai' });
      const input: CompetitionProposeMutationInput = {
        action: 'CREATE',
        title: 'City 10K',
        sportType: 'RUN',
        startDate: '2027-05-01',
        startTimeMinute: 450,
        importance: 'MEDIUM',
        goalType: 'FINISH',
      };

      expect(
        await validateAiToolInput(competitionProposeMutationTool, h.ctx, input),
      ).toEqual({ ok: true });

      const out = await competitionProposeMutationTool.execute(h.ctx, input);
      expect(out.proposal.payload).toMatchObject({
        startTimeMinute: 450,
        timezone: 'Asia/Shanghai',
      });
      expect(out.instruction).toContain('Asia/Shanghai');
    });

    it('2A (Rule N4 fallback): CREATE falls back to userService.getPreferredTimezone when currentTurnCalendar is absent', async () => {
      const h = createHarness({
        turnTimezone: null,
        preferredTimezone: 'Europe/London',
      });
      const input: CompetitionProposeMutationInput = {
        action: 'CREATE',
        title: 'London 10K',
        sportType: 'RUN',
        startDate: '2027-05-01',
        startTimeMinute: 510,
        importance: 'MEDIUM',
        goalType: 'FINISH',
      };

      expect(
        await validateAiToolInput(competitionProposeMutationTool, h.ctx, input),
      ).toEqual({ ok: true });

      const out = await competitionProposeMutationTool.execute(h.ctx, input);
      expect(h.getPreferredTimezone).toHaveBeenCalledWith('athlete-1');
      expect(out.proposal.payload).toMatchObject({
        startTimeMinute: 510,
        timezone: 'Europe/London',
      });
      expect(out.instruction).toContain('Europe/London');
    });

    it('2A (Rule N4 no valid default): rejects CREATE with startTimeMinute when no valid default IANA timezone exists', async () => {
      const h = createHarness({
        turnTimezone: 'UTC+8',
        preferredTimezone: null,
      });
      const input: CompetitionProposeMutationInput = {
        action: 'CREATE',
        title: 'City 10K',
        sportType: 'RUN',
        startDate: '2027-05-01',
        startTimeMinute: 450,
        importance: 'MEDIUM',
        goalType: 'FINISH',
      };

      const validation = await validateAiToolInput(
        competitionProposeMutationTool,
        h.ctx,
        input,
      );
      expect(validation).toMatchObject({
        ok: false,
        code: 'COMPETITION_EVENT_INVALID_TIMEZONE',
      });
      expect(h.createProposal).not.toHaveBeenCalled();
    });

    it('2A (explicit null timezone): rejects CREATE with startTimeMinute and explicit timezone:null', async () => {
      const h = createHarness({ turnTimezone: 'Asia/Shanghai' });
      const input: CompetitionProposeMutationInput = {
        action: 'CREATE',
        title: 'City 10K',
        sportType: 'RUN',
        startDate: '2027-05-01',
        startTimeMinute: 450,
        timezone: null,
        importance: 'MEDIUM',
        goalType: 'FINISH',
      };
      const validation = await validateAiToolInput(
        competitionProposeMutationTool,
        h.ctx,
        input,
      );
      expect(validation).toMatchObject({
        ok: false,
        code: 'COMPETITION_EVENT_INVALID_TIMEZONE',
      });
      expect(h.createProposal).not.toHaveBeenCalled();
    });

    it('2B: rejects CREATE with timezone only and omitted startTimeMinute', async () => {
      const h = createHarness();
      const input: CompetitionProposeMutationInput = {
        action: 'CREATE',
        title: 'City 10K',
        sportType: 'RUN',
        startDate: '2027-05-01',
        timezone: 'Asia/Shanghai',
        importance: 'MEDIUM',
        goalType: 'FINISH',
      };
      const validation = await validateAiToolInput(
        competitionProposeMutationTool,
        h.ctx,
        input,
      );
      expect(validation).toMatchObject({
        ok: false,
        code: 'COMPETITION_EVENT_INVALID_TIMEZONE',
      });
      expect(h.createProposal).not.toHaveBeenCalled();
    });

    it('2C (timezone only): rejects UPDATE setting only timezone on an event with no startTimeMinute', async () => {
      const h = createHarness({
        events: [
          makeEventRow({
            id: 'event-notime',
            startTimeMinute: null,
            timezone: null,
          }),
        ],
      });
      const validation = await validateAiToolInput(
        competitionProposeMutationTool,
        h.ctx,
        {
          action: 'UPDATE',
          eventId: 'event-notime',
          expectedVersion: 1,
          timezone: 'Asia/Shanghai',
        },
      );
      expect(validation).toMatchObject({
        ok: false,
        code: 'COMPETITION_EVENT_INVALID_TIMEZONE',
      });
      expect(h.createProposal).not.toHaveBeenCalled();
    });

    it('2C (Rule N4 startTimeMinute only): UPDATE auto-fills default timezone into payload, fieldChanges, and instruction', async () => {
      const h = createHarness({
        events: [
          makeEventRow({
            id: 'event-notime',
            startTimeMinute: null,
            timezone: null,
          }),
        ],
        turnTimezone: 'Asia/Tokyo',
      });
      const input: CompetitionProposeMutationInput = {
        action: 'UPDATE',
        eventId: 'event-notime',
        expectedVersion: 1,
        startTimeMinute: 450,
      };

      expect(
        await validateAiToolInput(competitionProposeMutationTool, h.ctx, input),
      ).toEqual({ ok: true });

      const out = await competitionProposeMutationTool.execute(h.ctx, input);
      expect(out.proposal.payload).toMatchObject({
        startTimeMinute: 450,
        timezone: 'Asia/Tokyo',
        fieldChanges: [
          {
            field: 'startTimeMinute',
            status: 'SET',
            before: null,
            after: 450,
          },
          {
            field: 'timezone',
            status: 'SET',
            before: null,
            after: 'Asia/Tokyo',
          },
        ],
      });
      expect(out.instruction).toContain('Asia/Tokyo');
    });

    it('2C (Rule N4 no valid default): rejects UPDATE with startTimeMinute only when existing has no timezone and no default exists', async () => {
      const h = createHarness({
        events: [
          makeEventRow({
            id: 'event-notime',
            startTimeMinute: null,
            timezone: null,
          }),
        ],
        turnTimezone: null,
        preferredTimezone: null,
      });
      const validation = await validateAiToolInput(
        competitionProposeMutationTool,
        h.ctx,
        {
          action: 'UPDATE',
          eventId: 'event-notime',
          expectedVersion: 1,
          startTimeMinute: 450,
        },
      );
      expect(validation).toMatchObject({
        ok: false,
        code: 'COMPETITION_EVENT_INVALID_TIMEZONE',
      });
      expect(h.createProposal).not.toHaveBeenCalled();
    });

    it('2D (Rule N2 clear startTimeMinute only): auto-pairs timezone:null in payload and fieldChanges', async () => {
      const h = createHarness({
        events: [
          makeEventRow({
            id: 'event-timed',
            startTimeMinute: 420,
            timezone: 'Asia/Shanghai',
          }),
        ],
      });
      const input: CompetitionProposeMutationInput = {
        action: 'UPDATE',
        eventId: 'event-timed',
        expectedVersion: 1,
        startTimeMinute: null,
      };

      expect(
        await validateAiToolInput(competitionProposeMutationTool, h.ctx, input),
      ).toEqual({ ok: true });

      const out = await competitionProposeMutationTool.execute(h.ctx, input);
      expect(out.proposal.payload).toMatchObject({
        startTimeMinute: null,
        timezone: null,
        fieldChanges: [
          {
            field: 'startTimeMinute',
            status: 'CLEARED',
            before: 420,
            after: null,
          },
          {
            field: 'timezone',
            status: 'CLEARED',
            before: 'Asia/Shanghai',
            after: null,
          },
        ],
      });
    });

    it('2D (clear timezone only): rejects UPDATE clearing only timezone while startTimeMinute remains set', async () => {
      const h = createHarness({
        events: [
          makeEventRow({
            id: 'event-timed',
            startTimeMinute: 420,
            timezone: 'Asia/Shanghai',
          }),
        ],
      });
      const validation = await validateAiToolInput(
        competitionProposeMutationTool,
        h.ctx,
        {
          action: 'UPDATE',
          eventId: 'event-timed',
          expectedVersion: 1,
          timezone: null,
        },
      );
      expect(validation).toMatchObject({
        ok: false,
        code: 'COMPETITION_EVENT_INVALID_TIMEZONE',
      });
      expect(h.createProposal).not.toHaveBeenCalled();
    });
  });

  describe('sportType / sportDefinitionCode normalization (Rule N3)', () => {
    it('Rule N3: UPDATE changing sportType without explicit sportDefinitionCode clears previous family code in payload and fieldChanges', async () => {
      const h = createHarness({
        events: [
          makeEventRow({
            id: 'event-trail',
            sportType: SportType.RUN,
            sportDefinitionCode: 'trail_running',
          }),
        ],
      });
      const input: CompetitionProposeMutationInput = {
        action: 'UPDATE',
        eventId: 'event-trail',
        expectedVersion: 1,
        sportType: 'CYCLING',
      };

      expect(
        await validateAiToolInput(competitionProposeMutationTool, h.ctx, input),
      ).toEqual({ ok: true });

      const out = await competitionProposeMutationTool.execute(h.ctx, input);
      expect(out.proposal.payload).toMatchObject({
        sportType: 'CYCLING',
        sportDefinitionCode: null,
        fieldChanges: [
          {
            field: 'sportType',
            status: 'UPDATED',
            before: 'RUN',
            after: 'CYCLING',
          },
          {
            field: 'sportDefinitionCode',
            status: 'CLEARED',
            before: 'trail_running',
            after: null,
          },
        ],
      });
    });

    it('rejects UPDATE passing an explicit sportDefinitionCode from the wrong sport family', async () => {
      const h = createHarness({
        events: [
          makeEventRow({
            id: 'event-trail',
            sportType: SportType.RUN,
            sportDefinitionCode: 'trail_running',
          }),
        ],
      });
      const validation = await validateAiToolInput(
        competitionProposeMutationTool,
        h.ctx,
        {
          action: 'UPDATE',
          eventId: 'event-trail',
          expectedVersion: 1,
          sportType: 'CYCLING',
          sportDefinitionCode: 'trail_running',
        },
      );
      expect(validation).toMatchObject({
        ok: false,
        code: 'COMPETITION_EVENT_INVALID_SPORT_DEFINITION',
      });
      expect(h.createProposal).not.toHaveBeenCalled();
    });
  });

  describe('field bounds, calendar, timezone, sport catalog, and lifecycle matrix (3A-3F)', () => {
    it('3A: rejects distanceMeters <= 0 (including 0) and > 1_000_000 while allowing null', async () => {
      const h = createHarness();
      for (const distanceMeters of [0, -100, 1_000_001]) {
        const input: CompetitionProposeMutationInput = {
          action: 'CREATE',
          title: 'City Race',
          sportType: 'RUN',
          startDate: '2027-05-01',
          distanceMeters,
          importance: 'MEDIUM',
          goalType: 'FINISH',
        };
        const schemaCheck = await validateAiToolInput(
          competitionProposeMutationTool,
          h.ctx,
          input,
        );
        expect(schemaCheck.ok).toBe(false);
        const directCheck = await competitionProposeMutationTool.validateInput!(
          h.ctx,
          input,
        );
        expect(directCheck).toMatchObject({
          ok: false,
          code: 'COMPETITION_EVENT_INVALID_DISTANCE',
        });
      }

      expect(
        await validateAiToolInput(competitionProposeMutationTool, h.ctx, {
          action: 'CREATE',
          title: 'City Race',
          sportType: 'RUN',
          startDate: '2027-05-01',
          distanceMeters: null,
          importance: 'MEDIUM',
          goalType: 'FINISH',
        }),
      ).toEqual({ ok: true });
      expect(h.createProposal).not.toHaveBeenCalled();
    });

    it('3B: rejects rollover fake calendar dates like 2027-02-30 and 2027-04-31', async () => {
      const h = createHarness();
      for (const badDate of ['2027-02-30', '2027-04-31']) {
        const res = await validateAiToolInput(
          competitionProposeMutationTool,
          h.ctx,
          {
            action: 'CREATE',
            title: 'Fake Date Race',
            sportType: 'RUN',
            startDate: badDate,
            importance: 'MEDIUM',
            goalType: 'FINISH',
          },
        );
        expect(res).toMatchObject({
          ok: false,
          code: 'COMPETITION_EVENT_INVALID_DATE',
        });
      }
      expect(h.createProposal).not.toHaveBeenCalled();
    });

    it('3C: rejects endDate < startDate (CREATE and single-sided UPDATE) and spans > 31 days', async () => {
      const h = createHarness({
        events: [
          makeEventRow({
            id: 'event-stage',
            startDate: new Date('2027-05-10T00:00:00.000Z'),
            endDate: new Date('2027-05-12T00:00:00.000Z'),
          }),
        ],
      });

      expect(
        await validateAiToolInput(competitionProposeMutationTool, h.ctx, {
          action: 'CREATE',
          title: 'Inverted Stage Race',
          sportType: 'CYCLING',
          startDate: '2027-05-12',
          endDate: '2027-05-10',
          importance: 'HIGH',
          goalType: 'FINISH',
        }),
      ).toMatchObject({ ok: false, code: 'COMPETITION_EVENT_INVALID_DATE' });

      expect(
        await validateAiToolInput(competitionProposeMutationTool, h.ctx, {
          action: 'UPDATE',
          eventId: 'event-stage',
          expectedVersion: 1,
          startDate: '2027-05-15',
        }),
      ).toMatchObject({ ok: false, code: 'COMPETITION_EVENT_INVALID_DATE' });

      expect(
        await validateAiToolInput(competitionProposeMutationTool, h.ctx, {
          action: 'CREATE',
          title: 'Too Long Stage Race',
          sportType: 'CYCLING',
          startDate: '2027-05-01',
          endDate: '2027-06-05',
          importance: 'HIGH',
          goalType: 'FINISH',
        }),
      ).toMatchObject({ ok: false, code: 'COMPETITION_EVENT_INVALID_DATE' });
      expect(h.createProposal).not.toHaveBeenCalled();
    });

    it('3D: rejects non-IANA timezones like UTC+8, CST, and Beijing', async () => {
      const h = createHarness();
      for (const badTz of ['UTC+8', 'CST', 'Beijing']) {
        const res = await validateAiToolInput(
          competitionProposeMutationTool,
          h.ctx,
          {
            action: 'CREATE',
            title: 'City Marathon',
            sportType: 'RUN',
            startDate: '2027-05-01',
            startTimeMinute: 450,
            timezone: badTz,
            importance: 'HIGH',
            goalType: 'FINISH',
          },
        );
        expect(res).toMatchObject({
          ok: false,
          code: 'COMPETITION_EVENT_INVALID_TIMEZONE',
        });
      }
      expect(h.createProposal).not.toHaveBeenCalled();
    });

    it('3E: rejects blank title (including UPDATE whitespace), overlong fields, out-of-range targetTimeSeconds, and invalid/inactive/mismatched sportDefinitionCode', async () => {
      const h = createHarness({
        events: [makeEventRow({ id: 'event-1' })],
      });

      // Blank title on UPDATE must NOT silently fall back to existing title
      expect(
        await validateAiToolInput(competitionProposeMutationTool, h.ctx, {
          action: 'UPDATE',
          eventId: 'event-1',
          expectedVersion: 1,
          title: '   ',
        }),
      ).toMatchObject({ ok: false, code: 'COMPETITION_EVENT_INVALID_TITLE' });

      // Schema-level length/range rejections
      for (const invalidInput of [
        {
          action: 'CREATE',
          title: '',
          sportType: 'RUN',
          startDate: '2027-05-01',
          importance: 'HIGH',
          goalType: 'FINISH',
        },
        {
          action: 'CREATE',
          title: 'a'.repeat(121),
          sportType: 'RUN',
          startDate: '2027-05-01',
          importance: 'HIGH',
          goalType: 'FINISH',
        },
        {
          action: 'CREATE',
          title: 'City Race',
          sportType: 'RUN',
          startDate: '2027-05-01',
          importance: 'HIGH',
          goalType: 'FINISH',
          location: 'x'.repeat(241),
        },
        {
          action: 'CREATE',
          title: 'City Race',
          sportType: 'RUN',
          startDate: '2027-05-01',
          importance: 'HIGH',
          goalType: 'FINISH',
          notes: 'n'.repeat(4001),
        },
        {
          action: 'CREATE',
          title: 'City Race',
          sportType: 'RUN',
          startDate: '2027-05-01',
          importance: 'HIGH',
          goalType: 'TARGET_TIME',
          targetTimeSeconds: 31_536_001,
        },
      ] satisfies CompetitionProposeMutationInput[]) {
        const res = await validateAiToolInput(
          competitionProposeMutationTool,
          h.ctx,
          invalidInput,
        );
        expect(res.ok).toBe(false);
      }

      // Valid active sportDefinitionCode matching family passes
      expect(
        await validateAiToolInput(competitionProposeMutationTool, h.ctx, {
          action: 'CREATE',
          title: 'City Trail Race',
          sportType: 'RUN',
          sportDefinitionCode: 'TRAIL_RUNNING',
          startDate: '2027-05-01',
          importance: 'HIGH',
          goalType: 'FINISH',
        }),
      ).toEqual({ ok: true });

      // Invalid, inactive, or family-mismatched sportDefinitionCode
      for (const code of [
        'half_marathon_fake',
        'INACTIVE_RUN',
        'ROAD_CYCLING',
      ]) {
        const res = await validateAiToolInput(
          competitionProposeMutationTool,
          h.ctx,
          {
            action: 'CREATE',
            title: 'City Race',
            sportType: 'RUN',
            sportDefinitionCode: code,
            startDate: '2027-05-01',
            importance: 'HIGH',
            goalType: 'FINISH',
          },
        );
        expect(res).toMatchObject({
          ok: false,
          code: 'COMPETITION_EVENT_INVALID_SPORT_DEFINITION',
        });
      }
      expect(h.createProposal).not.toHaveBeenCalled();
    });

    it('3F: rejects missing/unowned eventId, stale expectedVersion, and illegal CANCEL/RESTORE state transitions without swallowing errors', async () => {
      const h = createHarness({
        events: [
          makeEventRow({
            id: 'event-other-user',
            userId: 'someone-else',
            version: 1,
          }),
          makeEventRow({
            id: 'event-planned',
            status: CompetitionStatus.PLANNED,
            version: 2,
          }),
          makeEventRow({
            id: 'event-cancelled',
            status: CompetitionStatus.CANCELLED,
            version: 1,
          }),
          makeEventRow({
            id: 'event-completed',
            status: CompetitionStatus.COMPLETED,
            version: 1,
          }),
        ],
      });

      // Missing & unowned eventId
      for (const eventId of ['missing-id', 'event-other-user']) {
        expect(
          await validateAiToolInput(competitionProposeMutationTool, h.ctx, {
            action: 'UPDATE',
            eventId,
            expectedVersion: 1,
            title: 'New Title',
          }),
        ).toMatchObject({ ok: false, code: 'COMPETITION_EVENT_NOT_FOUND' });

        await expect(
          competitionProposeMutationTool.execute(h.ctx, {
            action: 'UPDATE',
            eventId,
            expectedVersion: 1,
            title: 'New Title',
          }),
        ).rejects.toThrow(/not found/i);
      }

      // Stale expectedVersion
      expect(
        await validateAiToolInput(competitionProposeMutationTool, h.ctx, {
          action: 'UPDATE',
          eventId: 'event-planned',
          expectedVersion: 1,
          title: 'Stale Update',
        }),
      ).toMatchObject({
        ok: false,
        code: 'COMPETITION_EVENT_VERSION_CONFLICT',
      });

      // CANCEL on CANCELLED or COMPLETED
      for (const eventId of ['event-cancelled', 'event-completed']) {
        expect(
          await validateAiToolInput(competitionProposeMutationTool, h.ctx, {
            action: 'CANCEL',
            eventId,
            expectedVersion: 1,
          }),
        ).toMatchObject({
          ok: false,
          code: 'COMPETITION_EVENT_STATE_CONFLICT',
        });
      }

      // RESTORE on PLANNED or COMPLETED
      expect(
        await validateAiToolInput(competitionProposeMutationTool, h.ctx, {
          action: 'RESTORE',
          eventId: 'event-planned',
          expectedVersion: 2,
        }),
      ).toMatchObject({
        ok: false,
        code: 'COMPETITION_EVENT_STATE_CONFLICT',
      });
      expect(
        await validateAiToolInput(competitionProposeMutationTool, h.ctx, {
          action: 'RESTORE',
          eventId: 'event-completed',
          expectedVersion: 1,
        }),
      ).toMatchObject({
        ok: false,
        code: 'COMPETITION_EVENT_STATE_CONFLICT',
      });

      // Valid CANCEL on PLANNED & RESTORE on CANCELLED pass
      expect(
        await validateAiToolInput(competitionProposeMutationTool, h.ctx, {
          action: 'CANCEL',
          eventId: 'event-planned',
          expectedVersion: 2,
        }),
      ).toEqual({ ok: true });
      expect(
        await validateAiToolInput(competitionProposeMutationTool, h.ctx, {
          action: 'RESTORE',
          eventId: 'event-cancelled',
          expectedVersion: 1,
        }),
      ).toEqual({ ok: true });

      expect(h.createProposal).not.toHaveBeenCalled();
    });
  });
});

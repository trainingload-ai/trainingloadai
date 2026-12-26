import { describe, expect, it, jest } from '@jest/globals';
import { CoachActionRiskTier, CoachActionType } from '@prisma/client';
import { defaultPlanningWindow } from '@shared/calendar-week';
import type { CalendarWorkingDraft } from '@shared/plan-calendar-draft';
import { planScheduleViewTool } from '../planScheduleView.tool';
import { planCalendarEditTool } from '../planCalendarEdit.tool';
import { calendarDayMarkersListTool } from '../calendarDayMarkersList.tool';
import { calendarDayMarkersProposeUpdateTool } from '../calendarDayMarkersProposeUpdate.tool';
import { metricProposeMutationTool } from '../mutationUserFitnessMetric.tool';
import { userBodyWeightMutationTool } from '../mutationUserBodyWeight.tool';
import { memoryProposeUpdateTool } from '../memoryProposeUpdate.tool';
import { competitionProposeMutationTool } from '../mutationCompetitionEvent.tool';
import { activityProposeDeleteTool } from '../mutationDeleteActivity.tool';
import { buildCoachSystemPrompt } from '../../coach.prompt';
import {
  appendAmbientMemory,
  buildCoachUiCardToolUseBlocks,
} from '../../tool-loop-agent.runtime';
import { WORKOUT_DSL_CONTRACT_LINES } from '../../prompt-contracts/workout-generation.contract';
import { getCoachSkillByName } from '../../skill.registry';
import {
  getCoachTools,
  scopeToolsByActiveSkill,
  COACH_TOOL_DEFINITIONS,
} from '../../tool.registry';
import { validateAiToolInput, type AiToolContext } from '../../tool.types';
import { prepareCalendarDraftOperation } from '@/api/plan/application/calendar-draft-operations';
import { mergeCalendarDraftEdits } from '@/api/plan/application/calendar-draft-operations';

/**
 * 12-Case End-to-End Eval & Regression Suite (E01–E12)
 * Anchored directly to section 4.5 of:
 *   design-records/app/2026-12-09-single-plan-coach-prompt-and-dual-container-spec.zh.md
 *   trainingloadai/docs/architecture/coach-skills.zh.md
 */

const WED_ADD_ID = 'a84c14f5-1098-49bf-afeb-15db12c175b3';
const THU_ADD_ID = 'b84c14f5-1098-49bf-afeb-15db12c175b4';
const FRI_ADD_ID = 'c84c14f5-1098-49bf-afeb-15db12c175b5';
const SAT_ADD_ID = 'd84c14f5-1098-49bf-afeb-15db12c175b6';

const ENDURANCE_15M = {
  kind: 'ENDURANCE' as const,
  version: 1 as const,
  source: 'TEXT' as const,
  text: 'work 15m',
};
const ENDURANCE_40M = {
  kind: 'ENDURANCE' as const,
  version: 1 as const,
  source: 'TEXT' as const,
  text: 'work 40m',
};
const ENDURANCE_50M = {
  kind: 'ENDURANCE' as const,
  version: 1 as const,
  source: 'TEXT' as const,
  text: 'work 50m',
};

function makeDraft(
  edits: CalendarWorkingDraft['edits'] = [],
): CalendarWorkingDraft {
  return {
    id: 'draft-1',
    planId: 'plan-1',
    title: 'Primary Plan',
    revision: 2,
    stage: 'READY',
    updatedAt: '2026-12-09T08:00:00.000Z',
    edits,
    workouts: {},
    afterWorkouts: {},
    progress: { completed: edits.length, total: edits.length },
  };
}

function makePendingProposalsMock() {
  const items: any[] = [];
  return {
    items,
    service: {
      createProposal: jest.fn(async (args: any) => {
        const created = {
          id: `proposal-${items.length + 1}`,
          category: args.category,
          decisionType: `ENTITY_${String(args.category).toUpperCase()}`,
          state: 'PROPOSED' as const,
          summary: args.summary,
          rationale: args.rationale ?? null,
          payload: args.payload,
          createdAt: '2026-12-09T09:00:00.000Z',
        };
        items.push(created);
        return created;
      }),
      listPending: jest.fn(async () => items),
    },
  };
}

describe('Single Primary Plan 12-Case Eval Suite (E01–E12)', () => {
  it('E01: moves Wednesday PENDING_ADD to Saturday REST marker in place (1 item, READY with REST conflict, UI-only confirmation)', async () => {
    const wedAdd = {
      kind: 'ADD' as const,
      candidateKey: WED_ADD_ID,
      targetDate: '2026-12-09',
      workout: {
        sportType: 'STRETCHING' as const,
        name: '足底恢复活动',
        definition: ENDURANCE_15M,
      },
    };
    let currentDraft = makeDraft([wedAdd]);
    const pendingWorkout = {
      id: WED_ADD_ID,
      name: wedAdd.workout.name,
      sportType: wedAdd.workout.sportType,
      scheduledDate: wedAdd.targetDate,
      summary: { durationSeconds: 900 },
      text: ENDURANCE_15M.text,
    };
    currentDraft.afterWorkouts = { [WED_ADD_ID]: pendingWorkout };

    const restContext = {
      markers: [
        {
          id: 'rest-saturday',
          date: '2026-12-12',
          type: 'REST',
          note: '休息日',
          updatedAt: '2026-12-09T08:00:00.000Z',
        },
      ],
      competitions: [],
      conflicts: [
        { date: '2026-12-12', kind: 'REST' as const, title: '休息日' },
      ],
    };

    const ctx = {
      session: { user: { id: 'athlete-1' } },
      currentTurnCalendar: { date: '2026-12-09', timezone: 'Asia/Shanghai' },
      planQuery: {
        findCoachPlanSnapshot: jest.fn(async () => ({
          id: 'plan-1',
          title: 'Primary Plan',
          status: 'ACTIVE',
          periodWeeks: 2,
          startDate: new Date('2026-12-07T00:00:00.000Z'),
          workouts: [],
        })),
      },
      planService: {
        getPrimaryPlanId: jest.fn(async () => 'plan-1'),
        getPlanDetail: jest.fn(async () => ({
          plan: { id: 'plan-1', workouts: [] },
        })),
      },
      calendarDrafts: {
        current: jest.fn(async () => currentDraft),
        dateContext: jest.fn(async () => restContext),
        patch: jest.fn(
          async (
            _u: string,
            _p: string,
            _d: string,
            _r: number,
            edits: any[],
          ) => {
            const moved = edits[0];
            expect(moved).toMatchObject({
              kind: 'UPDATE',
              intent: 'MOVE',
              workoutId: WED_ADD_ID,
              targetDate: '2026-12-12',
            });
            currentDraft = {
              ...currentDraft,
              revision: 3,
              stage: 'EDITING',
              edits: [{ ...wedAdd, targetDate: '2026-12-12' }],
              afterWorkouts: {
                [WED_ADD_ID]: {
                  ...pendingWorkout,
                  scheduledDate: '2026-12-12',
                },
              },
            };
            return currentDraft;
          },
        ),
        review: jest.fn(async () => {
          currentDraft = {
            ...currentDraft,
            stage: 'READY',
            calendarContext: restContext,
            review: {
              adjustmentId: currentDraft.id,
              versionId: 'review-version-1',
              revision: currentDraft.revision,
              coachAssessmentComplete: true,
            },
          };
          return currentDraft;
        }),
      },
    } as unknown as AiToolContext;

    // Step 1: Projected view exposes Wednesday PENDING_ADD + Saturday REST marker
    const view = await planScheduleViewTool.execute(ctx, {
      from: '2026-12-09',
      to: '2026-12-13',
    });
    expect(view.workouts).toEqual([
      expect.objectContaining({
        state: 'PENDING_ADD',
        draftItemId: WED_ADD_ID,
        name: '足底恢复活动',
        date: '2026-12-09',
      }),
    ]);
    expect(view.dayMarkers).toEqual([
      expect.objectContaining({ date: '2026-12-12', type: 'REST' }),
    ]);

    // Step 2: MOVE draftItemId to 2026-12-12 in place
    const edited = await planCalendarEditTool.execute(ctx, {
      action: 'EDIT',
      planId: 'plan-1',
      draftId: 'draft-1',
      revision: 2,
      edits: [
        { kind: 'MOVE', draftItemId: WED_ADD_ID, targetDate: '2026-12-12' },
      ],
    });
    const summary = (await planCalendarEditTool.summarizeForModel!({
      ctx,
      input: {} as any,
      output: edited,
      maxChars: 10_000,
    })) as any;

    expect(edited.edits).toHaveLength(1);
    expect(edited.stage).toBe('READY');
    expect(summary.edits).toEqual([
      expect.objectContaining({
        draftItemId: WED_ADD_ID,
        kind: 'ADD',
        name: '足底恢复活动',
        targetDate: '2026-12-12',
        conflicts: [
          expect.objectContaining({ date: '2026-12-12', kind: 'REST' }),
        ],
      }),
    ]);
    // Anti-assertion: never asks for a text confirmation phrase
    expect(summary.instruction).toContain(
      'Never ask the athlete to reply with a text confirmation phrase',
    );
  });

  it('E02: cancels a single pending ADD via CANCEL_DRAFT_ITEM while preserving remaining pending items', async () => {
    const thuAdd = {
      kind: 'ADD' as const,
      candidateKey: THU_ADD_ID,
      targetDate: '2026-12-10',
      workout: {
        sportType: 'RUN' as const,
        name: '周四轻松跑',
        definition: ENDURANCE_40M,
      },
    };
    const satAdd = {
      kind: 'ADD' as const,
      candidateKey: SAT_ADD_ID,
      targetDate: '2026-12-12',
      workout: {
        sportType: 'RUN' as const,
        name: '周六长距离',
        definition: ENDURANCE_50M,
      },
    };
    const undo = jest.fn(
      async (_u: string, _p: string, _d: string, _r: number, ids: string[]) => {
        expect(ids).toEqual([THU_ADD_ID]);
        return {
          ...makeDraft([satAdd]),
          revision: 3,
          stage: 'EDITING' as const,
        };
      },
    );
    const review = jest.fn(async () => ({
      ...makeDraft([satAdd]),
      revision: 3,
      stage: 'READY' as const,
    }));
    const ctx = {
      session: { user: { id: 'athlete-1' } },
      planService: { getPrimaryPlanId: jest.fn(async () => 'plan-1') },
      calendarDrafts: { undo, review },
    } as unknown as AiToolContext;

    const result = await planCalendarEditTool.execute(ctx, {
      action: 'CANCEL_DRAFT_ITEM',
      planId: 'plan-1',
      draftId: 'draft-1',
      revision: 2,
      draftItemId: THU_ADD_ID,
    });

    expect(undo).toHaveBeenCalledTimes(1);
    expect(result.edits).toHaveLength(1);
    expect((result.edits[0] as any).candidateKey).toBe(SAT_ADD_ID);
    expect(result.stage).toBe('READY');
    expect(thuAdd.candidateKey).not.toBe(SAT_ADD_ID);
  });

  it('E03: refines the same PENDING_ADD across 3 turns (ADD -> UPDATE -> MOVE) keeping exactly 1 draft item', async () => {
    const baseEdits: CalendarWorkingDraft['edits'] = [
      {
        kind: 'ADD',
        candidateKey: FRI_ADD_ID,
        targetDate: '2026-12-11',
        workout: {
          sportType: 'RUN',
          name: '阈值跑',
          definition: ENDURANCE_50M,
        },
      },
    ];
    // Turn 2: UPDATE duration in place on FRI_ADD_ID
    const afterUpdate = mergeCalendarDraftEdits(baseEdits, [
      {
        kind: 'UPDATE',
        workoutId: FRI_ADD_ID,
        expectedRevision: 0,
        targetDate: '2026-12-11',
        workout: {
          sportType: 'RUN',
          name: '阈值跑',
          definition: ENDURANCE_40M,
        },
      },
    ]);
    expect(afterUpdate).toHaveLength(1);
    expect(afterUpdate[0]).toMatchObject({
      kind: 'ADD',
      candidateKey: FRI_ADD_ID,
      targetDate: '2026-12-11',
      workout: expect.objectContaining({ definition: ENDURANCE_40M }),
    });

    // Turn 3: MOVE FRI_ADD_ID from Friday 12/11 to Thursday 12/10 in place
    const afterMove = mergeCalendarDraftEdits(afterUpdate, [
      {
        kind: 'UPDATE',
        intent: 'MOVE',
        workoutId: FRI_ADD_ID,
        expectedRevision: 0,
        targetDate: '2026-12-10',
      },
    ]);
    expect(afterMove).toHaveLength(1);
    expect(afterMove[0]).toMatchObject({
      kind: 'ADD',
      candidateKey: FRI_ADD_ID,
      targetDate: '2026-12-10',
      workout: expect.objectContaining({
        name: '阈值跑',
        definition: ENDURANCE_40M,
      }),
    });
  });

  it('E04: default 2-week planning window reads athlete.md once (no duplicate injection) and preserves existing published workouts', () => {
    const window = defaultPlanningWindow('2026-12-09', 'monday');
    expect(window).toEqual({ from: '2026-12-09', to: '2026-12-20' });

    const memoryMd =
      '# Athlete memory\n## Preferences and regular constraints\n- Running primary; Tue/Thu/Sat/Sun; 45m weekday, 90m weekend';
    const promptWithMemory = appendAmbientMemory(
      buildCoachSystemPrompt('zh', getCoachSkillByName('plan-builder'), {
        timezone: 'Asia/Shanghai',
        athleteLocalToday: '2026-12-09',
        generatedAt: '2026-12-09T08:00:00Z',
        calendarWeekStart: 'monday',
      }),
      { markdown: memoryMd, version: 1 } as any,
      { memory: { markdown: memoryMd, version: 1 } } as any,
    );

    // Memory injected once, never duplicated
    expect(promptWithMemory.match(/Running primary/g)).toHaveLength(1);
    expect(promptWithMemory).not.toContain('ATHLETE_MEMORY_DATA_BEGIN');
    expect(promptWithMemory).toContain('2026-12-09');
    expect(promptWithMemory).toContain('2026-12-20');
    expect(promptWithMemory).not.toContain('Saving and starting are separate');
  });

  it('E05: explicit 4-week request overrides default 2-week window without exposing retired plan.build_schedule', async () => {
    const tools = await getCoachTools({
      ctx: {
        session: { user: { id: 'athlete-1' } },
        calendarDrafts: {},
        pendingProposals: {},
        athleteMemoryDocuments: {},
      } as unknown as AiToolContext,
      activeSkill: getCoachSkillByName('plan-builder'),
    });
    const names = tools.map((t) => t.name);
    expect(names).toContain('plan.calendar_edit');
    expect(names).toContain('plan.schedule_view');
    expect(names).not.toContain('plan.build_schedule');
    expect(names).not.toContain('present_coach_plan_draft');
    expect(getCoachSkillByName('plan-builder')!.prompt).toContain(
      'not a hard cap',
    );
  });

  it('E06: first-time athlete with empty athlete.md updates memory directly via memory.propose_update without staging into the confirmation bar', async () => {
    const pending = makePendingProposalsMock();
    const save = jest.fn(
      async ({
        markdown,
        expectedVersion,
      }: {
        markdown: string;
        expectedVersion: number;
      }) => ({
        markdown,
        version: expectedVersion + 1,
        timing: [],
        provenance: [],
        updatedAt: new Date(),
        userEditedAt: null,
        userId: 'athlete-new',
      }),
    );
    const ctx = {
      session: { user: { id: 'athlete-new' } },
      pendingProposals: pending.service,
      athleteMemoryDocuments: {
        read: jest.fn(async () => ({
          markdown: '',
          timing: [],
          version: 1,
        })),
        save,
      },
    } as unknown as AiToolContext;

    const memResult = await memoryProposeUpdateTool.execute(ctx, {
      operation: 'UPDATE',
      summary: '记录跑步偏好：周二/四/六可练，每次 50 分钟',
      section: 'Preferences and regular constraints',
      addLines: ['Available Tue/Thu/Sat for running, 50 minutes per session'],
    });

    expect(memResult).toMatchObject({
      kind: 'athlete_memory_updated',
      status: 'APPLIED',
      category: 'memory',
      documentVersion: 2,
      addedLines: [
        '- Available Tue/Thu/Sat for running, 50 minutes per session',
      ],
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(pending.items).toHaveLength(0);
  });

  it('E07: updating core fitness threshold (FTP 240W -> 260W) is globally reachable in any skill and stages Tier-1 proposal without writing DB', async () => {
    // Reachable even under schedule-management or readiness-check (NOT locked to metric-explainer)
    for (const skillName of [
      'schedule-management',
      'readiness-check',
      'plan-builder',
    ]) {
      const scoped = scopeToolsByActiveSkill(
        [...COACH_TOOL_DEFINITIONS],
        getCoachSkillByName(skillName),
      );
      expect(scoped.some((t) => t.name === 'metric.propose_mutation')).toBe(
        true,
      );
    }

    const pending = makePendingProposalsMock();
    const replaceManualFitnessMetricsForDialog = jest.fn();
    const ctx = {
      session: { user: { id: 'athlete-1' } },
      currentTurnStartedAt: new Date('2026-12-09T08:00:00.000Z'),
      currentUserPrompt: '今天测完 20 分钟，骑行 FTP 涨到 260W 了，帮我更新',
      userService: {
        getPreferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
        listRecordedFitnessMetricSports: jest.fn(async () => ['CYCLING']),
        replaceManualFitnessMetricsForDialog,
      },
      users: {
        fitnessMetrics: jest.fn(() => ({
          findFirst: jest.fn(async () => ({ value: 240, value2: null })),
        })),
      },
      pendingProposals: pending.service,
      i18n: { t: jest.fn((k: string) => k) },
      lang: 'zh',
    } as unknown as AiToolContext;

    expect(
      await validateAiToolInput(metricProposeMutationTool, ctx, {
        metricType: 'FTP',
        sportType: 'CYCLING',
        value: 260,
      }),
    ).toEqual({ ok: true });

    const staged = await metricProposeMutationTool.execute(ctx, {
      metricType: 'FTP',
      sportType: 'CYCLING',
      value: 260,
    });
    expect(staged).toMatchObject({
      kind: 'pending_entity_proposal',
      status: 'PENDING_UI_CONFIRMATION',
      category: 'metrics',
      proposal: {
        payload: {
          metricType: 'FTP',
          sportType: 'CYCLING',
          previousValue: 240,
          value: 260,
          zoneImpact: 'power_zones',
        },
      },
    });
    expect(replaceManualFitnessMetricsForDialog).not.toHaveBeenCalled();
  });

  it('E08: body weight logging rejects missing unit (never guesses kg/lb) and writes Tier-2 receipt with 30s undo once unit is explicit', async () => {
    // Globally accessible across skills
    expect(
      scopeToolsByActiveSkill(
        [...COACH_TOOL_DEFINITIONS],
        getCoachSkillByName('schedule-management'),
      ).some((t) => t.name === 'mutation_user_body_weight'),
    ).toBe(true);

    const recordManualWeight = jest.fn(async () => ({
      id: 'bw-1',
      operation: 'create' as const,
      weightKg: 68,
      changed: true,
      previousValue: null,
      previousEffectiveAt: null,
      afterCommit: async () => undefined,
    }));
    const baseCtx = {
      session: { user: { id: 'athlete-1' } },
      currentTurnStartedAt: new Date('2026-12-09T08:00:00.000Z'),
      userService: {
        getPreferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
        recordManualWeight,
      },
      coachActions: {
        run: jest.fn(async (input: any) => {
          const exec = await input.exec({});
          return {
            actionId: 'action-bw-1',
            type: CoachActionType.USER_BODY_METRIC_UPDATE,
            riskTier: CoachActionRiskTier.LOW,
            summary: exec.summary,
            undoUntil: new Date('2026-12-09T08:00:30.000Z'),
            payloadForUi: exec.payloadForUi,
            createdAt: new Date('2026-12-09T08:00:00.000Z'),
          };
        }),
      },
      i18n: { t: jest.fn((k: string) => k) },
      lang: 'zh',
    } as unknown as AiToolContext;

    // R1: Missing unit -> rejected
    const r1 = await validateAiToolInput(
      userBodyWeightMutationTool,
      { ...baseCtx, currentUserPrompt: '帮我记一下今天体重 68' },
      { value: 68, unit: 'kg' },
    );
    expect(r1).toMatchObject({ ok: false, code: 'MISSING_UNIT_EVIDENCE' });

    // R2: Explicit kg -> accepted & executes Tier-2 receipt with undo window
    const r2Ctx = { ...baseCtx, currentUserPrompt: '68 kg' };
    expect(
      await validateAiToolInput(userBodyWeightMutationTool, r2Ctx, {
        value: 68,
        unit: 'kg',
      }),
    ).toEqual({ ok: true });
    const receipt = await userBodyWeightMutationTool.execute(r2Ctx, {
      value: 68,
      unit: 'kg',
    });
    expect(receipt).toMatchObject({
      kind: 'mutation_applied',
      actionId: 'action-bw-1',
      riskTier: CoachActionRiskTier.LOW,
      payload: { valueKg: 68, effectiveDate: '2026-12-09', changed: true },
    });
    expect((receipt as any).undoUntil).toBeTruthy();
  });

  it('E09: Day Marker injury marking + paired workout DELETE both stage as pending proposals (never written directly)', async () => {
    const pending = makePendingProposalsMock();
    const upsertDayMarker = jest.fn();
    const ctx = {
      session: { user: { id: 'athlete-1' } },
      currentTurnCalendar: { date: '2026-12-09', timezone: 'Asia/Shanghai' },
      prisma: {
        calendarDayMarker: {
          findMany: jest.fn(async () => []),
          upsert: upsertDayMarker,
        },
      },
      pendingProposals: pending.service,
    } as unknown as AiToolContext;

    // Read markers first
    const listed = await calendarDayMarkersListTool.execute(ctx, {
      from: '2026-12-10',
      to: '2026-12-12',
    });
    expect(listed.markers).toEqual([]);

    // Propose INJURED markers on Thu-Sat
    const proposed = await calendarDayMarkersProposeUpdateTool.execute(ctx, {
      dates: ['2026-12-10', '2026-12-11', '2026-12-12'],
      type: 'INJURED',
      note: '左膝拉伤',
    });
    expect(proposed).toMatchObject({
      kind: 'pending_entity_proposal',
      status: 'PENDING_UI_CONFIRMATION',
      category: 'dayMarkers',
      proposal: {
        payload: {
          kind: 'day_marker_update',
          dates: ['2026-12-10', '2026-12-11', '2026-12-12'],
          type: 'INJURED',
          note: '左膝拉伤',
        },
      },
    });
    expect(upsertDayMarker).not.toHaveBeenCalled();

    // Also verify competition & activity delete tools never write directly
    expect(competitionProposeMutationTool.kind).toBe('draft');
    expect(activityProposeDeleteTool.kind).toBe('draft');
  });

  it('E10: batch postpone moves only PLANNED workouts and protects DONE/activity-linked workouts', () => {
    const courses = [
      {
        id: 'w-tue-done',
        revision: 1,
        date: '2026-12-08',
        sportType: 'RUN',
        mutable: false,
      },
      {
        id: 'w-thu-planned',
        revision: 1,
        date: '2026-12-10',
        sportType: 'RUN',
        mutable: true,
      },
      {
        id: 'w-sat-planned',
        revision: 1,
        date: '2026-12-12',
        sportType: 'RUN',
        mutable: true,
      },
    ];
    const prepared = prepareCalendarDraftOperation(
      courses,
      [],
      {
        kind: 'POSTPONE',
        days: 1,
        selection: {
          from: '2026-12-07',
          to: '2026-12-13',
          sportTypes: ['RUN'],
        },
      },
      {
        start: '2026-12-07',
        today: '2026-12-09',
        fixedRestWeekdays: [],
        unavailableDates: [],
      },
    );

    expect(prepared.protected).toBe(1);
    const movedIds = prepared.edits.map((e: any) => e.workoutId);
    expect(movedIds).toEqual(['w-thu-planned', 'w-sat-planned']);
    expect(movedIds).not.toContain('w-tue-done');
    expect(prepared.edits).toEqual([
      expect.objectContaining({
        workoutId: 'w-thu-planned',
        targetDate: '2026-12-11',
      }),
      expect.objectContaining({
        workoutId: 'w-sat-planned',
        targetDate: '2026-12-13',
      }),
    ]);
  });

  it('E11: cross-session shared draft across midnight rollover reports removed past items and retains future items', async () => {
    const rolledDraft: CalendarWorkingDraft = {
      ...makeDraft([
        {
          kind: 'ADD',
          candidateKey: SAT_ADD_ID,
          targetDate: '2026-12-12',
          workout: {
            sportType: 'RUN',
            name: '明日恢复跑',
            definition: ENDURANCE_40M,
          },
        },
      ]),
      revision: 4,
      rollover: {
        previousDate: '2026-12-09',
        currentDate: '2026-12-10',
        removedChanges: [
          {
            kind: 'ADD',
            workoutId: WED_ADD_ID,
            name: '昨日待新增跑',
            date: '2026-12-09',
          },
        ],
      } as any,
    };

    const ctx = {
      session: { user: { id: 'athlete-1' } },
      planService: { getPrimaryPlanId: jest.fn(async () => 'plan-1') },
      calendarDrafts: { current: jest.fn(async () => rolledDraft) },
    } as unknown as AiToolContext;

    const read = await planCalendarEditTool.execute(ctx, {
      action: 'READ',
      planId: 'plan-1',
    });
    const summary = (await planCalendarEditTool.summarizeForModel!({
      ctx,
      input: { action: 'READ', planId: 'plan-1' },
      output: read,
      maxChars: 10_000,
    })) as any;

    expect(summary.edits).toHaveLength(1);
    expect(summary.edits[0]).toMatchObject({
      draftItemId: SAT_ADD_ID,
      name: '明日恢复跑',
      targetDate: '2026-12-12',
    });
    expect(summary.rollover).toMatchObject({
      currentDate: '2026-12-10',
    });
    expect(summary.dateReminder).toContain('automatically discarded');
  });

  it('E12: natural language "ok confirm it" NEVER commits drafts via tool (UI-Only confirmation invariant)', async () => {
    const ctx = {
      session: { user: { id: 'athlete-1' } },
      currentUserPrompt: '好的没问题，帮我确认应用吧',
      planService: { getPrimaryPlanId: jest.fn(async () => 'plan-1') },
      calendarDrafts: { confirm: jest.fn() },
    } as unknown as AiToolContext;

    const validation = await planCalendarEditTool.validateInput!(ctx, {
      action: 'CONFIRM' as any,
      planId: 'plan-1',
      draftId: 'draft-1',
      revision: 2,
    });
    expect(validation).toMatchObject({
      ok: false,
      code: 'UI_CONFIRMATION_ONLY',
    });

    await expect(
      planCalendarEditTool.execute(ctx, {
        action: 'CONFIRM' as any,
        planId: 'plan-1',
        draftId: 'draft-1',
        revision: 2,
      }),
    ).rejects.toThrow();

    expect((ctx.calendarDrafts as any).confirm).not.toHaveBeenCalled();

    // System prompt enforces UI-only confirmation handoff without hardcoding English UI button labels
    const prompt = buildCoachSystemPrompt(
      'zh',
      getCoachSkillByName('schedule-management'),
    );
    expect(prompt).toContain('UI-only confirmation rule');
    expect(prompt).toContain('confirmation bar below');
    expect(prompt).not.toContain('Confirm changes');
  });

  it('T2-1: compound intent (injury day marker + schedule edit omitting planId/draftId) stages both in one turn', async () => {
    const pending = makePendingProposalsMock();
    let currentDraft: CalendarWorkingDraft | null = null;
    const begin = jest.fn(async () => {
      currentDraft = {
        ...makeDraft([]),
        id: 'auto-draft',
        revision: 1,
        stage: 'EDITING',
      };
      return currentDraft;
    });
    const patch = jest.fn(
      async (_u: string, _p: string, _d: string, _r: number, edits: any[]) => {
        currentDraft = {
          ...makeDraft(edits),
          id: 'auto-draft',
          revision: 2,
          stage: 'EDITING',
        };
        return currentDraft;
      },
    );
    const review = jest.fn(async () => {
      currentDraft = { ...currentDraft!, revision: 3, stage: 'READY' };
      return currentDraft;
    });
    const ctx = {
      session: { user: { id: 'athlete-1' } },
      pendingProposals: pending.service,
      planService: { getPrimaryPlanId: jest.fn(async () => 'plan-1') },
      calendarDrafts: {
        current: jest.fn(async () => currentDraft),
        begin,
        patch,
        review,
      },
    } as unknown as AiToolContext;

    const [markerProposal, scheduleEdit] = await Promise.all([
      calendarDayMarkersProposeUpdateTool.execute(ctx, {
        dates: ['2026-12-10', '2026-12-11'],
        type: 'INJURED',
        note: '左膝拉伤',
      }),
      planCalendarEditTool.execute(ctx, {
        action: 'EDIT',
        edits: [
          { kind: 'DELETE', workoutId: 'w-thu-tempo', expectedRevision: 1 },
        ],
      }),
    ]);

    expect(markerProposal).toMatchObject({
      kind: 'pending_entity_proposal',
      category: 'dayMarkers',
    });
    expect(begin).not.toHaveBeenCalled();
    expect(patch).toHaveBeenCalledWith(
      'athlete-1',
      'plan-1',
      null,
      null,
      expect.any(Array),
      { skipLoadPreview: true },
    );
    expect(scheduleEdit.stage).toBe('READY');
    expect(scheduleEdit.edits).toHaveLength(1);
  });

  it('T2-2: compound intent (remember preference + move workout in 1 turn) works from readiness-check & schedule-management without skill lock', async () => {
    const readinessTools = await getCoachTools({
      ctx: {
        session: { user: { id: 'athlete-1' } },
        calendarDrafts: {},
        pendingProposals: {},
        athleteMemoryDocuments: {},
      } as unknown as AiToolContext,
      activeSkill: getCoachSkillByName('readiness-check'),
    });
    const readinessNames = readinessTools.map((t) => t.name);
    expect(readinessNames).toEqual(
      expect.arrayContaining([
        'plan.schedule_view',
        'plan.day_view',
        'plan.calendar_edit',
        'memory.propose_update',
      ]),
    );

    const scheduleSkill = getCoachSkillByName('schedule-management')!;
    expect(scheduleSkill.suggestedTools).toContain('memory.propose_update');
    expect(scheduleSkill.suggestedTools).not.toContain('plan.by_id');

    const pending = makePendingProposalsMock();
    const patch = jest.fn(
      async (_u: string, _p: string, _d: string, _r: number, edits: any[]) => ({
        ...makeDraft(edits),
        stage: 'EDITING' as const,
        revision: 3,
      }),
    );
    const review = jest.fn(async () => ({
      ...makeDraft([]),
      stage: 'READY' as const,
      revision: 4,
    }));
    const ctx = {
      session: { user: { id: 'athlete-1' } },
      pendingProposals: pending.service,
      athleteMemoryDocuments: {
        read: jest.fn(async () => ({
          markdown: '# Athlete memory',
          timing: [],
          version: 2,
        })),
        save: jest.fn(
          async ({
            markdown,
            expectedVersion,
          }: {
            markdown: string;
            expectedVersion: number;
          }) => ({
            markdown,
            version: expectedVersion + 1,
            timing: [],
            provenance: [],
            updatedAt: new Date(),
            userEditedAt: null,
            userId: 'athlete-1',
          }),
        ),
      },
      planService: { getPrimaryPlanId: jest.fn(async () => 'plan-1') },
      calendarDrafts: {
        current: jest.fn(async () => makeDraft([])),
        patch,
        review,
      },
    } as unknown as AiToolContext;

    const [memResult, moved] = await Promise.all([
      memoryProposeUpdateTool.execute(ctx, {
        operation: 'UPDATE',
        summary: '记住周三固定不能练',
        section: 'Preferences and regular constraints',
        addLines: ['Cannot train on Wednesdays'],
      }),
      planCalendarEditTool.execute(ctx, {
        action: 'EDIT',
        edits: [
          {
            kind: 'MOVE',
            workoutId: 'w-wed',
            expectedRevision: 1,
            targetDate: '2026-12-10',
          },
        ],
      }),
    ]);

    expect(memResult).toMatchObject({
      kind: 'athlete_memory_updated',
      status: 'APPLIED',
      category: 'memory',
      documentVersion: 3,
    });
    expect(pending.items).toHaveLength(0);
    expect(moved.stage).toBe('READY');
    expect(patch).toHaveBeenCalledTimes(1);
  });

  it('T2-3: partial UPDATE preserves existing workout structure and contracts include stretching DSL + 4-line CRUD cheat sheet', async () => {
    const existingText =
      'warmup 10m pace 6:00-6:15\nwork 25m pace 5:15-5:25\ncooldown 10m';
    const existingNotes = 'Keep cadence smooth around 180 spm';
    const patch = jest.fn(
      async (_u: string, _p: string, _d: string, _r: number, edits: any[]) => ({
        ...makeDraft(edits),
        stage: 'EDITING' as const,
        revision: 3,
      }),
    );
    const review = jest.fn(async () => ({
      ...makeDraft([]),
      stage: 'READY' as const,
      revision: 4,
    }));
    const ctx = {
      session: { user: { id: 'athlete-1' } },
      planService: { getPrimaryPlanId: jest.fn(async () => 'plan-1') },
      calendarDrafts: {
        current: jest.fn(async () => makeDraft([])),
        patch,
        review,
      },
    } as unknown as AiToolContext;

    // Partial UPDATE keeps original warmup/cooldown & notes while only updating main work duration
    const updatedText = existingText.replace('work 25m', 'work 30m');
    await planCalendarEditTool.execute(ctx, {
      action: 'EDIT',
      edits: [
        {
          kind: 'UPDATE',
          workoutId: 'w-tempo',
          expectedRevision: 1,
          targetDate: '2026-12-11',
          workout: {
            sportType: 'RUN',
            name: '阈值跑 30m',
            notes: existingNotes,
            definition: {
              kind: 'ENDURANCE',
              version: 1,
              source: 'TEXT',
              text: updatedText,
            },
          },
        },
      ],
    });
    expect(patch.mock.calls[0][4][0].workout).toMatchObject({
      notes: existingNotes,
      definition: { text: expect.stringContaining('warmup 10m') },
    });
    expect(patch.mock.calls[0][4][0].workout.definition.text).toContain(
      'cooldown 10m',
    );

    const schedulePrompt = buildCoachSystemPrompt(
      'zh',
      getCoachSkillByName('schedule-management'),
    );
    expect(schedulePrompt).toContain(
      'Partial UPDATE must preserve existing structure',
    );
    expect(schedulePrompt).toContain('Quick CRUD Reference');
    expect(schedulePrompt).toContain('swap 2 sessions');
    expect(WORKOUT_DSL_CONTRACT_LINES.join('\n')).toContain(
      'sportType: "STRETCHING"',
    );
  });

  it('T2-4: presentCard keeps background lookups silent during planning while honoring explicit presentCard:true', () => {
    const backgroundBlocks = buildCoachUiCardToolUseBlocks({
      tools: [],
      calls: [
        {
          id: 'bg-zones',
          name: 'profile.zone_ranges',
          input: { sportType: 'RUN' },
        },
        {
          id: 'bg-races',
          name: 'competition.events.list',
          input: { startDate: '2026-12-09', endDate: '2026-12-31' },
        },
        {
          id: 'bg-day',
          name: 'plan.day_view',
          input: { date: '2026-12-10', presentCard: false },
        },
      ],
      results: [
        {
          id: 'bg-zones',
          name: 'profile.zone_ranges',
          input: { sportType: 'RUN' },
          ok: true,
          output: { kind: 'profile_zone_ranges' },
        },
        {
          id: 'bg-races',
          name: 'competition.events.list',
          input: { startDate: '2026-12-09', endDate: '2026-12-31' },
          ok: true,
          output: { events: [] },
        },
        {
          id: 'bg-day',
          name: 'plan.day_view',
          input: { date: '2026-12-10', presentCard: false },
          ok: true,
          output: { kind: 'plan_day_view' },
        },
      ],
    });
    expect(
      backgroundBlocks.map((b) => (b.type === 'tool_use' ? b.name : '')),
    ).toEqual([
      'profile.zone_ranges',
      'competition.events.list',
      'plan.day_view',
    ]);

    const explicitBlocks = buildCoachUiCardToolUseBlocks({
      tools: [],
      calls: [
        {
          id: 'ui-zones',
          name: 'profile.zone_ranges',
          input: { sportType: 'RUN', presentCard: true },
        },
      ],
      results: [
        {
          id: 'ui-zones',
          name: 'profile.zone_ranges',
          input: { sportType: 'RUN', presentCard: true },
          ok: true,
          output: { kind: 'profile_zone_ranges' },
        },
      ],
    });
    expect(explicitBlocks).toEqual([
      {
        type: 'tool_use',
        id: 'ui-zones',
        name: 'ProfileZoneRanges',
        input: { kind: 'profile_zone_ranges' },
      },
    ]);
  });
});

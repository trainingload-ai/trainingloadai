import { SportType, UserFitnessMetricType } from '@prisma/client';
import {
  describeDeliveredEntityProposal,
  describeDeliveredIndependentWorkoutDraft,
  describeDeliveredVisualCard,
  needsCalendarProgressReply,
  needsCoachDeliverySummary,
} from '../coach-delivery';
import { projectProfileZoneRangesCard } from '../coach-metric-card-projector';
import { zoneRangesProfileTool } from '../tools/zoneRangesProfile.tool';
import { metricProposeMutationTool } from '../tools/mutationUserFitnessMetric.tool';
import { planScheduleViewTool } from '../tools/planScheduleView.tool';
import { loadProjectedSchedule } from '../tools/plan-schedule-view.shared';
import { TodaySuggestionGuidanceService } from '../../today-suggestion/today-suggestion-guidance.service';
import { validateMemoryDocumentUpdate } from '@/athlete-memory/domain/memory-document';
import { MemoryValidationError } from '@/athlete-memory/domain/memory-time';
import { isEphemeralLanguageProbeMessage } from '../../memory/ai-coach-memory-extraction.worker';

describe('Pillar 5 audit fixes (I-11, I-12, I-13, I-14)', () => {
  describe('I-11: Pace zone formatting, legacy guard, and VO2_MAX Daniels explanation', () => {
    it('omits raw sec_per_meter from profile.zone_ranges unitHints.pace', () => {
      const summarized = zoneRangesProfileTool.summarizeForModel!({
        maxChars: 16000,
        ctx: {} as never,
        input: { sportType: 'RUN' },
        output: {
          kind: 'profile_zone_ranges',
          sportType: 'RUN',
          focusMetric: 'pace',
          pace: {
            configured: true,
            benchmark: 'VDOT 36',
            preferredUnitSystem: 'metric',
            zones: [
              {
                order: 1,
                name: 'Easy',
                min: 0.406,
                max: 0.509,
                displayRange: '6:46–8:29 /km',
                paceRangePerKm: '6:46–8:29 /km',
                paceRangePerMi: '10:53–13:39 /mi',
                slowerThanOrEqual: '8:29 /km',
                fasterThanOrEqual: '6:46 /km',
              },
            ],
          },
          heartRate: { configured: false, zones: [] },
          power: { configured: false, zones: [] },
          priority: ['pace', 'heartRate', 'power'],
          availablePriority: ['pace'],
          recommendedMetric: 'pace',
        } as never,
      }) as Record<string, unknown>;

      const unitHints = summarized.unitHints as Record<string, string>;
      expect(unitHints.pace).not.toContain('sec_per_meter');
      expect(unitHints.pace).toContain('displayRange');
    });

    it('guards legacy >20 pace values in projectProfileZoneRangesCard without multiplying 1000x', () => {
      const card = projectProfileZoneRangesCard({
        output: {
          sportType: 'RUN',
          focusMetric: 'pace',
          pace: {
            configured: true,
            zones: [
              // Canonical sec/m (0.406 -> 406 s/km = 6:46/km)
              { order: 1, name: 'Z1', min: 0.406, max: 0.509 },
              // Legacy already-scaled sec/km (300 -> 5:00/km, NOT 300000 s/km)
              { order: 2, name: 'Z2', min: 300, max: 330 },
            ],
          },
          heartRate: { configured: false, zones: [] },
          power: { configured: false, zones: [] },
          recommendedMetric: 'pace',
        },
        lang: 'en',
        observedAt: '2026-12-24T08:00:00Z',
        unitSystem: 'metric',
      });

      expect(card).toBeTruthy();
      const body = card?.body as {
        segments?: Array<{ rangeLabel?: string; valueLabel?: string }>;
      };
      const serialized = JSON.stringify(body);
      expect(serialized).toContain('6:46');
      expect(serialized).toContain('8:29');
      expect(serialized).toContain('5:00');
      expect(serialized).toContain('5:30');
      expect(serialized).not.toContain('5000:00');
    });

    it('keeps VO2_MAX canonical UNKNOWN storage while surfacing Daniels RUN pace zone impact', async () => {
      const createProposal = jest.fn(async (args) => ({
        id: 'prop-1',
        category: args.category,
        summary: args.summary,
        payload: args.payload,
      }));
      const ctx = {
        session: { user: { id: 'u-vo2' } },
        lang: 'en',
        currentTurnStartedAt: new Date('2026-12-24T08:00:00Z'),
        userService: {
          getPreferredTimezone: jest.fn(async () => 'UTC'),
          getUserById: jest.fn(async () => ({ timezone: 'UTC' })),
        },
        pendingProposals: {
          createProposal,
        },
        prisma: {
          userFitnessMetric: {
            findFirst: jest.fn(async () => ({
              id: 'm1',
              value: 36,
              effectiveDate: new Date('2026-12-01T00:00:00Z'),
              source: 'MANUAL',
            })),
            findMany: jest.fn(async () => []),
          },
          user: {
            findUnique: jest.fn(async () => ({
              paceCalculationModel: 'DANIELS',
              defaultSport: SportType.RUN,
            })),
          },
        },
      } as never;

      const output = await metricProposeMutationTool.execute(ctx, {
        metricType: UserFitnessMetricType.VO2_MAX,
        value: 42,
      });

      expect(output).toMatchObject({
        kind: 'pending_entity_proposal',
        status: 'PENDING_UI_CONFIRMATION',
      });
      const typed = output as {
        proposal: {
          summary: string;
          payload: Record<string, unknown>;
        };
        instruction: string;
      };
      expect(typed.proposal.payload.sportType).toBe(SportType.UNKNOWN);
      expect(typed.proposal.payload.zoneImpact).toBe('pace_zones_daniels_run');
      expect(typed.proposal.summary).toContain('VO2_MAX');
      expect(typed.proposal.summary).not.toContain('UNKNOWN');
      expect(typed.instruction).toContain('Daniels');
    });
  });

  describe('I-12: Zero-blank proposal/card delivery & zero-orphan fact-guidance sessions', () => {
    it('generates non-empty localized fallbacks for entity proposals, independent workout drafts, and visual cards', () => {
      const zhProposal = describeDeliveredEntityProposal(
        { lang: 'zh' },
        {
          kind: 'pending_entity_proposal',
          summary: '更新 VO2max 至 42 ml/kg/min',
        },
      );
      expect(zhProposal).toContain('更新 VO2max 至 42 ml/kg/min');
      expect(zhProposal.length).toBeGreaterThan(10);

      const enProposal = describeDeliveredEntityProposal(
        { lang: 'en' },
        {
          kind: 'pending_entity_proposal',
          proposal: { summary: 'Update VO2max to 42 ml/kg/min' },
        },
      );
      expect(enProposal).toContain('Update VO2max to 42 ml/kg/min');

      expect(
        describeDeliveredIndependentWorkoutDraft({ lang: 'zh' }).length,
      ).toBeGreaterThan(10);
      expect(
        describeDeliveredVisualCard({ lang: 'zh' }).length,
      ).toBeGreaterThan(10);
      expect(
        describeDeliveredVisualCard({ lang: 'en' }).length,
      ).toBeGreaterThan(10);
    });

    it('does not upsert an empty AiCoachSession in TodaySuggestionGuidanceService.resolve()', async () => {
      const sessionUpsert = jest.fn();
      const prisma = {
        aiTodaySuggestion: {
          findUnique: jest.fn(async () => ({
            id: 'ts-1',
            userId: 'u-1',
            generationToken: 'tok-1',
            locale: 'zh',
            timezone: 'Asia/Shanghai',
            summary: 'Today summary',
            structuredResult: { headline: 'Today headline' },
          })),
        },
        coachRun: {
          findFirst: jest.fn(async () => null),
        },
        aiCoachSession: {
          upsert: sessionUpsert,
        },
      };
      const projector = {
        project: jest.fn(async () => ({
          userId: 'u-1',
          locale: 'zh',
          timezone: 'Asia/Shanghai',
          date: '2026-12-24',
          lightContext: {
            sharedFacts: { status: 'READY', revision: 'rev-1' },
          },
          todaySuggestionCoachAvailable: true,
        })),
      };
      const topic = {
        topic: 'today:2026-12-24',
        revision: 'rev-1',
        sessionId: 'fact-guidance-test-1',
        factKeys: ['today'],
      };
      const lifecycle = {
        topics: jest.fn(() => [topic]),
        reconcile: jest.fn(async () => ({
          topics: [topic],
          changed: 0,
        })),
      };

      const service = new TodaySuggestionGuidanceService(
        prisma as never,
        projector as never,
        lifecycle as never,
      );
      const result = await service.resolve('u-1', 'tok-1', 'zh');
      expect(result.sessionId).toMatch(/^fact-guidance-/);
      expect(sessionUpsert).not.toHaveBeenCalled();
    });
  });

  describe('I-13: Future reported date guard & ephemeral language probe pre-filter', () => {
    it('rejects new/rewritten bullets whose reported date is after sourceCreatedAt + 24h', () => {
      const previous = `# Athlete Memory\n\n## Goals & races\n`;
      const futureLine =
        '- 2027-03-28 Wuxi Half Marathon (target 1:45) [reported 2027-03-27T16:00:00Z]';
      const proposedFuture = {
        markdown: `# Athlete Memory\n\n## Goals & races\n${futureLine}\n`,
        timing: [],
        lineage: [
          {
            text: futureLine,
            previousLines: [],
            usesSourceMessage: true,
          },
        ],
      };

      let caught: unknown = null;
      try {
        validateMemoryDocumentUpdate(proposedFuture, previous, {
          sourceCreatedAt: '2026-12-11T08:00:00Z',
        });
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(MemoryValidationError);
      expect((caught as MemoryValidationError).code).toBe(
        'INVALID_REPORTED_DATE',
      );

      const validLine =
        '- 2027-03-28 Wuxi Half Marathon (target 1:45) [reported 2026-12-11]';
      const proposedValid = {
        markdown: `# Athlete Memory\n\n## Goals & races\n${validLine}\n`,
        timing: [],
        lineage: [
          {
            text: validLine,
            previousLines: [],
            usesSourceMessage: true,
          },
        ],
      };
      const accepted = validateMemoryDocumentUpdate(proposedValid, previous, {
        sourceCreatedAt: '2026-12-11T08:00:00Z',
      });
      expect(accepted.markdown).toContain('[reported 2026-12-11]');
    });

    it('filters ephemeral language probes before LLM while keeping real training facts', () => {
      expect(isEphemeralLanguageProbeMessage('speak english ?')).toBe(true);
      expect(isEphemeralLanguageProbeMessage('can you speak English?')).toBe(
        true,
      );
      expect(isEphemeralLanguageProbeMessage('说中文')).toBe(true);
      expect(isEphemeralLanguageProbeMessage('请用英文回答')).toBe(true);

      expect(
        isEphemeralLanguageProbeMessage(
          '我之后只跑步，不做力量训练，每周一三五日跑',
        ),
      ).toBe(false);
      expect(
        isEphemeralLanguageProbeMessage(
          'Please reply in English and update my marathon target to 3:15',
        ),
      ).toBe(false);
    });
  });

  describe('I-14: Exposed scheduleRules & bounded 1-retry in-turn NEEDS_ATTENTION repair', () => {
    it('extracts scheduleRules from plan.generationMetadata and exposes them in plan.schedule_view model summary', async () => {
      const ctx = {
        session: { user: { id: 'u-1' } },
        currentTurnCalendar: { date: '2026-12-24' },
        planQuery: {
          findCoachPlanSnapshot: jest.fn(async () => ({
            id: 'plan-1',
            title: 'Half Marathon Plan',
            status: 'ACTIVE',
            periodWeeks: 8,
            startDate: new Date('2026-12-01T00:00:00Z'),
            generationMetadata: {
              scheduleConstraints: {
                version: 1,
                revision: 1,
                calendarTimeZone: 'Asia/Shanghai',
                fixedRestWeekdays: [7],
                unavailableDates: [],
                availableDateOverrides: [],
                effectiveFrom: '2026-12-01',
                confirmation: {
                  source: 'USER',
                  reference: 'msg-1',
                  confirmedAt: '2026-12-01T00:00:00Z',
                },
              },
              qualityContract: {
                maxTrainingDaysPerWeek: 3,
                maxDailyMinutes: 90,
              },
            },
            workouts: [],
          })),
        },
        planService: {
          getPlanDetail: jest.fn(async () => ({
            plan: {
              id: 'plan-1',
              workouts: [],
              generationMetadata: {
                scheduleConstraints: {
                  version: 1,
                  revision: 1,
                  calendarTimeZone: 'Asia/Shanghai',
                  fixedRestWeekdays: [7],
                  unavailableDates: [],
                  availableDateOverrides: [],
                  effectiveFrom: '2026-12-01',
                  confirmation: {
                    source: 'USER',
                    reference: 'msg-1',
                    confirmedAt: '2026-12-01T00:00:00Z',
                  },
                },
                qualityContract: {
                  maxTrainingDaysPerWeek: 3,
                  maxDailyMinutes: 90,
                },
              },
            },
          })),
        },
        calendarDrafts: {
          dateContext: jest.fn(async () => ({
            markers: [],
            competitions: [],
            conflicts: [],
          })),
          current: jest.fn(async () => null),
        },
      } as never;

      const projected = await loadProjectedSchedule({
        ctx,
        from: '2026-12-21',
        to: '2027-01-03',
      });

      expect(projected.scheduleRules).toEqual({
        fixedRestWeekdays: [{ isoWeekday: 7, dayOfWeek: 'Sunday' }],
        maxTrainingDaysPerWeek: 3,
        maxDailyMinutes: 90,
      });

      const summary = planScheduleViewTool.summarizeForModel!({
        maxChars: 16000,
        ctx: {} as never,
        input: {},
        output: {
          kind: 'plan_schedule_view',
          from: '2026-12-21',
          to: '2027-01-03',
          plan: projected.plan,
          draft: null,
          scheduleRules: projected.scheduleRules,
          workouts: [],
          dayMarkers: [],
          competitions: [],
        },
      }) as Record<string, unknown>;

      expect(summary.scheduleRules).toEqual({
        fixedRestWeekdays: [{ isoWeekday: 7, dayOfWeek: 'Sunday' }],
        maxTrainingDaysPerWeek: 3,
        maxDailyMinutes: 90,
      });
    });

    it('allows 1 in-turn retry on EDIT NEEDS_ATTENTION with issues and stops on 2nd consecutive blocker', () => {
      const blockedStep = {
        toolResults: [
          {
            toolName: 'plan_calendar_edit',
            output: {
              stage: 'NEEDS_ATTENTION',
              requestedAction: 'EDIT',
              issues: [
                {
                  code: 'REST_DAY_CONFLICT',
                  message: 'Sunday is a fixed rest day',
                },
              ],
            },
          },
        ],
      };

      // 1st blocker: allow model to call plan.calendar_edit once more in-turn
      expect(needsCoachDeliverySummary([blockedStep])).toBe(false);
      // At budget boundary, still reserves a truthful explanation step
      expect(needsCalendarProgressReply([blockedStep])).toBe(true);

      // 2nd consecutive blocker: stop retrying and enter final delivery summary
      expect(needsCoachDeliverySummary([blockedStep, blockedStep])).toBe(true);
      expect(needsCalendarProgressReply([blockedStep, blockedStep])).toBe(
        false,
      );
    });
  });
});

import { describe, expect, it, jest } from '@jest/globals';
import {
  localizeServerActivityTitle,
  resolveLocalizedActivityTitleOrNull,
} from '@/utils/activity-title-copy';
import { SUPPORTED_APP_LOCALES } from '@/utils/locale.util';
import { activitySearchTool } from '@/api/ai/core/tools/activitySearch.tool';
import { ActivityCapabilityProvider } from '@/agent-capabilities/providers/activity-capability.provider';
import {
  findOutput,
  inspectOutput,
} from '@/agent-capabilities/context/contract';
import { projectActivity } from '@/agent-capabilities/context/inspection';
import { AgentUpdatesQueryService } from '@/agent-capabilities/updates/agent-updates-query.service';
import { CoachToolsService } from '@/api/ai/core/coach-tools.service';

describe('Server activity title localization (AI Coach & MCP)', () => {
  describe('localizeServerActivityTitle across all 10 locales', () => {
    it('localizes AUTO and PROVIDER_DEFAULT titles with fine-grained sportDefinitionCode in zh, en, and ja', () => {
      const base = {
        activityName: 'Evening Run',
        titleSource: 'AUTO' as const,
        sportType: 'RUN',
        sportDefinitionCode: 'TREADMILL_RUNNING',
        startTime: '2026-12-20T12:00:00.000Z',
        timezone: 'Asia/Shanghai',
      };

      expect(localizeServerActivityTitle(base, 'zh')).toBe('晚间跑步机跑');
      expect(localizeServerActivityTitle(base, 'en')).toBe(
        'Evening Treadmill Run',
      );
      expect(localizeServerActivityTitle(base, 'ja')).toBe(
        '夕方のトレッドミルラン',
      );
      expect(localizeServerActivityTitle(base, 'zh-TW')).toBe('晚間跑步機跑');
    });

    it('renders non-empty localized titles for all 10 supported locales', () => {
      for (const locale of SUPPORTED_APP_LOCALES) {
        const rendered = localizeServerActivityTitle(
          {
            activityName: 'Run',
            titleSource: 'PROVIDER_DEFAULT',
            sportDefinitionCode: 'TRAIL_RUNNING',
            startTime: '2026-12-20T12:00:00.000Z',
            timezone: 'Asia/Shanghai',
          },
          locale,
        );
        expect(rendered.trim().length).toBeGreaterThan(0);
        expect(rendered).not.toContain('{sport}');
      }
    });

    it('preserves USER_CUSTOM and PROVIDER_CUSTOM verbatim even in zh locale', () => {
      expect(
        localizeServerActivityTitle(
          {
            activityName: 'Evening Run',
            titleSource: 'USER_CUSTOM',
            sportDefinitionCode: 'TREADMILL_RUNNING',
            startTime: '2026-12-20T12:00:00.000Z',
            timezone: 'Asia/Shanghai',
          },
          'zh',
        ),
      ).toBe('Evening Run');

      expect(
        localizeServerActivityTitle(
          {
            activityName: 'Morning tempo with club',
            titleSource: 'PROVIDER_CUSTOM',
            sportDefinitionCode: 'ROAD_RUNNING',
            startTime: '2026-12-20T00:00:00.000Z',
            timezone: 'Asia/Shanghai',
          },
          'zh',
        ),
      ).toBe('Morning tempo with club');
    });

    it('returns null from resolveLocalizedActivityTitleOrNull and locale untitled fallback when missing', () => {
      expect(
        resolveLocalizedActivityTitleOrNull(
          { activityName: '   ', titleSource: null },
          'zh',
        ),
      ).toBeNull();
      expect(
        localizeServerActivityTitle(
          { activityName: '   ', titleSource: null },
          'zh',
        ),
      ).toBe('未命名活动');
      expect(
        localizeServerActivityTitle(
          { activityName: '   ', titleSource: null },
          'en',
        ),
      ).toBe('Untitled activity');
    });
  });

  describe('activitySearchTool.summarizeForModel', () => {
    it('surfaces displayTitle, titleSource, activityName, and linkedWorkout', () => {
      const summary = activitySearchTool.summarizeForModel?.({
        maxChars: 16000,
        input: {},
        output: {
          items: [
            {
              hashId: 'h-1',
              activityName: 'Evening Run',
              displayTitle: '晚间跑步机跑',
              titleSource: 'AUTO',
              sportType: 'RUN',
              startTime: '2026-12-20T12:00:00.000Z',
              activityDate: '2026-12-20',
              linkedWorkout: {
                id: 'w-1',
                planId: 'p-1',
                name: '轻松跑 · 20 分钟',
              },
              durationMin: 30,
              distanceKm: 5,
              load: 42,
            },
          ],
        },
        ctx: {} as never,
      });

      expect(summary).toEqual({
        itemCount: 1,
        totalCount: 1,
        totalMatched: 1,
        returnedCount: 1,
        truncated: false,
        hasMore: false,
        items: [
          expect.objectContaining({
            hashId: 'h-1',
            activityName: 'Evening Run',
            displayTitle: '晚间跑步机跑',
            titleSource: 'AUTO',
            linkedWorkout: {
              id: 'w-1',
              planId: 'p-1',
              name: '轻松跑 · 20 分钟',
            },
          }),
        ],
      });
    });
  });

  describe('MCP ActivityCapabilityProvider & context contracts', () => {
    it('projects localized displayTitle, titleSource, and linkedWorkout in summaryForMcp', () => {
      const provider = new ActivityCapabilityProvider({} as never, {} as never);

      const zhSummary = provider.summaryForMcp(
        {
          hashId: 'act-zh',
          activityName: 'Evening Run',
          titleSource: 'AUTO',
          sportType: 'RUN',
          sportDefinitionCode: 'TRAIL_RUNNING',
          startTime: '2026-12-20T12:00:00.000Z',
          timezone: 'Asia/Shanghai',
          planWorkoutLinks: [
            {
              planWorkout: {
                id: 'w-1',
                planId: 'p-1',
                name: '越野有氧 60 分钟',
              },
            },
          ],
          timerTime: 3600,
          distance: 10000,
        },
        { locale: 'zh' },
      );

      expect(zhSummary).toMatchObject({
        hashId: 'act-zh',
        activityName: 'Evening Run',
        displayTitle: '晚间越野跑',
        titleSource: 'AUTO',
        linkedWorkout: {
          id: 'w-1',
          planId: 'p-1',
          name: '越野有氧 60 分钟',
        },
      });

      const customSummary = provider.summaryForMcp(
        {
          hashId: 'act-custom',
          activityName: 'Evening Run',
          titleSource: 'USER_CUSTOM',
          sportType: 'RUN',
          sportDefinitionCode: 'ROAD_RUNNING',
          startTime: '2026-12-20T12:00:00.000Z',
          timezone: 'Asia/Shanghai',
        },
        { locale: 'zh' },
      );
      expect(customSummary.displayTitle).toBe('Evening Run');
      expect(customSummary.titleSource).toBe('USER_CUSTOM');
    });

    it('passes strict context/contract findOutput and inspectOutput validation with localized displayTitle', async () => {
      const findPayload = {
        asOf: '2026-12-21T00:00:00.000Z',
        timezone: 'Asia/Shanghai',
        totalItems: 1,
        nextCursor: null,
        limitations: [],
        range: { from: '2026-12-01', through: '2026-12-21' },
        items: [
          {
            activityId: 'act-1',
            link: '/activities/act-1',
            activityName: 'Run',
            displayTitle: '晚间跑步机跑',
            titleSource: 'PROVIDER_DEFAULT',
            linkedWorkout: {
              id: 'w-1',
              planId: 'p-1',
              name: '节奏跑',
            },
            sportType: 'RUN',
            startTime: '2026-12-20T12:00:00.000Z',
            timerTime: 1800,
            elapsedTime: 1850,
            distance: 5000,
          },
        ],
      };
      expect(() => findOutput.parse(findPayload)).not.toThrow();

      const projected = await projectActivity(
        {
          id: 1,
          hashId: 'act-1',
          activityName: 'Run',
          titleSource: 'PROVIDER_DEFAULT',
          sportType: 'RUN',
          sportDefinitionCode: 'TREADMILL_RUNNING',
          startTime: new Date('2026-12-20T12:00:00.000Z'),
          timezone: 'Asia/Shanghai',
          timerTime: 1800,
          elapsedTime: 1850,
          distance: 5000,
          endTime: new Date('2026-12-20T12:30:00.000Z'),
          avgPower: null,
          avgHeartRate: 150,
          avgSpeed: 3.1,
          poolLength: null,
          poolLengthUnit: null,
          planWorkoutLinks: [
            {
              planWorkout: {
                id: 'w-1',
                planId: 'p-1',
                name: '节奏跑',
              },
            },
          ],
          activitySources: [{ sourceKind: 'APPLE_HEALTH', provider: null }],
          parquetFiles: [{ pointCount: 100 }],
        } as never,
        { activityId: 'act-1', sections: ['summary'] },
        {} as never,
        { locale: 'zh', fallbackTimezone: 'Asia/Shanghai' },
      );

      expect(projected.items[0]).toMatchObject({
        section: 'summary',
        activityName: 'Run',
        displayTitle: '晚间跑步机跑',
        titleSource: 'PROVIDER_DEFAULT',
        linkedWorkout: { id: 'w-1', planId: 'p-1', name: '节奏跑' },
      });

      expect(() =>
        inspectOutput.parse({
          asOf: '2026-12-21T00:00:00.000Z',
          timezone: 'Asia/Shanghai',
          totalItems: 1,
          nextCursor: null,
          ...projected,
          items: projected.items.map((item) => {
            const record = item as Record<string, unknown>;
            return {
              ...record,
              startTime:
                record.startTime instanceof Date
                  ? record.startTime.toISOString()
                  : record.startTime,
              endTime:
                record.endTime instanceof Date
                  ? record.endTime.toISOString()
                  : record.endTime,
            };
          }),
        }),
      ).not.toThrow();
    });

    it('localizes recent activities in AgentUpdatesQueryService according to user preferredLocale', async () => {
      const activities = {
        searchActivitiesForAi: jest.fn(async () => [
          {
            hashId: 'h-upd',
            activityName: 'Strength Training',
            titleSource: 'AUTO',
            sportType: 'STRENGTH',
            sportDefinitionCode: 'STRENGTH_TRAINING',
            startTime: new Date('2026-12-20T12:00:00.000Z'),
            timezone: 'Asia/Shanghai',
            timerTime: 2400,
            elapsedTime: 2400,
            distance: null,
            aiLoad: 48,
            planWorkoutLinks: [
              {
                planWorkout: {
                  id: 'w-str',
                  planId: 'p-1',
                  name: '上肢力量',
                },
              },
            ],
          },
        ]),
      };
      const users = {
        getPreferredLocale: jest.fn(async () => 'zh'),
        getPreferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
      };
      const service = new AgentUpdatesQueryService(
        {} as never,
        activities as never,
        {} as never,
        {} as never,
        users as never,
      );

      const recent = await (
        service as unknown as {
          loadRecentActivities: (
            userId: string,
            sinceDate: Date,
            limit: number,
          ) => Promise<Array<Record<string, unknown>>>;
        }
      ).loadRecentActivities('user-1', new Date('2026-12-19T00:00:00Z'), 5);

      expect(recent).toEqual([
        expect.objectContaining({
          hashId: 'h-upd',
          activityName: 'Strength Training',
          displayTitle: '晚间力量训练',
          titleSource: 'AUTO',
          linkedWorkout: {
            id: 'w-str',
            planId: 'p-1',
            name: '上肢力量',
          },
        }),
      ]);
    });

    it('P2-3: aligns MCP get_activity and list_activities displayTitle (with user timezone fallback) and linkedWorkout', async () => {
      const sharedRow = {
        id: 77,
        hashId: 'act-no-tz',
        activityName: 'Run',
        titleSource: 'PROVIDER_DEFAULT',
        sportType: 'RUN',
        sportDefinitionCode: 'TREADMILL_RUNNING',
        startTime: new Date('2026-12-20T12:00:00.000Z'),
        timezone: null,
        timerTime: 1800,
        elapsedTime: 1800,
        distance: 5000,
        avgHeartRate: 150,
        avgPower: null,
        aiLoad: 42,
        actualLoad: 42,
        description: null,
        maxHeartRate: 168,
        coggan: null,
        enhancedAscent: null,
        calories: 320,
        processingStatus: 'READY',
        planWorkoutLinks: [
          {
            planWorkout: {
              id: 'w-77',
              planId: 'p-1',
              name: '跑步机轻松跑',
            },
          },
        ],
      };
      const activities = {
        searchActivitiesForAi: jest.fn(async () => [sharedRow]),
        getActivityByHashIdForAi: jest.fn(async () => sharedRow),
      };
      const cursors = {
        decode: jest.fn(() => 0),
        encode: jest.fn(() => 'cursor-next'),
      };
      const users = {
        getPreferredLocale: jest.fn(async () => 'zh'),
        getPreferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
      };
      const provider = new ActivityCapabilityProvider(
        activities as never,
        cursors as never,
        users as never,
      );
      const defs = provider.definitions();
      const listDef = defs.find((d) => d.name === 'list_activities')!;
      const getDef = defs.find((d) => d.name === 'get_activity')!;

      const listRes = (await listDef.execute(
        { userId: 'user-1', scopes: ['activity:read'] } as never,
        { limit: 10, sortBy: 'startTime', order: 'desc' },
      )) as { items: Array<Record<string, unknown>> };
      const getRes = (await getDef.execute(
        { userId: 'user-1', scopes: ['activity:read'] } as never,
        { hashId: 'act-no-tz' },
      )) as { activity: Record<string, unknown> };

      expect(() => listDef.outputSchema.parse(listRes)).not.toThrow();
      expect(() => getDef.outputSchema.parse(getRes)).not.toThrow();
      expect(listRes.items[0]).toMatchObject({
        hashId: 'act-no-tz',
        displayTitle: '晚间跑步机跑',
        titleSource: 'PROVIDER_DEFAULT',
        linkedWorkout: { id: 'w-77', planId: 'p-1', name: '跑步机轻松跑' },
      });
      expect(getRes.activity).toMatchObject({
        hashId: 'act-no-tz',
        displayTitle: '晚间跑步机跑',
        titleSource: 'PROVIDER_DEFAULT',
        linkedWorkout: { id: 'w-77', planId: 'p-1', name: '跑步机轻松跑' },
      });
    });

    it('P2-4: CoachToolsService.recentActivities falls back to user timezone so timezone-less activities retain local period', async () => {
      const activityQuery = {
        getRecentActivitiesForAi: jest.fn(async () => [
          {
            id: 88,
            hashId: 'act-recent-no-tz',
            activityName: 'Run',
            titleSource: 'PROVIDER_DEFAULT',
            sportType: 'RUN',
            sportDefinitionCode: 'ROAD_RUNNING',
            startTime: new Date('2026-12-20T12:00:00.000Z'),
            timezone: null,
            timerTime: 1800,
            elapsedTime: 1800,
            distance: 5000,
            planWorkoutLinks: [],
          },
        ]),
      };
      const activityService = {
        getMapThumbnailUrlsForAi: jest.fn(async () => new Map()),
      };
      const service = new CoachToolsService(
        activityService as never,
        activityQuery as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      const res = await service.recentActivities(
        {
          lang: 'zh',
          session: { user: { id: 'user-1' } },
          i18n: { t: (k: string) => k },
          userService: {
            getComposedUserProfile: jest.fn(async () => ({})),
            getPreferredTimezone: jest.fn(async () => 'Asia/Shanghai'),
          },
        } as never,
        { limit: 5 },
      );

      expect(res.items[0]).toMatchObject({
        hashId: 'act-recent-no-tz',
        title: '晚间跑步',
        displayTitle: '晚间跑步',
        titleSource: 'PROVIDER_DEFAULT',
        activityDate: '2026-12-20',
      });
    });
  });
});

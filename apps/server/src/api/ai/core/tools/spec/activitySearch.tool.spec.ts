import { describe, expect, it } from '@jest/globals';
import { activitySearchTool } from '../activitySearch.tool';

describe('activity.search tool contract (I-28)', () => {
  it('describes past/typical sessions, named routes, and cross-sport load comparisons', () => {
    expect(activitySearchTool.description).toContain('past/typical sessions');
    expect(activitySearchTool.description).toContain('named routes');
    expect(activitySearchTool.description).toContain('cross-sport load');
    expect(activitySearchTool.description).toContain('loadSource');
  });

  it('forwards load and loadSource in summarizeForModel', () => {
    const summary = activitySearchTool.summarizeForModel!({
      ctx: {
        currentTurnCalendar: {
          date: '2026-12-30',
          timezone: 'Europe/Zurich',
        },
      } as never,
      input: { sportType: 'CYCLING', limit: 8 },
      output: {
        items: [
          {
            hashId: 'ride-1',
            activityName: 'Uetliberg + Antennentrail',
            displayTitle: 'Uetliberg + Antennentrail',
            sportType: 'CYCLING',
            startTime: '2026-12-05T10:00:00.000Z',
            timezone: 'Europe/Zurich',
            localDate: '2026-12-05',
            dayOfWeek: 'Saturday',
            durationMin: 96.2,
            distanceKm: 24.5,
            avgHr: 115,
            load: 118.4,
            loadSource: 'TRIMP',
          },
          {
            hashId: 'run-1',
            activityName: 'Z2 Run',
            displayTitle: 'Z2 Run',
            sportType: 'RUN',
            startTime: '2026-12-28T08:00:00.000Z',
            timezone: 'Europe/Zurich',
            localDate: '2026-12-28',
            dayOfWeek: 'Monday',
            durationMin: 55,
            distanceKm: 9.2,
            avgHr: 138,
            load: 68.5,
            loadSource: 'POWER_TSS',
          },
        ],
      },
    }) as {
      items: Array<{
        hashId: string;
        load?: number | null;
        loadSource?: string | null;
      }>;
    };

    expect(summary.items[0]).toMatchObject({
      hashId: 'ride-1',
      load: 118.4,
      loadSource: 'TRIMP',
    });
    expect(summary.items[1]).toMatchObject({
      hashId: 'run-1',
      load: 68.5,
      loadSource: 'POWER_TSS',
    });
  });
});

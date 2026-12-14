import {
  calendarDateInTimezone,
  normalizeIanaTimezone,
} from '../athlete-timezone';
import { AthleteClockService } from '../athlete-clock.service';

describe('AthleteClockService', () => {
  function serviceFor(value: unknown) {
    const findFirst = jest.fn(async () => (value ? { value } : null));
    const users = {
      bodyMetrics: jest.fn(() => ({ findFirst })),
    };
    return { service: new AthleteClockService(users as never), findFirst };
  }

  it('uses only the timezone effective at the requested instant', async () => {
    const { service, findFirst } = serviceFor('Pacific/Kiritimati');
    const instant = new Date('2026-12-31T11:00:00Z');
    await expect(
      service.resolve({ userId: 'athlete', instant }),
    ).resolves.toMatchObject({
      localDate: '2027-01-01',
    });
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: 'athlete',
          type: 'TIMEZONE',
          effectiveDate: { lte: instant },
        },
      }),
    );
  });

  it('reuses timezone rules without caching offsets, dates or invalid user input', () => {
    expect(normalizeIanaTimezone('Not/Valid')).toBeNull();
    expect(normalizeIanaTimezone(' Asia/Shanghai ')).toBe('Asia/Shanghai');
    const project = (iso: string) =>
      calendarDateInTimezone(new Date(iso), 'America/Los_Angeles');
    expect(project('2026-03-08T07:30:00Z')).toBe('2026-03-07');
    expect(project('2026-03-09T07:30:00Z')).toBe('2026-03-09');
    expect(project('2026-11-01T07:30:00Z')).toBe('2026-11-01');
    expect(project('2026-11-02T07:30:00Z')).toBe('2026-11-01');
    expect(
      calendarDateInTimezone(
        new Date('2024-02-28T18:16:00Z'),
        'Asia/Kathmandu',
      ),
    ).toBe('2024-02-29');
    expect(
      calendarDateInTimezone(new Date('2026-12-31T16:00:00Z'), 'Asia/Shanghai'),
    ).toBe('2027-01-01');
  });

  it('projects one UTC instant into the stored athlete timezone', async () => {
    const { service } = serviceFor('Asia/Shanghai');
    await expect(
      service.resolve({
        userId: 'user-1',
        instant: new Date('2026-10-28T16:05:00.000Z'),
      }),
    ).resolves.toEqual({
      instant: new Date('2026-10-28T16:05:00.000Z'),
      timezone: 'Asia/Shanghai',
      localDate: '2026-10-29',
    });
  });

  it('uses a validated client timezone only when the profile has none', async () => {
    const { service } = serviceFor(null);
    await expect(
      service.todayYmd(
        'user-1',
        'America/Los_Angeles',
        new Date('2026-10-29T03:00:00.000Z'),
      ),
    ).resolves.toBe('2026-10-28');
  });

  it('falls back to UTC when neither stored nor client timezone is valid', async () => {
    const { service } = serviceFor('not-a-timezone');
    await expect(
      service.resolve({
        userId: 'user-1',
        clientTimezone: 'also-invalid',
        instant: new Date('2026-10-29T03:00:00.000Z'),
      }),
    ).resolves.toMatchObject({
      timezone: 'UTC',
      localDate: '2026-10-29',
    });
  });
});

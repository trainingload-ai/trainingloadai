import { describe, expect, it } from '@jest/globals';
import { WeatherImpactDeriver } from '../weather-impact.deriver';
import type { RawWeatherWindow, TodayWeatherLocation } from '../weather.types';

const location: TodayWeatherLocation = {
  latitude: 31.23,
  longitude: 121.474,
  accuracyMeters: 300,
  capturedAt: '2026-08-15T06:00:00.000Z',
};

function windowWith(
  overrides: Partial<RawWeatherWindow['hours'][number]>,
): RawWeatherWindow {
  return {
    current: null,
    expiresAt: '2026-08-15T06:30:00.000Z',
    hours: [
      {
        forecastStart: '2026-08-15T06:00:00.000Z',
        conditionCode: 'Clear',
        precipitationChance: 0.1,
        precipitationType: 'clear',
        temperatureC: 21,
        temperatureApparentC: 22,
        dewPointC: 12,
        humidityRatio: 0.5,
        cloudCoverRatio: 0.1,
        pressureHpa: 1013,
        uvIndex: 2,
        daylight: true,
        windSpeedKph: 10,
        windGustKph: 15,
        windDirectionDeg: 180,
        ...overrides,
      },
    ],
  };
}

describe('WeatherImpactDeriver', () => {
  const deriver = new WeatherImpactDeriver();
  const now = new Date('2026-08-15T06:05:00.000Z');

  it('derives heat, rain, wind, and UV into categorical values only', () => {
    const impact = deriver.derive({
      window: windowWith({
        conditionCode: 'Thunderstorms',
        precipitationChance: 0.7,
        temperatureApparentC: 33,
        uvIndex: 7,
        windGustKph: 48,
      }),
      location,
      now,
      expectedHourCount: 1,
    });

    expect(impact).toMatchObject({
      status: 'available',
      conditionFamily: 'STORM',
      thermalDirection: 'HEAT',
      thermalImpact: 'HIGH',
      precipitationRisk: 'HIGH',
      windImpact: 'HIGH',
      uvRisk: 'HIGH',
      overallImpact: 'HIGH',
      confidence: 'HIGH',
    });
    expect(JSON.stringify(impact)).not.toMatch(
      /temperature|humidity|windSpeed|latitude|longitude|precipitationChance/i,
    );
  });

  it.each([
    [-11, 'COLD', 'EXTREME'],
    [-1, 'COLD', 'HIGH'],
    [2, 'COLD', 'MODERATE'],
    [20, 'NEUTRAL', 'LOW'],
    [29, 'HEAT', 'MODERATE'],
    [34, 'HEAT', 'HIGH'],
    [39, 'HEAT', 'EXTREME'],
  ])('classifies apparent temperature %s', (value, direction, level) => {
    const impact = deriver.derive({
      window: windowWith({ temperatureApparentC: value }),
      location,
      now,
      expectedHourCount: 1,
    });
    expect(impact).toMatchObject({
      status: 'available',
      thermalDirection: direction,
      thermalImpact: level,
    });
  });

  it('returns unavailable when no usable samples exist', () => {
    expect(
      deriver.derive({
        window: { current: null, hours: [], expiresAt: null },
        location,
        now,
        expectedHourCount: 1,
      }),
    ).toEqual({ status: 'unavailable' });
  });

  it('derives tiered confidence by source, age, and accuracy and expires after 7 days', () => {
    const deriveWith = (overrides: Partial<TodayWeatherLocation>) =>
      deriver.derive({
        window: windowWith({}),
        location: { ...location, ...overrides },
        now,
        expectedHourCount: 1,
      });

    // CLIENT <= 6h with accuracy <= 2000m -> HIGH
    expect(
      deriveWith({
        source: 'CLIENT',
        accuracyMeters: 2_000,
        capturedAt: new Date(now.getTime() - 5 * 3_600_000).toISOString(),
      }),
    ).toMatchObject({ status: 'available', confidence: 'HIGH' });

    // CLIENT <= 6h with accuracy > 2000m or missing -> MEDIUM
    expect(
      deriveWith({
        source: 'CLIENT',
        accuracyMeters: 5_000,
        capturedAt: new Date(now.getTime() - 2 * 3_600_000).toISOString(),
      }),
    ).toMatchObject({ status: 'available', confidence: 'MEDIUM' });
    expect(
      deriveWith({
        source: 'CLIENT',
        accuracyMeters: null,
        capturedAt: new Date(now.getTime() - 2 * 3_600_000).toISOString(),
      }),
    ).toMatchObject({ status: 'available', confidence: 'MEDIUM' });

    // CLIENT 12h or ACTIVITY <= 24h -> MEDIUM
    expect(
      deriveWith({
        source: 'CLIENT',
        accuracyMeters: 300,
        capturedAt: new Date(now.getTime() - 12 * 3_600_000).toISOString(),
      }),
    ).toMatchObject({ status: 'available', confidence: 'MEDIUM' });
    expect(
      deriveWith({
        source: 'ACTIVITY',
        accuracyMeters: null,
        capturedAt: new Date(now.getTime() - 2 * 3_600_000).toISOString(),
      }),
    ).toMatchObject({ status: 'available', confidence: 'MEDIUM' });

    // 24h < age <= 7d -> LOW
    expect(
      deriveWith({
        source: 'ACTIVITY',
        accuracyMeters: null,
        capturedAt: new Date(now.getTime() - 48 * 3_600_000).toISOString(),
      }),
    ).toMatchObject({ status: 'available', confidence: 'LOW' });
    expect(
      deriveWith({
        source: 'CLIENT',
        accuracyMeters: 200,
        capturedAt: new Date(now.getTime() - 7 * 86_400_000).toISOString(),
      }),
    ).toMatchObject({ status: 'available', confidence: 'LOW' });

    // age > 7d -> unavailable
    expect(
      deriveWith({
        source: 'ACTIVITY',
        accuracyMeters: null,
        capturedAt: new Date(
          now.getTime() - 7 * 86_400_000 - 1_000,
        ).toISOString(),
      }),
    ).toEqual({ status: 'unavailable' });
  });
});

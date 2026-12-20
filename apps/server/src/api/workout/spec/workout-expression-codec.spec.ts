import { describe, expect, it } from '@jest/globals';
import {
  averageExpressionSpeedAsKmh,
  canonicalizeSpeedTargetValues,
  convertExpressionSpeedToKmh,
  expressionSpeedUnitToToken,
  getExpressionSpeedUnitForSport,
  isRelativePercentSpeedUnit,
  isSwimExpressionSport,
  normalizeExpressionSpeedUnit,
  parseTargetValueWithUnit,
} from '../workout-expression-codec';

describe('workout expression speed units', () => {
  it('treats swim sport names case-insensitively', () => {
    expect(isSwimExpressionSport('SWIM')).toBe(true);
    expect(isSwimExpressionSport('swim')).toBe(true);
    expect(isSwimExpressionSport('RUN')).toBe(false);
    expect(isSwimExpressionSport(null)).toBe(false);
  });

  it('identifies relative percent speed units cleanly', () => {
    expect(isRelativePercentSpeedUnit('%')).toBe(true);
    expect(isRelativePercentSpeedUnit(' % ')).toBe(true);
    expect(isRelativePercentSpeedUnit('PERCENT')).toBe(true);
    expect(isRelativePercentSpeedUnit('percent')).toBe(true);
    expect(isRelativePercentSpeedUnit('sec/km')).toBe(false);
    expect(isRelativePercentSpeedUnit('km/h')).toBe(false);
    expect(isRelativePercentSpeedUnit(undefined)).toBe(false);
    expect(isRelativePercentSpeedUnit(null)).toBe(false);
  });

  it('uses swim pace for swim and running pace for other sports', () => {
    expect(getExpressionSpeedUnitForSport('SWIM')).toBe('sec/100m');
    expect(getExpressionSpeedUnitForSport('RUN')).toBe('sec/km');
    expect(getExpressionSpeedUnitForSport('CYCLING')).toBe('sec/km');
    expect(getExpressionSpeedUnitForSport(undefined)).toBe('sec/km');
  });

  it('normalizes explicit aliases before falling back to the sport default', () => {
    expect(normalizeExpressionSpeedUnit('s/100m', 'RUN')).toBe('sec/100m');
    expect(normalizeExpressionSpeedUnit('s/km', 'SWIM')).toBe('sec/km');
    expect(normalizeExpressionSpeedUnit(undefined, 'SWIM')).toBe('sec/100m');
    expect(normalizeExpressionSpeedUnit('mph', 'RUN')).toBe('sec/km');
  });

  it('serializes speed units to expression tokens', () => {
    expect(expressionSpeedUnitToToken('sec/100m')).toBe('s/100m');
    expect(expressionSpeedUnitToToken('sec/km')).toBe('s/km');
    expect(expressionSpeedUnitToToken('km/h')).toBe('km/h');
    expect(expressionSpeedUnitToToken(undefined)).toBe('km/h');
  });
});

describe('workout expression speed conversion', () => {
  it('converts pace units to km/h', () => {
    expect(convertExpressionSpeedToKmh(300, 'sec/km')).toBe(12);
    expect(convertExpressionSpeedToKmh(120, 'sec/100m')).toBe(3);
    expect(convertExpressionSpeedToKmh(32, 'km/h')).toBe(32);
  });

  it('rejects non-positive or non-finite speed values', () => {
    expect(convertExpressionSpeedToKmh(0, 'km/h')).toBeUndefined();
    expect(convertExpressionSpeedToKmh(-1, 'sec/km')).toBeUndefined();
    expect(convertExpressionSpeedToKmh(Number.POSITIVE_INFINITY, 'sec/100m'))
      .toBeUndefined();
  });

  it('averages valid low and high values after unit conversion', () => {
    expect(averageExpressionSpeedAsKmh(240, 300, 'sec/km')).toBe(13.5);
    expect(averageExpressionSpeedAsKmh(undefined, 120, 'sec/100m')).toBe(3);
    expect(averageExpressionSpeedAsKmh(undefined, undefined, 'km/h'))
      .toBeUndefined();
  });
});

describe('parseTargetValueWithUnit', () => {
  it('parses inline ranges with unit suffixes', () => {
    expect(parseTargetValueWithUnit('220-250W')).toEqual({
      low: 220,
      high: 250,
      unit: 'W',
      consumedUnitToken: false,
    });
  });

  it('parses explicit unit tokens and marks them as consumed', () => {
    expect(parseTargetValueWithUnit('85-95', 'rpm')).toEqual({
      low: 85,
      high: 95,
      unit: 'rpm',
      consumedUnitToken: true,
    });
  });

  it('parses a single numeric value without a unit', () => {
    expect(parseTargetValueWithUnit('150')).toEqual({
      low: 150,
      high: undefined,
      unit: undefined,
      consumedUnitToken: false,
    });
  });

  it('returns null for unsupported target value forms', () => {
    expect(parseTargetValueWithUnit('4:30')).toBeNull();
    expect(parseTargetValueWithUnit('fast', 'bpm')).toBeNull();
    expect(parseTargetValueWithUnit('120', 'mph')).toEqual({
      low: 120,
      high: undefined,
      unit: undefined,
      consumedUnitToken: false,
    });
  });

  it('WE06: parses inline and separated running cadence spm units', () => {
    expect(parseTargetValueWithUnit('175-185spm')).toEqual({
      low: 175,
      high: 185,
      unit: 'spm',
      consumedUnitToken: false,
    });
    expect(parseTargetValueWithUnit('175-185', 'spm')).toEqual({
      low: 175,
      high: 185,
      unit: 'spm',
      consumedUnitToken: true,
    });
  });
});

describe('WE02: canonicalizeSpeedTargetValues', () => {
  it('converts imperial pace and cycling speed to canonical metric seconds and flips speed bounds', () => {
    // 10:00/mi -> 372.8227 sec/km
    const run = canonicalizeSpeedTargetValues(
      { value: 600, valueHigh: 600, unit: 'sec/mi' },
      'RUN',
    );
    expect(run.unit).toBe('sec/km');
    expect(run.value).toBeCloseTo(372.8227, 2);
    expect(run.valueHigh).toBeCloseTo(372.8227, 2);

    // 1:45/100yd -> 114.8294 sec/100m
    const swim = canonicalizeSpeedTargetValues(
      { value: 105, valueHigh: 105, unit: 'sec/100yd' },
      'SWIM',
    );
    expect(swim.unit).toBe('sec/100m');
    expect(swim.value).toBeCloseTo(114.8294, 2);

    // 20 mph -> 111.8468 sec/km
    const bikeMph = canonicalizeSpeedTargetValues(
      { value: 20, valueHigh: 20, unit: 'mph' },
      'CYCLING',
    );
    expect(bikeMph.unit).toBe('sec/km');
    expect(bikeMph.value).toBeCloseTo(111.8468, 2);

    // 30 km/h -> 120 sec/km
    const bikeKmh = canonicalizeSpeedTargetValues(
      { value: 30, valueHigh: 30, unit: 'km/h' },
      'CYCLING',
    );
    expect(bikeKmh).toEqual({ value: 120, valueHigh: 120, unit: 'sec/km' });

    // Range 20-25 mph flips direction in pace seconds (faster 25 mph < slower 20 mph)
    const range = canonicalizeSpeedTargetValues(
      { value: 20, valueHigh: 25, unit: 'mph' },
      'CYCLING',
    );
    expect(range.value!).toBeCloseTo(89.4775, 2);
    expect(range.valueHigh!).toBeCloseTo(111.8468, 2);

    // Single-sided >20 mph becomes <111.8468 sec/km
    const fasterThan = canonicalizeSpeedTargetValues(
      { value: 20, unit: 'mph' },
      'CYCLING',
    );
    expect(fasterThan.value).toBeUndefined();
    expect(fasterThan.valueHigh!).toBeCloseTo(111.8468, 2);

    // Single-sided <25 mph becomes >89.4775 sec/km
    const slowerThan = canonicalizeSpeedTargetValues(
      { valueHigh: 25, unit: 'mph' },
      'CYCLING',
    );
    expect(slowerThan.value!).toBeCloseTo(89.4775, 2);
    expect(slowerThan.valueHigh).toBeUndefined();

    // Idempotent for already-canonical values
    expect(
      canonicalizeSpeedTargetValues(
        { value: 372.8227, valueHigh: 372.8227, unit: 'sec/km' },
        'RUN',
      ),
    ).toEqual({ value: 372.8227, valueHigh: 372.8227, unit: 'sec/km' });
  });
});

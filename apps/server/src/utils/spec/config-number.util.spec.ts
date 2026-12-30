import { describe, expect, it } from '@jest/globals';
import {
  isExplicitlyFalseEnvValue,
  isSelfHostModeEnabled,
  isSelfHostModeValue,
  MAX_SAFE_TIMEOUT_MS,
  parseBooleanEnv,
  parseBoundedFloatEnv,
  parseLocalStartHour,
  parseNonNegativeIntEnv,
  parsePositiveInt,
  parsePositiveIntEnv,
  parsePositiveMinutes,
  parsePositiveNumber,
} from '../config-number.util';

describe('config number util', () => {
  it('exposes the Node.js 32-bit safe timer ceiling', () => {
    expect(MAX_SAFE_TIMEOUT_MS).toBe(2_147_483_647);
  });

  it('parses positive numbers and falls back for non-positive or invalid values', () => {
    expect(parsePositiveNumber('12.5', 60)).toBe(12.5);
    expect(parsePositiveNumber(0, 60)).toBe(60);
    expect(parsePositiveNumber(-1, 60)).toBe(60);
    expect(parsePositiveNumber('not-a-number', 60)).toBe(60);
    expect(parsePositiveNumber('', 60)).toBe(60);
    expect(parsePositiveNumber('   ', 60)).toBe(60);
    expect(parsePositiveNumber('Infinity', 60)).toBe(60);
  });

  it('parses positive integers by flooring positive numeric values', () => {
    expect(parsePositiveInt('20', 10)).toBe(20);
    expect(parsePositiveInt('20.9', 10)).toBe(20);
    expect(parsePositiveInt('0.9', 10)).toBe(10);
    expect(parsePositiveInt(undefined, 10)).toBe(10);
  });

  it('keeps minute values as positive numbers', () => {
    expect(parsePositiveMinutes('2.5', 60)).toBe(2.5);
    expect(parsePositiveMinutes('', 60)).toBe(60);
  });

  it('parses local start hours in the inclusive 0-23 range and rejects blank strings', () => {
    expect(parseLocalStartHour('0', 2)).toBe(0);
    expect(parseLocalStartHour(' 5 ', 2)).toBe(5);
    expect(parseLocalStartHour(23, 2)).toBe(23);
    expect(parseLocalStartHour(24, 2)).toBe(2);
    expect(parseLocalStartHour('2.5', 2)).toBe(2);
    expect(parseLocalStartHour('', 2)).toBe(2);
    expect(parseLocalStartHour('   ', 2)).toBe(2);
    expect(parseLocalStartHour(undefined, 2)).toBe(2);
    expect(parseLocalStartHour('-1', 2)).toBe(2);
    expect(parseLocalStartHour('10abc', 2)).toBe(2);
  });

  describe('parsePositiveIntEnv', () => {
    it('accepts strict positive decimal integers and trims surrounding whitespace', () => {
      expect(parsePositiveIntEnv('42', 10)).toBe(42);
      expect(parsePositiveIntEnv('  3000  ', 10)).toBe(3000);
      expect(parsePositiveIntEnv(128, 10)).toBe(128);
      expect(parsePositiveIntEnv('2147483647', 10)).toBe(MAX_SAFE_TIMEOUT_MS);
    });

    it('falls back on blank, zero, negative, non-integer, trailing garbage, or overflow values', () => {
      for (const invalid of [
        undefined,
        null,
        '',
        '   ',
        '0',
        0,
        '-1',
        -5,
        '12.5',
        12.5,
        '1e5',
        '3000abc',
        '0x10',
        '+10',
        'NaN',
        'Infinity',
        '-Infinity',
        '2147483648',
        '999999999999999999999',
        Number.NaN,
        Number.POSITIVE_INFINITY,
      ]) {
        expect(parsePositiveIntEnv(invalid, 77)).toBe(77);
      }
    });

    it('supports fallback and clamp out-of-range modes', () => {
      expect(parsePositiveIntEnv('70000', 3000, { min: 1, max: 65_535 })).toBe(
        3000,
      );
      expect(
        parsePositiveIntEnv('500', 1000, {
          min: 60_000,
          outOfRange: 'fallback',
        }),
      ).toBe(1000);
      expect(
        parsePositiveIntEnv('100', 2_000, {
          min: 500,
          max: 30_000,
          outOfRange: 'clamp',
        }),
      ).toBe(500);
      expect(
        parsePositiveIntEnv('60000', 2_000, {
          min: 500,
          max: 30_000,
          outOfRange: 'clamp',
        }),
      ).toBe(30_000);
      expect(
        parsePositiveIntEnv('0', 2_000, {
          min: 500,
          max: 30_000,
          outOfRange: 'clamp',
        }),
      ).toBe(2_000);
      expect(
        parsePositiveIntEnv('', 2_000, {
          min: 500,
          max: 30_000,
          outOfRange: 'clamp',
        }),
      ).toBe(2_000);
    });
  });

  describe('parseNonNegativeIntEnv', () => {
    it('accepts zero while rejecting blank and invalid inputs', () => {
      expect(parseNonNegativeIntEnv('0', 60)).toBe(0);
      expect(parseNonNegativeIntEnv('  0  ', 60)).toBe(0);
      expect(parseNonNegativeIntEnv(0, 60)).toBe(0);
      expect(parseNonNegativeIntEnv('120', 60)).toBe(120);
      for (const invalid of [
        undefined,
        null,
        '',
        '   ',
        '-1',
        -1,
        '0.5',
        '0abc',
        'Infinity',
        'NaN',
        '2147483648',
      ]) {
        expect(parseNonNegativeIntEnv(invalid, 60)).toBe(60);
      }
    });

    it('supports bounded fallback and clamp modes', () => {
      expect(parseNonNegativeIntEnv('150', 5, { min: 0, max: 100 })).toBe(5);
      expect(
        parseNonNegativeIntEnv('150', 5, {
          min: 0,
          max: 100,
          outOfRange: 'clamp',
        }),
      ).toBe(100);
    });
  });

  describe('parseBoundedFloatEnv', () => {
    it('parses finite decimals and rejects blank, non-finite, or trailing garbage', () => {
      expect(parseBoundedFloatEnv('0.82', 0.8, { min: 0.5, max: 0.97 })).toBe(
        0.82,
      );
      expect(parseBoundedFloatEnv('  .75 ', 0.8, { min: 0.5, max: 0.97 })).toBe(
        0.75,
      );
      expect(parseBoundedFloatEnv(0.9, 0.8, { min: 0.5, max: 0.97 })).toBe(0.9);
      for (const invalid of [
        undefined,
        null,
        '',
        '   ',
        'abc',
        '0.8abc',
        'Infinity',
        '-Infinity',
        'NaN',
        '1e-1',
        Number.NaN,
        Number.POSITIVE_INFINITY,
      ]) {
        expect(
          parseBoundedFloatEnv(invalid, 0.82, { min: 0.5, max: 0.97 }),
        ).toBe(0.82);
      }
    });

    it('supports fallback and clamp out-of-range modes', () => {
      expect(parseBoundedFloatEnv('0.2', 0.82, { min: 0.5, max: 0.97 })).toBe(
        0.82,
      );
      expect(
        parseBoundedFloatEnv('0.2', 0.82, {
          min: 0.5,
          max: 0.97,
          outOfRange: 'clamp',
        }),
      ).toBe(0.5);
      expect(
        parseBoundedFloatEnv('1.5', 0.82, {
          min: 0.5,
          max: 0.97,
          outOfRange: 'clamp',
        }),
      ).toBe(0.97);
    });
  });

  describe('parseBooleanEnv and self-host mode helpers', () => {
    it('parses explicit boolean literals and falls back otherwise', () => {
      for (const truthy of ['true', 'TRUE', ' 1 ', 'yes', 'Yes', 'on', true]) {
        expect(parseBooleanEnv(truthy, false)).toBe(true);
      }
      for (const falsy of ['false', 'FALSE', ' 0 ', 'no', 'No', 'off', false]) {
        expect(parseBooleanEnv(falsy, true)).toBe(false);
      }
      for (const unknown of [undefined, null, '', '   ', 'maybe', '2']) {
        expect(parseBooleanEnv(unknown, true)).toBe(true);
        expect(parseBooleanEnv(unknown, false)).toBe(false);
      }
    });

    it('identifies explicitly false env values', () => {
      expect(isExplicitlyFalseEnvValue('false')).toBe(true);
      expect(isExplicitlyFalseEnvValue('FALSE')).toBe(true);
      expect(isExplicitlyFalseEnvValue(' 0 ')).toBe(true);
      expect(isExplicitlyFalseEnvValue('off')).toBe(true);
      expect(isExplicitlyFalseEnvValue('no')).toBe(true);
      expect(isExplicitlyFalseEnvValue('')).toBe(false);
      expect(isExplicitlyFalseEnvValue('core-local')).toBe(false);
    });

    it('enables self-host only for explicit truthy or named modes and rejects false/0/off/no/blank', () => {
      for (const enabledVal of [
        'core-local',
        'CORE-LOCAL',
        'connected',
        'extended',
        'true',
        'TRUE',
        '1',
        'yes',
        'on',
      ]) {
        expect(isSelfHostModeValue(enabledVal)).toBe(true);
        expect(isSelfHostModeEnabled({ SELF_HOST_MODE: enabledVal })).toBe(
          true,
        );
      }
      for (const disabledVal of [
        undefined,
        '',
        '   ',
        'false',
        'FALSE',
        '0',
        ' 0 ',
        'off',
        'OFF',
        'no',
        'NO',
        'invalid-value',
      ]) {
        expect(isSelfHostModeValue(disabledVal)).toBe(false);
        expect(isSelfHostModeEnabled({ SELF_HOST_MODE: disabledVal })).toBe(
          false,
        );
      }
      expect(isSelfHostModeEnabled({ DEPLOYMENT_MODE: 'self-host' })).toBe(
        true,
      );
      expect(
        isSelfHostModeEnabled({
          DEPLOYMENT_MODE: 'cloud',
          SELF_HOST_MODE: 'false',
        }),
      ).toBe(false);
      expect(
        isSelfHostModeEnabled({
          DEPLOYMENT_MODE: 'cloud',
          SELF_HOST_MODE: '0',
        }),
      ).toBe(false);
      expect(
        isSelfHostModeEnabled({
          DEPLOYMENT_MODE: 'cloud',
        }),
      ).toBe(false);
      expect(
        isSelfHostModeEnabled({
          DEPLOYMENT_MODE: 'cloud',
          SELF_HOST_MODE: 'core-local',
        }),
      ).toBe(false);
    });
  });
});

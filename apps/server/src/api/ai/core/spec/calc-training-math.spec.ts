import { describe, expect, it } from '@jest/globals';
import {
  COACH_TOOL_DEFINITIONS,
  scopeToolsByActiveSkill,
} from '../tool.registry';
import { validateAiToolInput, type AiToolContext } from '../tool.types';
import {
  parseStrictDurationSeconds,
  parseStrictPaceText,
} from '../pace-zone-formatting';
import {
  calcTrainingMathTool,
  computeTrainingMath,
} from '../tools/calcTrainingMath.tool';

function createCtx(
  unitSystem: 'METRIC' | 'IMPERIAL' = 'METRIC',
): AiToolContext {
  return {
    session: { user: { id: 'athlete-math-1' } },
    userService: {
      getUnitSystem: async () => unitSystem,
    },
  } as unknown as AiToolContext;
}

describe('calc.training_math deterministic read-only tool (D-P0-3)', () => {
  it('is registered as a globally available read-only tool with zero VDOT leakage in schema or description', () => {
    const registered = COACH_TOOL_DEFINITIONS.find(
      (tool) => tool.name === 'calc.training_math',
    );
    expect(registered).toBeDefined();
    expect(registered?.isReadOnly).toBe(true);
    expect(registered?.kind).toBe('read');

    const scoped = scopeToolsByActiveSkill(COACH_TOOL_DEFINITIONS.slice(), {
      name: 'plan-builder',
      description: 'plan-builder',
      whenToUse: 'plan-builder',
      prompt: 'plan-builder',
      suggestedTools: [],
      activatedBy: 'test',
    });
    expect(scoped.map((t) => t.name)).toContain('calc.training_math');

    const serializedDef = JSON.stringify({
      name: calcTrainingMathTool.name,
      description: calcTrainingMathTool.description,
      searchHint: calcTrainingMathTool.searchHint,
      parameters: calcTrainingMathTool.parameters,
    });
    expect(serializedDef).not.toMatch(/vdot/i);
  });

  describe('mode: pace_speed', () => {
    it('converts paceText, speedMps, speedKmh, speedMph, and distance+time deterministically', async () => {
      const fromPace = await calcTrainingMathTool.execute(createCtx(), {
        mode: 'pace_speed',
        paceText: '5:00/km',
      });
      expect(fromPace.mode).toBe('pace_speed');
      if (fromPace.mode !== 'pace_speed') return;
      expect(fromPace.speedMps).toBeCloseTo(3.3333, 3);
      expect(fromPace.speedKmh).toBeCloseTo(12.0, 1);
      expect(fromPace.speedMph).toBeCloseTo(7.46, 1);
      expect(fromPace.pacePerKm).toBe('5:00/km');
      expect(fromPace.pacePerMi).toBe('8:03/mi');
      expect(fromPace.splits.find((s) => s.label === '10K')?.displayTime).toBe(
        '50:00',
      );
      expect(fromPace.splits.find((s) => s.label === 'FM')?.displayTime).toBe(
        '3:30:59',
      );

      const fromDistTime = computeTrainingMath({
        mode: 'pace_speed',
        distanceMeters: 10_000,
        timeText: '50:00',
        splitDistancesMeters: [1000, 5000],
      });
      expect(fromDistTime.mode).toBe('pace_speed');
      if (fromDistTime.mode !== 'pace_speed') return;
      expect(fromDistTime.pacePerKm).toBe('5:00/km');
      expect(fromDistTime.splits).toEqual([
        {
          label: '1K',
          distanceMeters: 1000,
          timeSeconds: 300,
          displayTime: '5:00',
        },
        {
          label: '5K',
          distanceMeters: 5000,
          timeSeconds: 1500,
          displayTime: '25:00',
        },
      ]);

      const swim = computeTrainingMath({
        mode: 'pace_speed',
        sportType: 'SWIM',
        paceText: '1:40/100m',
      });
      expect(swim.mode).toBe('pace_speed');
      if (swim.mode !== 'pace_speed') return;
      expect(swim.speedMps).toBeCloseTo(1.0, 4);
      expect(swim.pacePer100m).toBe('1:40/100m');
      expect(swim.pacePer100yd).toBe('1:31/100yd');
      expect(swim.splits.find((s) => s.label === '1500m')?.displayTime).toBe(
        '25:00',
      );
    });

    it('computes treadmill incline flat-equivalent speed/pace when inclinePercent is given', () => {
      const out = computeTrainingMath({
        mode: 'pace_speed',
        speedKmh: 10,
        inclinePercent: 4,
      });
      expect(out.mode).toBe('pace_speed');
      if (out.mode !== 'pace_speed') return;
      expect(out.treadmillEquivalent).toBeDefined();
      expect(out.treadmillEquivalent!.flatEquivalentSpeedKmh).toBeGreaterThan(
        10,
      );
      expect(out.treadmillEquivalent!.flatEquivalentPacePerKm).toMatch(
        /^\d+:\d{2}\/km$/,
      );
    });

    it.each([
      {
        label: 'invalid seconds 5:75/km',
        input: { mode: 'pace_speed', paceText: '5:75/km' },
      },
      {
        label: 'invalid seconds 4:60/km',
        input: { mode: 'pace_speed', paceText: '4:60/km' },
      },
      {
        label: 'zero pace 0:00/km',
        input: { mode: 'pace_speed', paceText: '0:00/km' },
      },
      {
        label: 'invalid timeText 1:65:00',
        input: {
          mode: 'pace_speed',
          distanceMeters: 10_000,
          timeText: '1:65:00',
        },
      },
      {
        label: 'invalid timeText 1:30:75',
        input: {
          mode: 'pace_speed',
          distanceMeters: 10_000,
          timeText: '1:30:75',
        },
      },
      { label: 'zero speedMps', input: { mode: 'pace_speed', speedMps: 0 } },
      {
        label: 'negative speedKmh',
        input: { mode: 'pace_speed', speedKmh: -10 },
      },
      {
        label: 'NaN speedMps',
        input: { mode: 'pace_speed', speedMps: Number.NaN },
      },
      {
        label: 'Infinity speedMph',
        input: { mode: 'pace_speed', speedMph: Number.POSITIVE_INFINITY },
      },
      { label: 'missing speed input', input: { mode: 'pace_speed' } },
      {
        label: 'mutually exclusive inputs',
        input: { mode: 'pace_speed', speedMps: 3.5, paceText: '4:45/km' },
      },
      {
        label: 'speed below bounds',
        input: { mode: 'pace_speed', speedMps: 0.05 },
      },
      {
        label: 'speed above bounds',
        input: { mode: 'pace_speed', speedMps: 50 },
      },
      {
        label: 'inclinePercent with CYCLING (RUN only)',
        input: {
          mode: 'pace_speed',
          sportType: 'CYCLING',
          speedKmh: 32,
          inclinePercent: 5,
        },
      },
      {
        label: 'inclinePercent with SWIM (RUN only)',
        input: {
          mode: 'pace_speed',
          sportType: 'SWIM',
          paceText: '1:40/100m',
          inclinePercent: 2,
        },
      },
    ])('deterministically rejects $label', async ({ input }) => {
      await expect(
        validateAiToolInput(calcTrainingMathTool, createCtx(), input as never),
      ).resolves.toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    });

    it('PR R1 P1-1: rejects pathological whitespace strings in linear time (<20ms, zero ReDoS) and enforces schema maxLength=64', () => {
      const evilPace = '4:40' + ' '.repeat(30_000) + '!';
      const startPace = performance.now();
      expect(parseStrictPaceText(evilPace)).toBeNull();
      expect(performance.now() - startPace).toBeLessThan(20);

      const evilDuration = '50:00' + ' '.repeat(30_000) + '!';
      const startDur = performance.now();
      expect(parseStrictDurationSeconds(evilDuration)).toBeNull();
      expect(performance.now() - startDur).toBeLessThan(20);

      // Valid min/km with spaces still parses cleanly within length cap
      expect(parseStrictPaceText('4:40 min / km')).toMatchObject({
        unit: 'km',
        paceSeconds: 280,
      });

      const props = (
        calcTrainingMathTool.parameters as {
          properties: Record<string, { maxLength?: number }>;
        }
      ).properties;
      expect(props.paceText.maxLength).toBe(64);
      expect(props.timeText.maxLength).toBe(64);
    });
  });

  describe('mode: race_equivalents', () => {
    it('prevents 50m 10K -> 3h FM hallucination with consistent aerobic + Riegel predictions and zero VDOT string', async () => {
      const ctx = createCtx('METRIC');
      const input = {
        mode: 'race_equivalents' as const,
        racePreset: '10K' as const,
        timeText: '50:00',
      };
      await expect(
        validateAiToolInput(calcTrainingMathTool, ctx, input),
      ).resolves.toEqual({ ok: true });

      const out = await calcTrainingMathTool.execute(ctx, input);
      expect(out.mode).toBe('race_equivalents');
      if (out.mode !== 'race_equivalents') return;

      expect(out.fitnessIndex).toBeGreaterThanOrEqual(38);
      expect(out.fitnessIndex).toBeLessThanOrEqual(42);
      // 50-minute 10K corresponds to ~1:50 HM and ~3:49 FM — NEVER ~3:00 FM
      expect(out.predictions.HM.timeSeconds).toBeGreaterThan(105 * 60);
      expect(out.predictions.HM.timeSeconds).toBeLessThan(116 * 60);
      expect(out.predictions.FM.timeSeconds).toBeGreaterThan(220 * 60);
      expect(out.predictions.FM.timeSeconds).toBeLessThan(240 * 60);
      expect(out.riegelPredictions.FM.timeSeconds).toBeGreaterThan(220 * 60);
      expect(out.riegelPredictions.FM.timeSeconds).toBeLessThan(240 * 60);
      expect(out.trainingPaces).toHaveLength(5);
      expect(out.caveats.length).toBeGreaterThanOrEqual(2);
      expect(JSON.stringify(out)).not.toMatch(/vdot/i);
    });

    it.each([
      {
        label: 'superhuman 10K in 10:00 (index > 85)',
        input: {
          mode: 'race_equivalents',
          racePreset: '10K',
          timeText: '10:00',
        },
      },
      {
        label: 'below model range 10K in 4:00:00 (index < 20)',
        input: {
          mode: 'race_equivalents',
          racePreset: '10K',
          timeText: '4:00:00',
        },
      },
      {
        label: 'malformed timeText 50:75',
        input: {
          mode: 'race_equivalents',
          racePreset: '10K',
          timeText: '50:75',
        },
      },
      {
        label: 'zero timeSeconds',
        input: { mode: 'race_equivalents', racePreset: '10K', timeSeconds: 0 },
      },
      {
        label: 'negative distanceMeters',
        input: {
          mode: 'race_equivalents',
          distanceMeters: -5000,
          timeSeconds: 1500,
        },
      },
      {
        label: 'NaN timeSeconds',
        input: {
          mode: 'race_equivalents',
          racePreset: '5K',
          timeSeconds: Number.NaN,
        },
      },
      {
        label: 'non-RUN sport CYCLING',
        input: {
          mode: 'race_equivalents',
          sportType: 'CYCLING',
          racePreset: '10K',
          timeText: '50:00',
        },
      },
      {
        label: 'conflicting distanceMeters and racePreset',
        input: {
          mode: 'race_equivalents',
          distanceMeters: 5000,
          racePreset: '5K',
          timeText: '22:00',
        },
      },
      {
        label: 'extreme distance 200km',
        input: {
          mode: 'race_equivalents',
          distanceMeters: 200_000,
          timeSeconds: 60_000,
        },
      },
    ])('deterministically rejects $label', async ({ input }) => {
      await expect(
        validateAiToolInput(calcTrainingMathTool, createCtx(), input as never),
      ).resolves.toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    });
  });
});

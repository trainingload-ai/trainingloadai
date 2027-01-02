import {
  aiToolError,
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import type { UnifiedActivityAnalysisInput } from '../../dto/ai.type';
import {
  COACH_ACTIVITY_SECTIONS,
  readCoachActivityFocus,
  type CoachActivityFocus,
  type CoachActivitySection,
} from '@shared/ai-coach-schema';
import {
  classifyActivityTimeOfDay,
  weekdayFromYmd,
} from '@/timezone/activity-temporal.util';
import {
  buildCompactEpistemicHeader,
  formatCompactAnchorString,
} from '../epistemic-header';

type Input = {
  hashId: string;
  section?: CoachActivitySection;
  focus?: CoachActivityFocus;
};

export const activityByHashIdTool: AiToolDef<
  Input,
  UnifiedActivityAnalysisInput
> = buildAiTool({
  name: 'activity.byHashId',
  description:
    'Fetch an already-processed single activity summary by hashId (includes metrics, power.pw_hr / paHr aerobic decoupling %, zones, load, activity-time user_baseline, and current_account_baseline with recalculated IF when FTP/TP/LTHR drifted >=5%). No extra metric.current or profile.zone_ranges call is needed to judge intensity against the athlete’s current baseline.',
  cost: 'low',
  searchHint: 'specific workout details',
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['hashId'],
    properties: {
      hashId: { type: 'string', description: 'Activity hash id' },
      section: {
        type: 'string',
        enum: [...COACH_ACTIVITY_SECTIONS],
        description:
          'Attach a clickable detail card when opening a known activity.',
      },
      focus: {
        type: 'object',
        additionalProperties: false,
        description:
          'An explicitly requested lap number or length from the finish. Use with timeline. Supply exactly one; the client resolves it using recorded laps or distance.',
        properties: {
          lap: { type: 'integer', minimum: 1 },
          lastMeters: { type: 'number', exclusiveMinimum: 0 },
        },
      },
    },
  },
  validateInput: async (ctx, input) => {
    if (!String(input?.hashId ?? '').trim())
      return aiToolError(
        ctx.i18n.t('common.error.missing_activity_id') || 'Missing activity id',
        'INVALID_INPUT',
      );
    if (
      input.focus &&
      (input.section !== 'timeline' || !readCoachActivityFocus(input.focus))
    ) {
      return aiToolError(
        'Use either a lap or a positive lastMeters range with the timeline',
        'INVALID_INPUT',
      );
    }
    return { ok: true };
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  summarizeForModel: ({ output }) => {
    const localDate =
      output.temporal_context?.activity_local_date ??
      (typeof output.start_time === 'string' &&
      /^\d{4}-\d{2}-\d{2}/.test(output.start_time)
        ? output.start_time.slice(0, 10)
        : undefined);
    const localTime =
      output.temporal_context?.activity_local_time ??
      (typeof output.start_time === 'string' &&
      /^\d{4}-\d{2}-\d{2}\s+(\d{2}:\d{2})/.test(output.start_time)
        ? output.start_time.slice(11, 16)
        : undefined);
    const localHour =
      localTime && /^\d{2}:\d{2}$/.test(localTime)
        ? Number(localTime.slice(0, 2))
        : null;
    const localTimeOfDay =
      output.temporal_context?.activity_time_of_day ??
      (localHour != null && Number.isFinite(localHour)
        ? classifyActivityTimeOfDay(localHour)
        : undefined);
    const dayOfWeek =
      output.temporal_context?.activity_day_of_week ??
      (localDate ? weekdayFromYmd(localDate) : undefined);
    const timezone = output.temporal_context?.activity_timezone;
    const baseline = output.user_baseline as
      | {
          ftp?: number | null;
          lthr?: number | null;
          max_hr?: number | null;
          current_account_baseline?: {
            ftp?: number | null;
            lthr?: number | null;
            max_hr?: number | null;
            drifted_metrics?: string[];
          } | null;
        }
      | undefined;
    const anchorStr =
      typeof baseline?.ftp === 'number' && baseline.ftp > 0
        ? formatCompactAnchorString({
            metric: 'FTP',
            value: baseline.ftp,
            unit: 'W',
            source: 'SNAPSHOT',
          })
        : typeof baseline?.lthr === 'number' && baseline.lthr > 0
          ? formatCompactAnchorString({
              metric: 'LTHR',
              value: baseline.lthr,
              unit: 'bpm',
              source: 'SNAPSHOT',
            })
          : typeof baseline?.max_hr === 'number' && baseline.max_hr > 0
            ? formatCompactAnchorString({
                metric: 'MAX_HR',
                value: baseline.max_hr,
                unit: 'bpm',
                source: 'SNAPSHOT',
              })
            : undefined;
    const currentBaseline = baseline?.current_account_baseline;
    const driftedStr =
      currentBaseline &&
      typeof baseline?.ftp === 'number' &&
      typeof currentBaseline.ftp === 'number' &&
      currentBaseline.ftp > 0 &&
      Math.abs(currentBaseline.ftp - baseline.ftp) /
        Math.max(1, baseline.ftp) >=
        0.05
        ? formatCompactAnchorString({
            metric: 'FTP',
            value: currentBaseline.ftp,
            unit: 'W',
            source: 'CURRENT',
          })
        : currentBaseline &&
            typeof baseline?.lthr === 'number' &&
            typeof currentBaseline.lthr === 'number' &&
            currentBaseline.lthr > 0 &&
            Math.abs(currentBaseline.lthr - baseline.lthr) /
              Math.max(1, baseline.lthr) >=
              0.05
          ? formatCompactAnchorString({
              metric: 'LTHR',
              value: currentBaseline.lthr,
              unit: 'bpm',
              source: 'CURRENT',
            })
          : undefined;
    return {
      epistemic: buildCompactEpistemicHeader({
        tier: anchorStr ? 'DERIVED_FROM_ANCHOR' : 'FACT_DB',
        source: 'ACTIVITY_SNAPSHOT',
        basis: output.sportType,
        confidence: driftedStr ? 'MEDIUM' : 'HIGH',
        anchor: anchorStr,
        anchorDriftedTo: driftedStr,
      }),
      evidenceScope: {
        kind: 'single_activity_summary',
        segmentSpecific: false,
        matchedComparisonEstablished: false,
        limits: [
          'Whole-activity aggregates do not establish segment technique or a causal explanation.',
          'Quote pace.average_formatted verbatim for average pace; never hand-convert pace.average_sec_per_km. Zone boundaries are not average pace. Missing heart rate means unmeasured, never low heart rate or Z1. Explain load using activity_fatigue.source; PACE is pace-based (GOVSS for running), not TRIMP. Never attribute load differences to heart rate without measured heart rate.',
          'power.pw_hr (and hr.pwHr) is power-to-HR aerobic decoupling in percent (%), while power.coggan.ef is efficiency factor (W/bpm). When user_baseline.current_account_baseline is present, use it directly without redundant metric.current or profile.zone_ranges calls.',
          'Fitness change requires comparable repeated evidence, not just a faster outdoor session.',
        ],
      },
      sportType: output.sportType,
      ...(localDate ? { localDate } : {}),
      ...(dayOfWeek ? { dayOfWeek } : {}),
      ...(localTime ? { localTime } : {}),
      ...(localDate && localTime
        ? { localDateTime: `${localDate} ${localTime}` }
        : output.start_time
          ? { localDateTime: output.start_time }
          : {}),
      ...(localTimeOfDay ? { localTimeOfDay } : {}),
      ...(timezone ? { timezone } : {}),
      duration_min: output.duration_min,
      ...(output.session_rpe !== undefined
        ? { session_rpe: output.session_rpe }
        : {}),
      ...(output.fit_context ? { fit_context: output.fit_context } : {}),
      distance_km: output.distance_km,
      ascent_m: output.ascent_m,
      descent_m: output.descent_m,
      calories: output.calories,
      hr: {
        available: output.hr?.available,
        avg: output.hr?.avg,
        max: output.hr?.max,
        zone_type: output.hr?.zone_type,
        primary_zone: output.hr?.primary_zone,
        pwHr: output.power?.pw_hr ?? output.hr?.pwHr,
        paHr: output.hr?.paHr,
      },
      power: {
        avg: output.power?.avg,
        max: output.power?.max,
        pw_hr: output.power?.pw_hr ?? output.hr?.pwHr,
        zone_type: output.power?.zone_type,
        primary_zone: output.power?.primary_zone,
        coggan: output.power?.coggan,
        skiba: output.power?.skiba,
      },
      pace: output.pace,
      cadence: output.cadence,
      estimate: output.estimate,
      activity_fatigue: output.activity_fatigue,
      historical_load: output.historical_load,
      user_baseline: output.user_baseline,
    };
  },
  execute: async (ctx, input) =>
    await ctx.coachTools.activityByHashId(ctx, input),
});

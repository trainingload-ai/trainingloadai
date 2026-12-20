import { Inject, Injectable, Optional } from '@nestjs/common';
import type { PlanDeliverySnapshot } from '@/api/plan/application/plan-delivery-read.service';
import { mapIntervalsWorkout } from '@/api/intervals-icu/intervals-icu-workout-builder.mapper';
import type { PlanSyncProviderId } from '../plan-sync/plan-sync.contract';
import {
  WORKOUT_CONVERSION_EXTRA_COMPILERS,
  type WorkoutConversionExtraCompilersPort,
  type WorkoutConversionIssue,
  type WorkoutConversionResult,
} from '../ports/agent-capabilities-extensions.port';

// Describe only structured prescription values. Provider payloads, athlete
// notes, exercise descriptions and arbitrary mapper messages stay internal.
function difference(
  snapshot: PlanDeliverySnapshot,
  provider: PlanSyncProviderId,
  { code, path, severity }: WorkoutConversionIssue,
) {
  const { structure } = snapshot;
  let original: string | null = null;
  let converted: string | null = null;
  if (path === 'sportType') original = snapshot.sportType;
  if (provider === 'garmin' && code === 'SPORT_MAPPED_TO_GENERIC') {
    converted = 'GENERIC';
  }
  const normalizedPath = path
    .replace(/^structure\./, '')
    .replace(/\[(\d+)\]/g, '.$1');
  if (structure.kind === 'STRENGTH') {
    const [, exerciseIndex, , groupIndex] = normalizedPath.split('.');
    const exercise = structure.exercises[Number(exerciseIndex)];
    const group = exercise?.setGroups[Number(groupIndex)];
    if (code === 'EXERCISE_MAPPING_DEGRADED') {
      original = exercise?.name ?? null;
      converted = 'TOTAL_BODY';
    }
    if (code === 'EXERCISE_EQUIPMENT_DEGRADED') {
      original = exercise?.equipmentCode ?? null;
      converted = 'equipment omitted';
    }
    if (group) {
      const p = group.prescription;
      if (
        (code === 'REP_RANGE_DEGRADED' ||
          code === 'COROS_REP_RANGE_UNSUPPORTED') &&
        p.kind === 'REPS'
      ) {
        original = p.repsMin + (p.amrap ? '+' : '–' + p.repsMax) + ' reps';
        if (code === 'REP_RANGE_DEGRADED') {
          converted = p.repsMin + ' reps + range in text';
        }
      }
      if (code === 'EFFORT_TEXT_ONLY' && group.effort) {
        original = group.effort.kind + ' ' + group.effort.value;
        converted = original + ' (text only)';
      }
      if (code === 'COROS_STRENGTH_CUES_TEXT_ONLY') {
        const cues = [
          group.load.kind === 'BODYWEIGHT' ? 'bodyweight' : null,
          exercise?.equipmentCode ?? null,
          group.effort ? group.effort.kind + ' ' + group.effort.value : null,
        ].filter(Boolean);
        original = cues.length ? cues.join(', ') : null;
        converted = 'text only';
      }
      if (code === 'REST_ONLY_BETWEEN_SETS') {
        original = group.restSeconds + ' s';
        converted = 'no rest after final set';
      }
    }
  } else if (structure.kind === 'ENDURANCE') {
    const parts = normalizedPath.split('.');
    const block = structure.blocks[Number(parts[1])];
    const leaf =
      block?.type === 'repeat' ? block.children[Number(parts[3])] : block;
    const step = leaf
      ? leaf.steps[Number(parts[block?.type === 'repeat' ? 5 : 3])]
      : null;
    if (step) {
      const target = step.primaryTargetMeta;
      const rpe = target?.intensityIntent?.auxiliaryRpe;
      if (code.includes('EFFORT') || code.includes('RPE')) {
        original = rpe
          ? 'RPE ' + rpe.low + (rpe.high == null ? '' : '–' + rpe.high)
          : (target?.intensityIntent?.family ?? 'EFFORT_ONLY');
        converted = 'text cue only';
      } else if (code.includes('TARGET')) {
        const detail = path.endsWith('secondaryTarget')
          ? step.secondaryTarget
          : target;
        original = [
          detail?.kind,
          detail?.value,
          detail?.valueHigh,
          detail?.unit,
        ]
          .filter((v) => v != null)
          .join(' ');
      } else if (code.includes('SWIM') || code.includes('DURATION')) {
        original = step.durationMeta
          ? [
              step.durationMeta.value,
              step.durationMeta.unit ?? step.durationMeta.kind,
            ].join(' ')
          : step.duration + ' s';
      }
    }
  }
  return {
    code,
    path,
    severity,
    original,
    converted: severity === 'ERROR' ? 'unsupported' : converted,
  };
}

@Injectable()
export class PreviewConversion {
  constructor(
    @Optional()
    @Inject(WORKOUT_CONVERSION_EXTRA_COMPILERS)
    private readonly extraCompilers?: WorkoutConversionExtraCompilersPort,
  ) {}

  async assess(
    provider: PlanSyncProviderId,
    snapshot: PlanDeliverySnapshot,
    unitSystem: 'METRIC' | 'IMPERIAL',
  ) {
    const { status, issues } = await this.compile(
      provider,
      snapshot,
      unitSystem,
    );
    return {
      status,
      differences: issues.map((issue) => difference(snapshot, provider, issue)),
    };
  }

  private async compile(
    provider: PlanSyncProviderId,
    snapshot: PlanDeliverySnapshot,
    unitSystem: 'METRIC' | 'IMPERIAL',
  ): Promise<WorkoutConversionResult> {
    const options = {
      unitSystem,
      poolLength: snapshot.poolLength ?? undefined,
      poolLengthUnit: snapshot.poolLengthUnit ?? undefined,
    };
    if (provider === 'intervals_icu') {
      return mapIntervalsWorkout(snapshot, options);
    }
    const extra = await this.extraCompilers?.compile?.(
      provider,
      snapshot,
      unitSystem,
    );
    if (extra) {
      return extra;
    }
    return {
      status: 'UNSUPPORTED',
      issues: [
        {
          code: 'PROVIDER_UNAVAILABLE',
          path: 'provider',
          severity: 'ERROR',
        },
      ],
    };
  }
}

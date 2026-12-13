import { Injectable } from '@nestjs/common';
import type {
  EndurancePlanBlock,
  EnduranceWorkoutIrV1,
} from '../../../../../../packages/shared/endurance-workout-ir';
import type { EnduranceWorkoutSummary } from '../../../../../../packages/shared/workout-summary';
import { WorkoutService, type PlanBlock } from '../workout.service';
import type {
  WorkoutCodec,
  WorkoutCodecResolveOptions,
  WorkoutValidationIssue,
} from './workout-codec';

@Injectable()
export class EnduranceWorkoutCodec implements WorkoutCodec<EnduranceWorkoutIrV1> {
  readonly kind = 'ENDURANCE' as const;

  constructor(private readonly workoutService: WorkoutService) {}

  supportsVersion(version: number): boolean {
    return version === 1;
  }

  parseText(
    text: string,
    version: number,
    options?: WorkoutCodecResolveOptions,
  ): EnduranceWorkoutIrV1 {
    this.assertVersion(version);
    return {
      kind: 'ENDURANCE',
      version: 1,
      blocks: this.workoutService.parsePlanText(text, {
        sportType: options?.sportType as any,
      }),
    } as EnduranceWorkoutIrV1;
  }

  normalize(
    structure: EnduranceWorkoutIrV1,
    version: number,
    options?: WorkoutCodecResolveOptions,
  ): EnduranceWorkoutIrV1 {
    this.assertVersion(version);
    if (!Array.isArray(structure.blocks)) return structure;
    return {
      ...structure,
      blocks: this.workoutService.normalizeEnduranceBlocks(
        structure.blocks as PlanBlock[],
        { sportType: options?.sportType as any },
      ) as EndurancePlanBlock[],
    };
  }

  validate(
    structure: EnduranceWorkoutIrV1,
    version: number,
    options?: WorkoutCodecResolveOptions,
  ): WorkoutValidationIssue[] {
    if (!this.supportsVersion(version) || structure.version !== 1) {
      return [unsupportedVersion(version)];
    }
    if (!Array.isArray(structure.blocks) || structure.blocks.length === 0) {
      return [
        {
          code: 'MISSING_STEP',
          severity: 'ERROR',
          path: 'blocks',
          message: 'Endurance workout requires at least one step',
        },
      ];
    }
    const issues: WorkoutValidationIssue[] = [];
    const sport = options?.sportType
      ? String(options.sportType).toUpperCase()
      : null;
    if (sport && sport !== 'CYCLING') {
      const checkBlocks = (blocks: EndurancePlanBlock[], prefix: string) => {
        blocks.forEach((block, index) => {
          const path = `${prefix}.${index}`;
          if (block.type === 'repeat') {
            checkBlocks(block.children, `${path}.children`);
            return;
          }
          block.steps.forEach((step, stepIndex) => {
            if (step.secondaryTarget && step.secondaryTarget.kind !== 'NONE') {
              issues.push({
                code: 'SECONDARY_TARGET_UNSUPPORTED',
                severity: 'ERROR',
                path: `${path}.steps.${stepIndex}.secondaryTarget`,
                message: 'Secondary targets are only supported for CYCLING workouts',
              });
            }
          });
        });
      };
      checkBlocks(structure.blocks, 'blocks');
    }
    return issues;
  }

  stringify(
    structure: EnduranceWorkoutIrV1,
    version: number,
    options?: WorkoutCodecResolveOptions,
  ): string {
    this.assertVersion(version);
    return this.workoutService.stringifyPlan(structure.blocks as PlanBlock[], {
      sportType: options?.sportType as any,
    });
  }

  summarize(structure: EnduranceWorkoutIrV1): EnduranceWorkoutSummary {
    const visit = (
      blocks: EndurancePlanBlock[],
    ): {
      duration: number;
      steps: number;
      hard: boolean;
      unknownDuration: boolean;
    } => {
      const total = {
        duration: 0,
        steps: 0,
        hard: false,
        unknownDuration: false,
      };
      for (const block of blocks) {
        if (block.type === 'repeat') {
          const child = visit(block.children);
          const count = Math.max(0, Number(block.count ?? 0));
          if (block.until) {
            if (block.until.kind === 'TIME' && block.until.unit === 'SECONDS')
              total.duration += block.until.value;
            else total.unknownDuration = true;
          } else {
            total.duration += child.duration * count;
            total.unknownDuration ||= child.unknownDuration;
          }
          total.steps += child.steps * count;
          total.hard ||= child.hard;
          continue;
        }
        for (const step of block.steps) {
          total.steps += 1;
          if (step.durationMeta?.kind === 'TIME') {
            total.duration += Math.max(0, Number(step.duration ?? 0));
          } else total.unknownDuration = true;
          const zone = Number(step.primaryTargetMeta?.zoneIndex ?? 0);
          if (zone >= 4) total.hard = true;
        }
      }
      return total;
    };
    const value = visit(structure.blocks);
    return {
      kind: 'ENDURANCE',
      durationSeconds:
        !value.unknownDuration && value.duration > 0 ? value.duration : null,
      stepCount: value.steps,
      hardSession: value.hard,
    };
  }

  private assertVersion(version: number) {
    if (!this.supportsVersion(version)) {
      throw new Error(`Unsupported ENDURANCE DSL version: ${version}`);
    }
  }
}

function unsupportedVersion(version: number): WorkoutValidationIssue {
  return {
    code: 'UNSUPPORTED_VERSION',
    severity: 'ERROR',
    path: 'version',
    message: `Unsupported ENDURANCE DSL version: ${version}`,
  };
}

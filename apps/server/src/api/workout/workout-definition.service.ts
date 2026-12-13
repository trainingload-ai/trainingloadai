import { Injectable } from '@nestjs/common';
import type { WorkoutSummary } from '../../../../../packages/shared/workout-summary';
import type {
  WorkoutDefinitionInput,
  WorkoutStructure,
  WorkoutStructureKind,
} from '../../../../../packages/shared/workout-structure';
import { WorkoutCodecRegistry } from './workout-codec.registry';
import {
  WorkoutDefinitionValidationError,
  type WorkoutValidationIssue,
} from './codecs/workout-codec';

export type ResolvedWorkoutDefinition = {
  kind: WorkoutStructureKind;
  version: number;
  text: string;
  structure: WorkoutStructure;
  summary: WorkoutSummary;
  warnings: WorkoutValidationIssue[];
};

@Injectable()
export class WorkoutDefinitionService {
  constructor(private readonly registry: WorkoutCodecRegistry) {}

  resolve(
    input: WorkoutDefinitionInput,
    options: { tolerateStoredInvalid?: boolean; sportType?: string | null } = {},
  ): ResolvedWorkoutDefinition {
    const version = Number(input.version ?? 1);
    const codec = this.registry.get(input.kind, version);
    const codecOptions = options.sportType
      ? { sportType: options.sportType }
      : undefined;
    const parsedStructure =
      input.source === 'TEXT'
        ? codec.parseText(input.text, version, codecOptions)
        : input.structure;

    if (
      parsedStructure.kind !== input.kind ||
      parsedStructure.version !== version
    ) {
      throw new WorkoutDefinitionValidationError([
        {
          code: 'STRUCTURE_KIND_MISMATCH',
          severity: 'ERROR',
          path: 'structure.kind',
          message: `Expected ${input.kind} v${version} structure`,
        },
      ]);
    }

    const structure =
      codec.normalize?.(parsedStructure, version, codecOptions) ??
      parsedStructure;

    const issues = codec.validate(structure, version, codecOptions);
    const errors = issues.filter((item) => item.severity === 'ERROR');
    if (errors.length && !options.tolerateStoredInvalid) {
      throw new WorkoutDefinitionValidationError(errors);
    }
    return {
      kind: input.kind,
      version,
      text: codec.stringify(structure, version, codecOptions),
      structure,
      summary: codec.summarize(structure),
      warnings: options.tolerateStoredInvalid
        ? issues
        : issues.filter((item) => item.severity === 'WARNING'),
    };
  }
}

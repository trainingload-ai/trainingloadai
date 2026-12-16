import type { PlanDb } from '../persistence/plan-db';
import { Injectable, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { WorkoutStructure } from '../../../../../../packages/shared/workout-structure';
import { UserQueryService } from '../../user/user-query.service';
import { WorkoutService } from '../../workout/workout.service';
import { WorkoutDefinitionService } from '../../workout/workout-definition.service';
import { PlanWorkoutRepository } from '../persistence/plan-workout.repository';
import { WorkoutPersistenceService } from '../persistence/workout-persistence.service';
import { PlanWorkoutTargetResolver } from './plan-workout-target-resolver.service';

/** Immutable, provider-neutral input for a reviewed delivery. It grants no write permission. */
export type PlanDeliverySnapshot = {
  id: string;
  revision: number;
  status: string;
  name: string;
  description: string;
  sportType: string;
  sportDefinitionCode: string | null;
  scheduledDate: string | null;
  poolLength?: number | null;
  poolLengthUnit?: 'METER' | 'YARD' | null;
  structure: WorkoutStructure;
  /** Canonical athlete-facing prescription generated from the same resolved IR. */
  text?: string;
  checksum: string;
};

@Injectable()
export class PlanDeliveryReadService {
  constructor(
    private readonly workouts: PlanWorkoutRepository,
    private readonly targets: PlanWorkoutTargetResolver,
    private readonly endurance: WorkoutService,
    private readonly strength: WorkoutPersistenceService,
    private readonly definitions: WorkoutDefinitionService,
    @Optional() private readonly userQuery?: UserQueryService,
  ) {}

  async snapshot(
    userId: string,
    workoutId: string,
    tx?: PlanDb,
  ): Promise<PlanDeliverySnapshot | null> {
    const stored = await this.workouts.findFirst({
      where: {
        id: workoutId,
        userId,
        OR: [{ plan: null }, { plan: { status: { not: 'DRAFT' } } }],
      },
      include: {
        steps: {
          orderBy: { orderIndex: 'asc' },
        },
        strengthExercises: {
          orderBy: { orderIndex: 'asc' },
          include: { setGroups: { orderBy: { orderIndex: 'asc' } } },
        },
      },
    }, tx);
    if (!stored) return null;
    const row = await this.targets.resolveWorkout(userId, stored, tx);
    // The definition resolver below validates JSON-backed annotations after hydration.
    const flat = Array.isArray(row.steps) ? row.steps : [];
    if (flat.length > 10000) throw new Error('WORKOUT_DELIVERY_STEP_LIMIT');
    const nodes = new Map(
      flat.map((step) => [step.id, { ...step, children: [] as unknown[] }]),
    );
    const roots: unknown[] = [];
    for (const step of flat) {
      const node = nodes.get(step.id)!;
      if (!step.parentId) roots.push(node);
      else {
        const parent = nodes.get(step.parentId);
        if (!parent || parent.stepType !== 'REPEAT' || parent.parentId)
          throw new Error('WORKOUT_DELIVERY_STEP_PARENT_INVALID');
        if (step.stepType === 'REPEAT')
          throw new Error('WORKOUT_DELIVERY_NESTED_REPEAT_UNSUPPORTED');
        parent.children.push(node);
      }
    }
    const persistedSteps: unknown = roots;
    const structure: WorkoutStructure =
      row.structureKind === 'STRENGTH'
        ? this.strength.buildStrengthStructure(row.strengthExercises, {
            durationSeconds: row.plannedDurationSeconds,
            plannedSessionRpe: row.plannedSessionRpe,
          })
        : row.structureKind === 'FREEFORM'
          ? {
              kind: 'FREEFORM',
              version: 1,
              text: row.text,
              durationSeconds: row.plannedDurationSeconds,
            }
          : {
              kind: 'ENDURANCE',
              version: 1,
              blocks: this.endurance.buildPlanBlocksFromWorkoutSteps(
                Array.isArray(persistedSteps) ? persistedSteps : [],
                row.sportType,
              ),
            };
    const resolved = this.definitions.resolve(
      {
        kind: structure.kind,
        version: 1,
        source: 'STRUCTURE',
        structure,
      },
      { sportType: row.sportType },
    );
    const isExplicitOpenWater = String(row.sportDefinitionCode ?? '')
      .toUpperCase()
      .includes('OPEN_WATER');
    const hasExplicitPoolLength =
      !isExplicitOpenWater &&
      typeof row.poolLength === 'number' &&
      Number.isFinite(row.poolLength) &&
      row.poolLength > 0;
    const hasExplicitPoolUnit =
      row.poolLengthUnit === 'YARD' || row.poolLengthUnit === 'METER';
    let resolvedPool:
      | { poolLength: number; poolLengthUnit: 'METER' | 'YARD' }
      | undefined;
    if (hasExplicitPoolLength) {
      let poolLengthUnit: 'METER' | 'YARD' = 'METER';
      if (hasExplicitPoolUnit) {
        poolLengthUnit = row.poolLengthUnit as 'METER' | 'YARD';
      } else if (row.sportType === 'SWIM' && this.userQuery) {
        const userDefault = await this.userQuery.getDefaultSwimPool(userId, tx);
        poolLengthUnit = userDefault.poolLengthUnit;
      }
      resolvedPool = {
        poolLength: row.poolLength as number,
        poolLengthUnit,
      };
    } else if (
      !isExplicitOpenWater &&
      row.sportType === 'SWIM' &&
      this.userQuery
    ) {
      const userDefault = await this.userQuery.getDefaultSwimPool(userId, tx);
      resolvedPool = {
        poolLength: userDefault.poolLength,
        poolLengthUnit: userDefault.poolLengthUnit,
      };
    }
    const data = {
      id: row.id,
      revision: row.revision,
      status: row.status,
      name: row.name?.trim() || row.sportDefinitionCode || row.sportType,
      description: row.notes ?? '',
      sportType: row.sportType,
      sportDefinitionCode: row.sportDefinitionCode,
      scheduledDate: row.scheduledDate?.toISOString().slice(0, 10) ?? null,
      ...(resolvedPool ?? {}),
      structure: resolved.structure,
      text: resolved.text,
    };
    return {
      ...data,
      checksum: createHash('sha256').update(JSON.stringify(data)).digest('hex'),
    };
  }
}

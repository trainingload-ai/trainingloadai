import type { CreateScheduledWorkoutDto } from '../dto/create-scheduled-workout.dto';
import type { WorkoutDefinitionService } from '@/api/workout/workout-definition.service';

export function calendarWorkoutPreview(
  id: string,
  workout: CreateScheduledWorkoutDto,
  definition: ReturnType<WorkoutDefinitionService['resolve']>,
  planId: string | null = null,
  revision = 1,
) {
  return {
    id,
    planId,
    revision,
    scheduledDate: workout.scheduledDate,
    dayOffset: 0,
    weekIndex: 1,
    dayIndex: 1,
    sessionIndex: 1,
    name: workout.name,
    sportType: workout.sportType,
    sportDefinitionCode: workout.sportDefinitionCode,
    notes: workout.notes,
    text: definition.text,
    structureKind: definition.kind,
    dslVersion: definition.version,
    structure: definition.structure,
    summary: definition.summary,
    status: 'PLANNED' as const,
    capabilities: { edit: false, delete: false, postpone: false, skip: false },
  };
}

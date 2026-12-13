import { IsIn, IsInt, IsOptional, Min } from 'class-validator';
import { PLAN_WORKOUT_STATUSES } from '../plan.constants';

export class UpdatePlanWorkoutStatusDto {
  @IsIn(PLAN_WORKOUT_STATUSES)
  status!: (typeof PLAN_WORKOUT_STATUSES)[number];

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedRevision?: number;

  @IsOptional()
  @IsIn(PLAN_WORKOUT_STATUSES)
  expectedStatus?: (typeof PLAN_WORKOUT_STATUSES)[number];
}

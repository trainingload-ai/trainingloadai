import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
} from 'class-validator';

export class ReplaceActivityPlanLinkDto {
  @IsString()
  @IsNotEmpty()
  workoutId!: string;

  /** Expected target workout scheduled calendar date (YYYY-MM-DD) for optimistic concurrency checks. */
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  expectedScheduledDate?: string;

  /** Expected target workout status (e.g. PLANNED, IN_PROGRESS, DONE). */
  @IsOptional()
  @IsString()
  expectedWorkoutStatus?: string;

  /** Expected target workout revision number. */
  @IsOptional()
  @IsInt()
  expectedWorkoutRevision?: number;

  /**
   * Expected workout ID currently linked to the source activity (`null` means expected unlinked).
   * Omit when not asserting source link state.
   */
  @IsOptional()
  expectedCurrentWorkoutId?: string | null;

  /**
   * Expected activity hashId currently linked as PRIMARY on the target workout (`null` means expected free).
   * Omit when not asserting target occupancy state.
   */
  @IsOptional()
  expectedTargetActivityHashId?: string | null;

  /** When explicitly false, reject replacing an existing different link on either side. */
  @IsOptional()
  @IsBoolean()
  allowReplace?: boolean;
}

import { Type } from 'class-transformer';
import {
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  Validate,
  ValidateIf,
} from 'class-validator';
import { ActivityTitleConstraint } from './update-activity-title.dto';

export class CommitActivityImportDraftDto {
  @ValidateIf((_o, v) => v != null)
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(10)
  sessionRpe?: number | null;

  @IsOptional()
  @IsString()
  workoutId?: string;

  @ValidateIf((_o, v) => v !== undefined && v !== null)
  @IsString()
  @Validate(ActivityTitleConstraint)
  activityName?: string | null;
}

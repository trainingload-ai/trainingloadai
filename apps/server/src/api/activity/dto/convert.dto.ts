import { Type } from 'class-transformer';
import {
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import {
  MAX_FLAT_PACE_SEC_PER_KM,
  MIN_FLAT_PACE_SEC_PER_KM,
} from '@shared/timeless-gpx-pacing';

export class ConvertFilesDto {
  @IsString()
  @IsIn(['gpx', 'fit', 'tcx'])
  type: 'gpx' | 'fit' | 'tcx';

  @IsOptional()
  @IsString()
  @IsIn(['gpx', 'fit', 'tcx'])
  sourceType?: 'gpx' | 'fit' | 'tcx';

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(MIN_FLAT_PACE_SEC_PER_KM)
  @Max(MAX_FLAT_PACE_SEC_PER_KM)
  flatPaceSecPerKm?: number;
}

export class ConvertByHashDto {
  @IsString()
  fileHashId: string;

  @IsString()
  @IsIn(['gpx', 'fit', 'tcx'])
  type: 'gpx' | 'fit' | 'tcx';
}

export class EditExportDto {
  // Structure passed through from frontend, complex type, strict validation skipped
  @IsOptional()
  activityFile: unknown;

  @IsString()
  @IsIn(['gpx', 'fit', 'tcx'])
  type: 'gpx' | 'fit' | 'tcx';
}

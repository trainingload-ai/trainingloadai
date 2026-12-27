import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsISO8601,
  Max,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export class TodaySuggestionLocationDto {
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude!: number;

  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(20_000)
  accuracyMeters?: number;

  @IsISO8601()
  capturedAt!: string;
}

export class TodaySuggestionBodyDto {
  @IsOptional()
  @IsString()
  locale?: string;

  @IsOptional()
  @IsString()
  timezone?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => TodaySuggestionLocationDto)
  location?: TodaySuggestionLocationDto;

  @IsOptional()
  @IsBoolean()
  cachedOnly?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsIn([2, 3])
  contractVersion?: 2 | 3;
}

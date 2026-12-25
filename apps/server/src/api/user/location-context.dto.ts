import { IsISO8601, IsNumber, IsOptional, Max, Min } from 'class-validator';

export class UpdateUserLocationContextDto {
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude!: number;

  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude!: number;

  @IsISO8601()
  capturedAt!: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(20_000)
  accuracyMeters?: number;
}

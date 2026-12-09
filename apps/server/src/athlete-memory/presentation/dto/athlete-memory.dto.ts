import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Min } from 'class-validator';

export class SaveAthleteMemoryDocumentDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expectedVersion: number;

  @IsString()
  markdown: string;
}

export class UpdateAthleteMemoryPreferenceDto {
  @IsBoolean()
  enabled: boolean;

  @IsOptional()
  @IsBoolean()
  clear?: boolean;
}

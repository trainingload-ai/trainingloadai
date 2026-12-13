import { IsOptional, IsString, Matches } from 'class-validator';

export const PLAN_TEMPLATE_APPEND_PRIMARY_INTENT = 'APPEND_PRIMARY' as const;

export class InstantiatePlanTemplateDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{40,100}$/)
  previewToken!: string;

  /**
   * Explicit client intent required under single-primary-plan rollout (RO01A).
   * Legacy clients expecting DRAFT plan creation omit this field and receive 410 Gone.
   */
  @IsOptional()
  @IsString()
  intent?: string;
}

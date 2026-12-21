import { BadRequestException } from '@nestjs/common';
import {
  IsDefined,
  IsString,
  Validate,
  ValidateIf,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';
import {
  ACTIVITY_TITLE_MAX_LENGTH,
  isValidActivityTitleInput,
} from '@shared/activity-title';

const invalidTitleMessage = `activityName must be a string with at most ${ACTIVITY_TITLE_MAX_LENGTH} characters and no ASCII control characters after trimming`;

export function normalizeTitleInput(raw: string | null): string | null {
  if (raw === null) return null;
  if (!isValidActivityTitleInput(raw))
    throw new BadRequestException(invalidTitleMessage);
  return raw.trim() || null;
}

@ValidatorConstraint({ name: 'activityTitle', async: false })
export class ActivityTitleConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return isValidActivityTitleInput(value);
  }

  defaultMessage(): string {
    return invalidTitleMessage;
  }
}

/**
 * PATCH /activities/:hashId/title
 * `activityName` must be explicitly provided as a string or `null`.
 * Non-empty trimmed strings save as `USER_CUSTOM`; empty/whitespace or `null`
 * safely resets to `originalTitle` or the `AUTO` fallback.
 */
export class UpdateActivityTitleDto {
  @ValidateIf((_object, value) => value !== null)
  @IsDefined()
  @IsString()
  @Validate(ActivityTitleConstraint)
  activityName!: string | null;
}

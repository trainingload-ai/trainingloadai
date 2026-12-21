import {
  IsDefined,
  IsString,
  Validate,
  ValidateIf,
  ValidatorConstraint,
  type ValidationArguments,
  type ValidatorConstraintInterface,
} from 'class-validator';
import { ACTIVITY_TITLE_MAX_LENGTH } from '@shared/activity-title';

@ValidatorConstraint({ name: 'trimmedMaxLength', async: false })
export class TrimmedMaxLengthConstraint implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    if (typeof value !== 'string') return false;
    const maxLength =
      typeof args.constraints?.[0] === 'number'
        ? args.constraints[0]
        : ACTIVITY_TITLE_MAX_LENGTH;
    return value.trim().length <= maxLength;
  }

  defaultMessage(args: ValidationArguments): string {
    const maxLength =
      typeof args.constraints?.[0] === 'number'
        ? args.constraints[0]
        : ACTIVITY_TITLE_MAX_LENGTH;
    return `${args.property} must be shorter than or equal to ${maxLength} characters after trimming`;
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
  @Validate(TrimmedMaxLengthConstraint, [ACTIVITY_TITLE_MAX_LENGTH])
  activityName!: string | null;
}

import { BadRequestException } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  Equals,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  ONBOARDING_CONSTRAINT_TAGS,
  ONBOARDING_EXPERIENCE_LEVELS,
  ONBOARDING_PRIMARY_GOALS,
  ONBOARDING_SOURCE_MODES,
  type OnboardingConstraintTag,
  type OnboardingExperienceLevel,
  type OnboardingPrimaryGoal,
  type OnboardingSourceMode,
  type OnboardingTargetRaceGoalType,
  type OnboardingTargetRaceSportType,
} from '@shared/onboarding-contract';

const YMD_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TARGET_RACE_SPORTS: readonly OnboardingTargetRaceSportType[] = [
  'RUN',
  'CYCLING',
  'SWIM',
  'TRIATHLON',
  'OTHER',
];
const TARGET_RACE_GOALS: readonly OnboardingTargetRaceGoalType[] = [
  'FINISH',
  'TARGET_TIME',
  'PERSONAL_BEST',
  'EXPERIENCE',
  'TRAINING_RACE',
];

export class OnboardingTargetRaceDto {
  @IsString()
  @Length(1, 120)
  title!: string;

  @IsIn(TARGET_RACE_SPORTS)
  sportType!: OnboardingTargetRaceSportType;

  @IsString()
  @Matches(YMD_PATTERN)
  startDate!: string;

  @IsOptional()
  @IsNumber({ allowInfinity: false, allowNaN: false })
  @Min(1)
  @Max(1_000_000)
  distanceMeters?: number | null;

  @IsOptional()
  @IsIn(TARGET_RACE_GOALS)
  goalType?: OnboardingTargetRaceGoalType;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31_536_000)
  targetTimeSeconds?: number | null;
}

export class OnboardingGoalContextDto {
  @IsOptional()
  @IsIn(ONBOARDING_EXPERIENCE_LEVELS)
  experienceLevel?: OnboardingExperienceLevel;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsIn(ONBOARDING_PRIMARY_GOALS, { each: true })
  primaryGoals?: OnboardingPrimaryGoal[];

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(7)
  weeklyTrainingDays?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @IsIn(ONBOARDING_CONSTRAINT_TAGS, { each: true })
  constraints?: OnboardingConstraintTag[];

  @IsOptional()
  @IsString()
  @Length(0, 400)
  freeTextNote?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => OnboardingTargetRaceDto)
  targetRace?: OnboardingTargetRaceDto | null;
}

export class CompleteOnboardingDto {
  @IsBoolean()
  @Equals(false)
  isNewUser!: false;

  @IsOptional()
  @IsIn(ONBOARDING_SOURCE_MODES)
  onboardingSourceMode?: OnboardingSourceMode;

  @IsOptional()
  @ValidateNested()
  @Type(() => OnboardingGoalContextDto)
  goalContext?: OnboardingGoalContextDto;
}

export function assertOnboardingCompletion(
  isNewUser: unknown,
): asserts isNewUser is false {
  if (isNewUser !== false) {
    throw new BadRequestException('NEW_USER_STATUS_CAN_ONLY_BE_COMPLETED');
  }
}

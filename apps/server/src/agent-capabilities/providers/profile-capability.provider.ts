import { Injectable, Optional } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '@/prisma/prisma.service';
import { UserService } from '@/api/user/user.service';
import { MCP_SCOPE } from '@/oauth/oauth-scopes';
import {
  assessAthleteProfileReadiness,
  profileReadinessSchema,
} from '../profile/athlete-readiness-check';
import type {
  AgentCapabilityDefinition,
  AgentCapabilityProvider,
} from '../capability.types';

const sportTypeSchema = z.enum(['RUN', 'CYCLING', 'SWIM']);
const profileInputSchema = z
  .object({ sportType: sportTypeSchema.optional() })
  .strict();
const nullableNumber = z.number().finite().nullable();
const profileOutputSchema = z.object({
  profile: z
    .object({
      sportType: z.string().nullable(),
      preferredSports: z.array(z.string()),
      timezone: z.string().nullable(),
      unitSystem: z.enum(['METRIC', 'IMPERIAL']).optional(),
      defaultSwimPool: z
        .object({
          length: z.number().finite().positive(),
          unit: z.enum(['METER', 'YARD']),
        })
        .optional(),
      body: z.object({ weightKg: nullableNumber, heightCm: nullableNumber }),
      heartRate: z.object({
        maximum: nullableNumber,
        resting: nullableNumber,
        threshold: nullableNumber,
      }),
      performance: z.object({
        ftpWatts: nullableNumber,
        criticalPowerWatts: nullableNumber,
        criticalSpeedMetersPerSecond: nullableNumber,
        thresholdPaceMetersPerSecond: nullableNumber,
        vo2max: nullableNumber,
      }),
      loadSources: z.array(z.string()),
    })
    .nullable(),
  profileReadiness: profileReadinessSchema.optional(),
});

@Injectable()
export class ProfileCapabilityProvider implements AgentCapabilityProvider {
  constructor(
    private readonly users: UserService,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  definitions(): AgentCapabilityDefinition[] {
    return [this.athleteProfile()];
  }

  private athleteProfile(): AgentCapabilityDefinition<
    typeof profileInputSchema,
    typeof profileOutputSchema
  > {
    return {
      name: 'get_athlete_profile',
      title: 'Get athlete training profile',
      description:
        "Read the authorized athlete's sport preferences, unit system, default swim pool settings, and training thresholds. Returns no name, email, date of birth, or internal user ID.",
      inputSchema: profileInputSchema,
      outputSchema: profileOutputSchema,
      requiredScopes: [MCP_SCOPE.PROFILE_READ],
      execute: async (context, input) => {
        const [profile, unitSetting] = await Promise.all([
          this.users.getComposedUserProfile(context.userId, input.sportType),
          this.prisma?.userSetting
            ?.findUnique({
              where: {
                userId_category: {
                  userId: context.userId,
                  category: 'UNIT_SYSTEM',
                },
              },
              select: { value: true },
            })
            .catch(() => null) ?? Promise.resolve(null),
        ]);
        if (!profile) return { profile: null };

        const profileReadiness = await assessAthleteProfileReadiness({
          userId: context.userId,
          prisma: this.prisma,
          users: this.users,
          knownProfileBySport:
            input.sportType
              ? { [input.sportType]: profile }
              : undefined,
        });

        const unitSystem: 'METRIC' | 'IMPERIAL' =
          unitSetting?.value?.toUpperCase() === 'IMPERIAL'
            ? 'IMPERIAL'
            : 'METRIC';
        const defaultSwimPool =
          unitSystem === 'IMPERIAL'
            ? { length: 25, unit: 'YARD' as const }
            : { length: 25, unit: 'METER' as const };

        return {
          profile: {
            sportType: profile.type ?? null,
            preferredSports: profile.preferredSports ?? [],
            timezone: profile.timezone ?? null,
            unitSystem,
            defaultSwimPool,
            body: {
              weightKg: profile.weight ?? null,
              heightCm: profile.height ?? null,
            },
            heartRate: {
              maximum: profile.maxHeartRate ?? null,
              resting: profile.restingHeartRate ?? null,
              threshold: profile.lthr ?? null,
            },
            performance: {
              ftpWatts: profile.ftp ?? null,
              criticalPowerWatts: profile.cp ?? null,
              criticalSpeedMetersPerSecond: profile.cs ?? null,
              thresholdPaceMetersPerSecond: profile.tp ?? null,
              vo2max: profile.vo2max ?? null,
            },
            loadSources: profile.loadSources ?? [],
          },
          ...(profileReadiness ? { profileReadiness } : {}),
        };
      },
    };
  }
}

import { sha256Hex, stableJson } from './ai-common.util';
import type { AiToolContext } from './tool.types';
import type { SportType } from '@prisma/client';

/** Include the actual threshold and custom-zone inputs used by workout compilation. */
export async function readPlanScheduleEvidence(
  ctx: AiToolContext,
  readFacts: () => Promise<{ revision: string }>,
  requestedSports: readonly string[] = [],
) {
  const sports = [
    ...new Set(
      requestedSports.filter((sport) =>
        ['RUN', 'CYCLING', 'SWIM'].includes(sport),
      ),
    ),
  ].sort();
  const [facts, intensity] = await Promise.all([
    readFacts(),
    Promise.all(
      (sports.length ? sports : ['RUN']).map(async (sportType) => {
        const [profile, zones] = await Promise.all([
          ctx.userService.getComposedUserProfile(
            ctx.session.user.id,
            sportType as SportType,
          ),
          ctx.coachTools.zoneRangesProfile(ctx, { sportType }),
        ]);
        return {
          sportType,
          thresholds: {
            ftp: profile?.ftp,
            cp: profile?.cp,
            tp: profile?.tp,
            cs: profile?.cs,
            vo2max: profile?.vo2max,
            lthr: profile?.lthr,
            maxHeartRate: profile?.maxHeartRate,
            restingHeartRate: profile?.restingHeartRate,
            weight: profile?.weight,
          },
          zones,
        };
      }),
    ),
  ]);
  return {
    revision: sha256Hex(
      stableJson({ factRevision: facts.revision, intensity }),
    ),
    facts: { athlete: facts, intensity },
  };
}

import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import type { ActivityStreakSummary } from '../calendar-facts.util';

type Input = { limit?: number; sportType?: string; presentCard?: boolean };

type Output = {
  kind: 'activity_recent';
  summary?: ActivityStreakSummary;
  items: Array<{
    hashId: string;
    sportType: string;
    mapThumbnailUrl?: string;
    startTime?: string;
    activityDate?: string;
    dayOfWeek?: string;
    durationMin?: number;
    distanceKm?: number;
    avgHr?: number;
    avgPower?: number;
    load?: number;
    loadSource?: string;
    tss?: number;
    trimp?: number;
    vo2max?: number;
  }>;
};

export const recentActivitiesTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'activity.recent',
  description: 'Fetch recent activities summaries for the signed-in user.',
  cost: 'low',
  searchHint: 'recent workouts summary',
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      limit: { type: 'number', description: 'Max items (default 10, max 20)' },
      sportType: { type: 'string', description: 'Optional sport type filter' },
      presentCard: {
        type: 'boolean',
        description:
          'Set true ONLY when the athlete explicitly asks to browse recent activities as a card. Omit or set false for silent background lookups.',
      },
    },
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  execute: async (ctx, { limit, sportType }) => {
    const base = await ctx.coachTools.recentActivities(ctx, { limit, sportType });
    return { kind: 'activity_recent' as const, ...base };
  },
});

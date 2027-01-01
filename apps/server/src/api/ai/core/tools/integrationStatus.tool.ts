import type { ThirdPartyProviderId } from '@shared/third-party-integration';
import { THIRD_PARTY_PROVIDER_IDS } from '@deployment/provider-catalog';
import type { ExternalProviderStatusSnapshot } from '@/integrations/external-provider/external-provider-status-query.service';
import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';

type Input = {
  provider?: ThirdPartyProviderId;
};

type Output = {
  kind: 'integration_status';
  asOf: string;
  directionSemantics: {
    import: 'third_party_to_trainingload';
    export: 'trainingload_to_third_party';
  };
  planSyncSemantics: {
    rollingWindowModel: string;
    degradedMeaning: string;
    outOfWindowMeaning: string;
  };
  coachCapabilities: {
    readOnly: true;
    canTriggerBackfillOrSync: false;
    historicalImportPolicy: string;
  };
  statuses: ExternalProviderStatusSnapshot[];
};

export const integrationStatusTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'integration.status',
  description:
    "Read-only status inspection: fetch the signed-in user's authoritative server-side third-party integration state (Garmin, COROS, Intervals.icu, etc.). AI Coach cannot trigger syncs, reconnects, or historical backfills for any provider. Note: this tool does NOT cover on-device iOS Apple Health sync, mobile/web navigation paths, or MCP setup — for Apple Health sleep/permissions/30-day resync or app settings paths, call docs.search instead.",
  cost: 'low',
  searchHint:
    'third party integration connection sync import export planned workouts device',
  applicableSkills: [
    'athlete-state',
    'integration-support',
    'readiness-check',
    'week-review',
    'plan-week-review',
    'period-review',
    'plan-builder',
    'schedule-management',
  ],
  isEnabled: async (ctx) =>
    hasSignedInUser(ctx) && Boolean(ctx.integrationStatus),
  maxResultChars: 12_000,
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      provider: {
        type: 'string',
        enum: [...THIRD_PARTY_PROVIDER_IDS],
        description:
          'Optional canonical provider id. Omit to inspect all supported providers.',
      },
    },
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  summarizeForModel: ({ output }) => output,
  execute: async (ctx, input) => {
    const userId = ctx.session.user.id;
    const statuses = await ctx.integrationStatus!.listForUser(
      userId,
      input.provider,
    );
    return {
      kind: 'integration_status',
      asOf: new Date().toISOString(),
      directionSemantics: {
        import: 'third_party_to_trainingload',
        export: 'trainingload_to_third_party',
      },
      planSyncSemantics: {
        rollingWindowModel:
          'Automatic planned workout export uses a rolling sync window (default 7 days: windowStartDate through windowEndDate). Workouts scheduled beyond windowEndDate are queued automatically as each day rolls into the window.',
        degradedMeaning:
          'DEGRADED means the workout WAS synced successfully to the provider/watch, with non-native details (such as open effort cues or custom exercise notes) preserved in step notes — it is NOT a sync failure.',
        outOfWindowMeaning:
          'outOfWindowPlannedCount counts future PLANNED workouts scheduled after windowEndDate; they are not missing or unsupported and will sync automatically ~7 days before their scheduled date.',
      },
      coachCapabilities: {
        readOnly: true,
        canTriggerBackfillOrSync: false,
        historicalImportPolicy:
          'AI Coach has NO tool to trigger historical backfills, syncs, reconnects, or setting changes on any third-party provider. Connecting Garmin/COROS/Strava/etc. only imports new activities going forward (or the provider default window); Garmin historical archive import and FIT/TCX/GPX uploads are strictly self-serve flows in Settings/Import. Never offer to trigger or request a backfill on the athlete’s behalf—check docs.search/docs.get first and guide the athlete to the supported self-serve steps.',
      },
      statuses,
    };
  },
});

import {
  buildAiTool,
  hasSignedInUser,
  requireSignedInUser,
  type AiToolDef,
} from '../tool.types';
import {
  formatPaceFromBaseSeconds,
  type PaceUnitSystem,
} from '../pace-zone-formatting';

type Input = {
  sportType?: string;
  showOverview?: boolean;
};

type Output = {
  sportType: string;
  timezone: string | null;
  unitSystem?: PaceUnitSystem;
  demographics: {
    age: number | null;
    gender: string | null;
  };
  body: {
    heightCm: number | null;
    weightKg: number | null;
  };
  zones: {
    heartRateModel: string | null;
    paceModel: string | null;
    powerModel: string | null;
  };
  zoneAvailability: {
    hasHeartRateZones: boolean;
    hasPaceZones: boolean;
    hasPowerZones: boolean;
  };
  zoneStatus: {
    heartRate: {
      configured: boolean;
      source: 'custom' | 'derived' | 'none';
      zoneCount: number;
    };
    pace: {
      configured: boolean;
      source: 'custom' | 'derived' | 'none';
      zoneCount: number;
    };
    power: {
      configured: boolean;
      source: 'custom' | 'derived' | 'none';
      zoneCount: number;
    };
  };
  loadSources: string[];
  altitude: {
    model: string | null;
    threshold: number | null;
  };
  runSpecific: {
    aerobicThresholdPaceSec: number | null;
    aerobicThresholdDisplayPace?: string | null;
    defaultVdotSource: string | null;
    vo2maxCorrectionFactor: number | null;
  } | null;
  defaultSwimPool: {
    poolLength: number;
    poolLengthUnit: 'METER' | 'YARD';
    isCustomConfigured: boolean;
  };
};

export const profileCurrentTool: AiToolDef<Input, Output> = buildAiTool({
  name: 'profile.current',
  description:
    'Fetch the current signed-in athlete profile/context snapshot: timezone, load sources, zone models, and training configuration context.',
  cost: 'low',
  searchHint:
    'current athlete profile timezone zones load sources configuration',
  isEnabled: async (ctx) => hasSignedInUser(ctx),
  maxResultChars: 5_000,
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      sportType: {
        type: 'string',
        description:
          'Optional sport type for sport-specific profile values: RUN, CYCLING, SWIM.',
      },
      showOverview: {
        type: 'boolean',
        description: 'Attach the signed-in athlete overview.',
      },
    },
  },
  checkPermissions: async (ctx) => requireSignedInUser(ctx),
  summarizeForModel: ({ output }) => {
    if (!output.runSpecific) return output;
    const {
      defaultVdotSource,
      aerobicThresholdPaceSec,
      aerobicThresholdDisplayPace,
      ...restRun
    } = output.runSpecific;
    const resolvedDisplayPace =
      aerobicThresholdDisplayPace ??
      (typeof aerobicThresholdPaceSec === 'number' &&
      aerobicThresholdPaceSec > 0
        ? (formatPaceFromBaseSeconds(
            aerobicThresholdPaceSec,
            1000,
            'RUN',
            output.unitSystem ?? 'METRIC',
          ) ?? null)
        : null);
    return {
      ...output,
      runSpecific: {
        ...restRun,
        aerobicThresholdPaceSec,
        aerobicThresholdDisplayPace: resolvedDisplayPace,
        defaultFitnessIndexSource: defaultVdotSource,
      },
    };
  },
  execute: async (ctx, input) => ctx.coachTools.profileCurrent(ctx, input),
});

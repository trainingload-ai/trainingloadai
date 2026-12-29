import {
  HealthDataProvider,
  HealthMetricType,
  type Prisma,
} from '@prisma/client';
import {
  GARMIN_CONNECT_NAMESPACE,
  GARMIN_RETAINED_HEALTH_SUMMARY_TYPES,
  resolveHealthFactProviders,
} from './health-data-provider-policy.port';

const GARMIN_EXCLUDED_METRICS = Object.values(HealthMetricType).filter(
  (metric) =>
    /^(STRESS_|REST_STRESS_|BODY_BATTERY_|RESPIRATION_|DIETARY_)/.test(
      metric,
    ) ||
    metric === 'HYDRATION_ML' ||
    metric === 'SKIN_TEMPERATURE_DELTA_C',
);

// The stored Garmin Connect identity is garmin:connect_developer:<account>:<type>:<id>.
const garminUnqualifiedIdentities = GARMIN_RETAINED_HEALTH_SUMMARY_TYPES.map(
  (type) => ({
    externalId: {
      startsWith: `${GARMIN_CONNECT_NAMESPACE}:`,
      contains: `:${type}:`,
    },
  }),
);

/**
 * Dynamic Prisma filter for eligible daily-metric source facts.
 * Evaluated per query so deployment extensions registered after module load
 * take effect immediately.
 */
export function healthDailyFactSourceWhere(): Prisma.ExternalHealthSampleWhereInput {
  return {
    AND: [
      { provider: { in: resolveHealthFactProviders() } },
      {
        NOT: {
          AND: [
            { provider: HealthDataProvider.GARMIN },
            {
              OR: [
                { metricType: { in: GARMIN_EXCLUDED_METRICS } },
                ...garminUnqualifiedIdentities,
              ],
            },
          ],
        },
      },
    ],
  };
}

/**
 * Dynamic Prisma filter for eligible canonical-session source facts.
 * Evaluated per query so deployment extensions registered after module load
 * take effect immediately.
 */
export function healthSessionFactSourceWhere(): Prisma.ExternalHealthSessionWhereInput {
  return {
    AND: [
      { provider: { in: resolveHealthFactProviders() } },
      {
        NOT: {
          AND: [
            { provider: HealthDataProvider.GARMIN },
            { OR: garminUnqualifiedIdentities },
          ],
        },
      },
    ],
  };
}

export function canEvaluateHealthProvider(provider: string) {
  return resolveHealthFactProviders().some(
    (eligible) => String(eligible) === provider,
  );
}

export function isHealthSessionFactSource(source: {
  provider: string;
  externalId: string;
}) {
  return (
    canEvaluateHealthProvider(source.provider) &&
    !(
      source.provider === HealthDataProvider.GARMIN &&
      source.externalId.startsWith(`${GARMIN_CONNECT_NAMESPACE}:`) &&
      GARMIN_RETAINED_HEALTH_SUMMARY_TYPES.some((type) =>
        source.externalId.includes(`:${type}:`),
      )
    )
  );
}

export function isHealthDailyFactSource(source: {
  provider: string;
  externalId: string;
  metricType: string;
}) {
  return (
    isHealthSessionFactSource(source) &&
    !(
      source.provider === HealthDataProvider.GARMIN &&
      GARMIN_EXCLUDED_METRICS.some((metric) => metric === source.metricType)
    )
  );
}

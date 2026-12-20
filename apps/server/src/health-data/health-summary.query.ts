import type { Prisma, HealthMetricType } from '@prisma/client';

const metrics = {
  sleep: [
    'SLEEP_ASLEEP_SECONDS',
    'SLEEP_IN_BED_SECONDS',
    'SLEEP_AWAKE_SECONDS',
    'SLEEP_CORE_SECONDS',
    'SLEEP_DEEP_SECONDS',
    'SLEEP_REM_SECONDS',
    'SLEEP_SCORE',
    'SLEEP_AVG_HEART_RATE_BPM',
  ],
  heart: [
    'RESTING_HEART_RATE_BPM',
    'HEART_RATE_MIN_BPM',
    'HEART_RATE_MAX_BPM',
    'HEART_RATE_AVG_BPM',
  ],
  recovery: [
    'HRV_SDNN_MS',
    'HRV_RMSSD_MS',
    'HRV_RMSSD_WEEKLY_AVG_MS',
    'HRV_RMSSD_5_MIN_HIGH_MS',
    'STRESS_LEVEL_AVG',
    'STRESS_LEVEL_MAX',
    'RESPIRATION_RATE_AVG_BPM',
    'SPO2_AVG_PERCENT',
    'BODY_BATTERY_LATEST',
    'SKIN_TEMPERATURE_DELTA_C',
  ],
  body: ['BODY_MASS_KG', 'BODY_FAT_PERCENT', 'VO2_MAX'],
  nutrition: [
    'DIETARY_ENERGY_KCAL',
    'DIETARY_CARBOHYDRATE_G',
    'DIETARY_FAT_G',
    'DIETARY_PROTEIN_G',
    'HYDRATION_ML',
  ],
  activity: [
    'STEP_COUNT',
    'ACTIVE_DURATION_SECONDS',
    'SEDENTARY_DURATION_SECONDS',
    'ACTIVE_ENERGY_KCAL',
    'TOTAL_ENERGY_KCAL',
    'WALKING_RUNNING_DISTANCE_M',
    'FLOORS_ASCENDED',
  ],
} satisfies Record<string, HealthMetricType[]>;

export async function readHealthSummary(
  db: Prisma.TransactionClient,
  userId: string,
  range: { from: string; through: string },
  categories: (keyof typeof metrics)[],
) {
  const requested = categories.flatMap((category) =>
    metrics[category].map((metric) => ({ category, metric })),
  );
  const rows = await db.userDailyHealthMetric.findMany({
    where: {
      userId,
      date: { gte: new Date(range.from), lte: new Date(range.through) },
      metricType: { in: requested.map((m) => m.metric) },
    },
    orderBy: { date: 'desc' },
    select: {
      date: true,
      metricType: true,
      semanticVersion: true,
      value: true,
      unit: true,
      selectedProvider: true,
      revisions: {
        orderBy: { version: 'desc' },
        take: 1,
        select: {
          version: true,
          status: true,
          value: true,
          unit: true,
          selectedProvider: true,
        },
      },
    },
  });
  return requested.map(({ category, metric }) => {
    const observations = rows.flatMap((row) => {
      if (row.metricType !== metric) return [];
      const revision = row.revisions[0];
      if (
        revision
          ? revision.status !== 'AVAILABLE' ||
            revision.version !== row.semanticVersion
          : row.semanticVersion > 0
      )
        return [];
      const { value, unit, selectedProvider } = revision ?? row;
      return value != null && Number.isFinite(value)
        ? [
            {
              date: row.date.toISOString().slice(0, 10),
              value,
              unit,
              provider: selectedProvider,
            },
          ]
        : [];
    });
    const latest = observations[0] ?? null;
    const mixedUnits = observations.some((r) => r.unit !== latest?.unit);
    return {
      category,
      metric,
      validDays: observations.length,
      latest,
      sources: [...new Set(observations.map((r) => r.provider))],
      mixedUnits,
      average:
        latest && !mixedUnits
          ? observations.reduce((sum, r) => sum + r.value, 0) /
            observations.length
          : null,
    };
  });
}

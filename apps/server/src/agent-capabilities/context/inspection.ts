import type { z } from 'zod';
import type { inspectActivity } from '@/api/training-evidence';
import { CapabilityNotFoundError } from '../capability.types';
import { buildActivityDataLimitation } from '../profile/athlete-readiness-check';
import {
  computeActivityWindowStats,
  type ActivityWindowStatsService,
} from '../activity/activity-window-stats.service';
import type { inspectInput } from './contract';
import { activityLink } from './calendar';

export async function projectActivity(
  row: Awaited<ReturnType<typeof inspectActivity>>,
  input: z.infer<typeof inspectInput>,
  streams: ActivityWindowStatsService,
) {
  if (!row) throw new CapabilityNotFoundError('Activity not found.');
  const {
    id,
    hashId,
    activitySources,
    parquetFiles,
    laps,
    activityZones,
    strengthExercises,
    ...summary
  } = row;
  const source = activitySources[0];
  const limited = buildActivityDataLimitation({
    ...source,
    hasStreamData: parquetFiles.length > 0,
  });
  const limitations: string[] = limited ? [limited.code] : [];
  const items: unknown[] = [];
  if (!input.sections || input.sections.includes('summary'))
    items.push({ section: 'summary', ...summary });
  if (laps && !laps.length) limitations.push('NO_LAPS');
  for (const lap of laps ?? []) items.push({ section: 'laps', ...lap });
  if (activityZones && !activityZones.length) limitations.push('NO_ZONES');
  for (const zone of activityZones ?? [])
    items.push({ section: 'zones', ...zone });
  if (strengthExercises && !strengthExercises.some((e) => e.sets.length))
    limitations.push('NO_ACTUAL_SETS');
  for (const { name, orderIndex, sets } of strengthExercises ?? [])
    for (const set of sets)
      items.push({ section: 'strength', exercise: name, orderIndex, ...set });
  let drift;
  if (input.windows && !limited) {
    const samples = await streams.readNonGpsStream(id);
    if (!samples?.length) limitations.push('STREAM_UNAVAILABLE');
    else {
      const stats = computeActivityWindowStats(samples, input.windows);
      drift = stats.drift;
      if (stats.windows.some((w) => !w.sampleCount))
        limitations.push('EMPTY_WINDOW');
      for (const window of stats.windows)
        items.push({ section: 'windows', ...window });
    }
  }
  return {
    ...activityLink(hashId),
    source: source?.provider ?? source?.sourceKind ?? null,
    limitations,
    items,
    drift,
  };
}

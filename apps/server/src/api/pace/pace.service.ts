import type { ZoneIntensity } from '@shared/zone-intensity';
import { readZoneIntensity } from '@/api/user/persistence/zone-intensity.query';
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import {
  SportType,
  ScaleType,
  Activity,
  ZoneType,
  Prisma,
  $Enums,
} from '@prisma/client';
import {
  PaceDistancePerformanceResponseItem,
  PaceDistanceValue,
} from './dto/pace-distance-performance.dto';
import { ActivityReadService } from '../activity/activity-read.service';
import { UserService } from '../user/user.service';
import {
  fillValueToPaceZones,
  resolvePaceZoneSettings,
  UserZoneSetting,
  UserZoneValue,
  type ZoneBoundSource,
  type ZoneBoundUnit,
} from '@/utils/zones';
import {
  getEffectiveFromForActivitySport,
  resolveEffectiveDistributionWindow,
  resolveMultiSportDistributionWindow,
  resolveZoneEffectiveFrom,
  resolveZoneEffectiveFromBySport,
  type ZoneEffectiveFromBySport,
} from '@/utils/zone-effective-window';
import { detectSampleSec } from '@/algorithm/utils';
import { SensorDataService } from '@/sensor/sensor-data.service';
import { readyActivityWhere } from '@/utils/activity-ready-where';
import { replaceActivityZoneRows } from '@/prisma/activity-zone-write';

type DistanceKey = string;

const RUN_CYCLING_DISTANCES: Array<{ key: DistanceKey; distanceM: number }> = [
  { key: '400m', distanceM: 400 },
  { key: '800m', distanceM: 800 },
  { key: '1500m', distanceM: 1500 },
  { key: '1mi', distanceM: 1609 },
  { key: '3k', distanceM: 3000 },
  { key: '5k', distanceM: 5000 },
  { key: '10k', distanceM: 10000 },
  { key: '20k', distanceM: 20000 },
  { key: '42.2k', distanceM: 42200 },
];

const SWIM_DISTANCES: Array<{ key: DistanceKey; distanceM: number }> = [
  { key: '50m', distanceM: 50 },
  { key: '100m', distanceM: 100 },
  { key: '200m', distanceM: 200 },
  { key: '400m_swim', distanceM: 400 },
  { key: '800m_swim', distanceM: 800 },
  { key: '1500m_swim', distanceM: 1500 },
];

const STANDARD_TIMES: Array<{ key: string; timeS: number }> = [
  { key: '60s', timeS: 60 },
  { key: '300s', timeS: 300 },
  { key: '720s', timeS: 720 },
  { key: '1200s', timeS: 1200 },
  { key: '1800s', timeS: 1800 },
  { key: '3600s', timeS: 3600 },
  { key: '7200s', timeS: 7200 },
  { key: '10800s', timeS: 10800 },
  { key: '18000s', timeS: 18000 },
  { key: '28800s', timeS: 28800 },
];

function getDistancesBySportType(
  sportType: SportType,
): Array<{ key: DistanceKey; distanceM: number }> {
  if (sportType === 'SWIM') return SWIM_DISTANCES;
  return RUN_CYCLING_DISTANCES;
}

function getTimesBySportType(
  _sportType: SportType,
): Array<{ key: string; timeS: number }> {
  // Currently using same times for all sports, can be customized later
  return STANDARD_TIMES;
}

const DATE_ONLY_RANGE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseAnalyticsRangeBoundary(
  raw: string | undefined,
  edge: 'start' | 'end',
): Date | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (DATE_ONLY_RANGE_RE.test(trimmed)) {
    return new Date(
      `${trimmed}T${edge === 'start' ? '00:00:00.000Z' : '23:59:59.999Z'}`,
    );
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

@Injectable()
export class PaceService {
  private readonly logger = new Logger(PaceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private sensorDataService: SensorDataService,
    private readonly activityRead: ActivityReadService,
    private readonly userService: UserService,
  ) {}

  async getPaceZonePreviews(userId: string, sportType: SportType) {
    return this.userService.getZoneModelPreviews(
      userId,
      sportType,
      ZoneType.PACE,
    );
  }

  /**
   * 获取配速区间配置
   * @param hashId {string} 活动 hashId
   * @param opts {object} 选项
   * @param opts.userId {string} 用户 ID
   * @param opts.sportType {SportType} 运动类型
   * @returns {Promise<UserZoneSetting>} 配速区间配置，未找到时返回空区间
   */
  async getPaceZones(
    hashId?: string,
    opts?: { userId?: string; sportType?: SportType; readOnly?: boolean },
  ): Promise<UserZoneSetting> {
    const userId = opts?.userId;
    if (!userId) return { zones: [] };
    // 如果 hashId 存在，则获取活动对应的配速区间配置
    if (hashId) {
      // 1. 获取活动
      const activity = await this.activityRead.findReadyByHashId(
        userId,
        hashId,
      );
      // 2. 如果活动不存在，则返回空区间
      if (!activity) return { zones: [] };
      // 3. Return persisted activity pace zones strictly read-only when present.
      const persistedZones = await this.getZonesByActivity(activity);
      if (persistedZones?.zones?.length) {
        return persistedZones;
      }

      // 4. Only backfill when no pace zones have been persisted for this activity.
      const profile = await this.userService.getComposedUserProfile(
        userId,
        activity.sportType,
        activity.startTime ?? undefined,
      );

      const userZones = await this.userService.getPaceZoneSettingResolved(
        userId,
        activity.sportType || opts?.sportType,
        profile,
      );
      if (!userZones?.zones?.length) {
        return { zones: [] };
      }

      return (
        (await this.recalculateAndPersistPaceZonesByActivity(
          activity.id,
          userZones,
          { persist: !opts?.readOnly },
        )) ?? { zones: [] }
      );
    }

    // 如果 hashId 不存在，则获取用户配置的配速区间配置（缺省默认 RUN，避免传 undefined 触发 Prisma 500）
    return (
      (await this.userService.getPaceZoneSettingResolved(
        userId,
        opts?.sportType ?? SportType.RUN,
      )) ?? { zones: [] }
    );
  }

  private toEmptyPaceZoneDistribution(
    setting: UserZoneSetting,
  ): UserZoneSetting | undefined {
    const zones = setting?.zones || [];
    if (zones.length === 0) return undefined;

    return {
      benchmark: setting.benchmark,
      zones: zones.map((zone, index) => ({
        ...zone,
        name: zone.name || `z${index + 1}`,
        order:
          typeof zone.order === 'number' &&
          Number.isFinite(zone.order) &&
          zone.order > 0
            ? zone.order
            : index + 1,
        duration: 0,
        percent: 0,
        avg: 0,
      })),
    };
  }

  private computeValue(
    distanceM: number,
    timeS: number,
    sportType?: SportType,
  ): PaceDistanceValue | undefined {
    try {
      const base = sportType === 'SWIM' ? 100 : 1000;
      const computedTimeS = timeS;

      const paceSec = (computedTimeS / distanceM) * base;
      return { paceSec, timeSec: computedTimeS, paceBaseM: base };
    } catch (error) {
      this.logger.error(
        `[computeValue] 计算配速值失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return undefined;
    }
  }

  async getDistancePerformanceByRanges(
    userId: string,
    sportType: SportType,
    ranges: { start?: string; end?: string }[],
    customTargets?: number[],
    mode: 'distance' | 'time' = 'distance',
    limit: number = 1,
  ): Promise<PaceDistancePerformanceResponseItem[]> {
    try {
      const isTimeMode = mode === 'time';
      let targetItems: { key: string; value: number }[] = [];

      if (customTargets && customTargets.length > 0) {
        targetItems = customTargets.map((t) => ({
          key: isTimeMode ? `${t}s` : t.toString(),
          value: t,
        }));
      } else {
        if (isTimeMode) {
          targetItems = getTimesBySportType(sportType).map((t) => ({
            key: t.key,
            value: t.timeS,
          }));
        } else {
          targetItems = getDistancesBySportType(sportType).map((d) => ({
            key: d.key,
            value: d.distanceM,
          }));
        }
      }

      const targetValues = targetItems.map((t) => t.value);
      const results: PaceDistancePerformanceResponseItem[] = [];

      for (const range of ranges) {
        const start = parseAnalyticsRangeBoundary(range.start, 'start');
        const end = parseAnalyticsRangeBoundary(range.end, 'end');

        const where: Prisma.ActivityPerformanceTTWhereInput = {
          sport: sportType,
          targetScaleType: isTimeMode ? ScaleType.TIME : ScaleType.DISTANCE,
          targetScaleValue: { in: targetValues },
          activity: readyActivityWhere({ userId }),
        };

        if (start && end) {
          where.activity.startTime = { gte: start, lte: end };
        }

        const perfRows = await this.prisma.activityPerformanceTT.findMany({
          where,
          select: {
            targetScaleValue: true,
            resultTimeSec: true,
            resultDistanceM: true,
            activity: {
              select: {
                hashId: true,
                startTime: true,
              },
            },
          },
        });

        const map: Record<
          number,
          Array<{
            timeS?: number | null; // For distance mode (from duration) or time mode (scaleValue)
            distanceM?: number | null; // For time mode (from value)
            activityId?: string;
            activityTime?: Date;
          }>
        > = {};

        // Process rows to find best performance
        for (const row of perfRows as Array<{
          targetScaleValue: number;
          resultTimeSec?: number | null;
          resultDistanceM?: number | null;
          activity: { hashId: string; startTime: Date };
        }>) {
          const scaleVal = row.targetScaleValue; // Distance (m) or Time (s)

          if (isTimeMode) {
            // Time mode: value is distance (m), looking for MAX distance
            const distanceM = row.resultDistanceM || 0;
            const timeS = scaleVal;

            if (distanceM <= 0) continue;

            const entry = {
              timeS,
              distanceM,
              activityId: row.activity.hashId,
              activityTime: row.activity.startTime,
            };

            if (!map[scaleVal]) map[scaleVal] = [];
            map[scaleVal].push(entry);
          } else {
            // Distance mode: looking for MIN time
            const timeS = row.resultTimeSec || 0;

            if (!timeS || timeS <= 0) continue;

            const entry = {
              timeS,
              activityId: row.activity.hashId,
              activityTime: row.activity.startTime,
            };

            if (!map[scaleVal]) map[scaleVal] = [];
            map[scaleVal].push(entry);
          }
        }

        // Sort and limit
        for (const scaleVal in map) {
          if (isTimeMode) {
            // Max distance is better
            map[scaleVal].sort(
              (a, b) => (b.distanceM || 0) - (a.distanceM || 0),
            );
          } else {
            // Min time is better
            map[scaleVal].sort(
              (a, b) => (a.timeS || Infinity) - (b.timeS || Infinity),
            );
          }
          if (limit > 0) {
            map[scaleVal] = map[scaleVal].slice(0, limit);
          }
        }

        const values: Record<string, PaceDistanceValue | undefined> = {};
        const topValues: Record<string, PaceDistanceValue[]> = {};

        for (const { key, value } of targetItems) {
          const pickedList = map[value];
          if (!pickedList || pickedList.length === 0) {
            values[key] = undefined;
            topValues[key] = [];
            continue;
          }

          const convertToVal = (picked: (typeof pickedList)[0]) => {
            let val: PaceDistanceValue | undefined;
            if (isTimeMode) {
              if (picked.distanceM) {
                val = this.computeValue(picked.distanceM, value, sportType);
              }
            } else {
              if (picked.timeS) {
                val = this.computeValue(value, picked.timeS, sportType);
              }
            }
            if (val) {
              val.activityId = picked.activityId;
              val.activityTime = picked.activityTime?.toISOString();
            }
            return val;
          };

          // Best value (first one)
          values[key] = convertToVal(pickedList[0]);

          // Top values
          topValues[key] = pickedList
            .map(convertToVal)
            .filter((v): v is PaceDistanceValue => !!v);
        }

        results.push({
          timeRange: { start: range.start, end: range.end },
          values,
          topValues,
        });
      }
      return results;
    } catch (error) {
      this.logger.error(
        `[getDistancePerformanceByRanges] 获取区间距离表现失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw error;
    }
  }

  /**
   * 获取 activity 的配速区间分析
   * @param activity
   * @returns {Promise<UserZoneSetting | undefined>} 配速区间配置 未找到则返回 undefined
   */
  async getZonesByActivity(
    activity: Activity,
  ): Promise<UserZoneSetting | undefined> {
    const zones = await this.activityRead.zones().findMany({
      where: {
        activityId: activity.id,
        zoneType: ZoneType.PACE,
      },
      orderBy: {
        order: 'asc',
      },
    });
    if (!zones || zones.length === 0) {
      return undefined;
    }

    return {
      zones: zones.map((item, index) => ({
        name: item.name || item.zoneType || `z${item.order ?? index + 1}`,
        order: item.order ?? undefined,
        duration: item.duration ?? undefined,
        percent: item.percent ?? undefined,
        min: item.min ?? undefined,
        max: item.max ?? undefined,
        avg: item.avg ?? undefined,
        color: item.color ?? undefined,
      })),
    };
  }

  /**
   * 按时间范围聚合并获取配速区间占比
   */
  async getPaceZonesDistribution(
    timeRanges: { start?: string; end?: string }[],
    userId: string,
    sportType?: SportType | 'all',
  ): Promise<
    Array<{
      timeRange: { start?: string; end?: string };
      zones: UserZoneValue[];
      intensity?: ZoneIntensity;
      benchmark?: $Enums.ZoneBase;
      zoneEffectiveFrom?: string | null;
      truncatedByZoneChange?: boolean;
    }>
  > {
    const querySportType =
      sportType && sportType !== 'all' ? (sportType as SportType) : undefined;
    const effectiveSport = querySportType ?? SportType.RUN;
    const canonicalDisplayUnit: ZoneBoundUnit =
      effectiveSport === SportType.CYCLING
        ? 'KMH'
        : effectiveSport === SportType.SWIM
          ? 'SEC_PER_100M'
          : 'SEC_PER_KM';

    const convertSecPerMeterBoundsToCanonical = (
      minGap?: number | null,
      maxGap?: number | null,
    ): { min?: number; max?: number } => {
      const loGap =
        typeof minGap === 'number' && Number.isFinite(minGap) && minGap > 0
          ? minGap
          : undefined;
      const hiGap =
        typeof maxGap === 'number' && Number.isFinite(maxGap) && maxGap > 0
          ? maxGap
          : undefined;
      if (effectiveSport === SportType.CYCLING) {
        const sLow =
          hiGap != null ? Math.round((3.6 / hiGap) * 10) / 10 : undefined;
        const sHigh =
          loGap != null ? Math.round((3.6 / loGap) * 10) / 10 : undefined;
        if (sLow != null && sHigh != null && sLow > sHigh) {
          return { min: sHigh, max: sLow };
        }
        return { min: sLow, max: sHigh };
      }
      const scale = effectiveSport === SportType.SWIM ? 100 : 1000;
      const pLow =
        loGap != null ? Math.round(loGap * scale * 10) / 10 : undefined;
      const pHigh =
        hiGap != null ? Math.round(hiGap * scale * 10) / 10 : undefined;
      if (pLow != null && pHigh != null && pLow > pHigh) {
        return { min: pHigh, max: pLow };
      }
      return { min: pLow, max: pHigh };
    };

    const isAllSports = querySportType == null;
    const [setting, singleEffectiveFrom, effectiveBySport] = await Promise.all([
      this.prisma.userZoneSetting.findFirst({
        where: {
          userId,
          sportType: effectiveSport,
          zoneType: ZoneType.PACE,
        },
        include: { zones: { orderBy: { order: 'asc' } } },
      }),
      isAllSports
        ? Promise.resolve<Date | null>(null)
        : resolveZoneEffectiveFrom(this.prisma, {
            userId,
            zoneType: ZoneType.PACE,
            sportType: effectiveSport,
            fallbackToUnknown: false,
          }),
      isAllSports
        ? resolveZoneEffectiveFromBySport(this.prisma, {
            userId,
            zoneType: ZoneType.PACE,
            fallbackToUnknown: false,
          })
        : Promise.resolve<ZoneEffectiveFromBySport | null>(null),
    ]);

    let resolvedSettingZones: UserZoneValue[] | undefined;
    if (setting && (setting.zones?.length ?? 0) > 0) {
      if (setting.benchmark && setting.benchmark !== $Enums.ZoneBase.CUSTOM) {
        const profile =
          typeof this.userService?.getComposedUserProfile === 'function'
            ? await this.userService
                .getComposedUserProfile(userId, effectiveSport)
                .catch(() => null)
            : null;
        resolvedSettingZones = resolvePaceZoneSettings(
          setting as UserZoneSetting,
          {
            vo2max: profile?.vo2max ?? undefined,
            tp: profile?.tp ?? undefined,
            cs: profile?.cs ?? undefined,
            sportType: effectiveSport,
            valueUnit: 'DISPLAY',
          },
        );
      } else {
        resolvedSettingZones = resolvePaceZoneSettings(
          setting as UserZoneSetting,
          {
            sportType: effectiveSport,
            valueUnit: 'DISPLAY',
          },
        );
      }
    }

    let resolvedFallbackSetting: UserZoneSetting | null = null;
    if (!setting || (setting.zones?.length ?? 0) === 0) {
      resolvedFallbackSetting =
        typeof this.userService?.getPaceZoneSettingResolved === 'function'
          ? await this.userService
              .getPaceZoneSettingResolved(userId, effectiveSport)
              .catch(() => null)
          : null;
    }

    type BasePaceZone = {
      order: number;
      name: string;
      color?: string;
      min?: number;
      max?: number;
      boundUnit: ZoneBoundUnit;
      boundSource: ZoneBoundSource;
    };

    const fallbackBaseZones: BasePaceZone[] = (
      resolvedFallbackSetting?.zones ?? []
    ).map((z, idx) => {
      const order =
        typeof z.order === 'number' && z.order > 0 ? z.order : idx + 1;
      const converted = convertSecPerMeterBoundsToCanonical(z.min, z.max);
      return {
        order,
        name: z.name || `z${idx + 1}`,
        color: z.color ?? undefined,
        min: converted.min,
        max: converted.max,
        boundUnit: canonicalDisplayUnit,
        boundSource: 'SETTING_RESOLVED',
      };
    });

    const effectiveBenchmark =
      (setting?.benchmark as $Enums.ZoneBase) ||
      (resolvedFallbackSetting?.benchmark as $Enums.ZoneBase) ||
      undefined;

    const settingBaseZones: BasePaceZone[] = (setting?.zones ?? []).map(
      (z, idx) => {
        const order = Number(z.order ?? idx + 1);
        const resolved = resolvedSettingZones?.[idx];
        if (resolved && (resolved.min != null || resolved.max != null)) {
          const converted = convertSecPerMeterBoundsToCanonical(
            resolved.min,
            resolved.max,
          );
          return {
            order,
            name: z.name || `z${idx + 1}`,
            color: z.color ?? undefined,
            min: converted.min,
            max: converted.max,
            boundUnit: canonicalDisplayUnit,
            boundSource:
              setting?.benchmark && setting.benchmark !== $Enums.ZoneBase.CUSTOM
                ? 'SETTING_RESOLVED'
                : 'SETTING_CUSTOM',
          };
        }
        if (
          setting?.benchmark &&
          setting.benchmark !== $Enums.ZoneBase.CUSTOM
        ) {
          return {
            order,
            name: z.name || `z${idx + 1}`,
            color: z.color ?? undefined,
            min: z.min ?? undefined,
            max: z.max ?? undefined,
            boundUnit: 'PERCENT',
            boundSource: 'SETTING_PERCENT',
          };
        }
        return {
          order,
          name: z.name || `z${idx + 1}`,
          color: z.color ?? undefined,
          min: z.min ?? undefined,
          max: z.max ?? undefined,
          boundUnit: canonicalDisplayUnit,
          boundSource: 'SETTING_CUSTOM',
        };
      },
    );

    const effectiveBaseZones =
      settingBaseZones.length > 0 ? settingBaseZones : fallbackBaseZones;
    const baseByOrder = new Map(
      effectiveBaseZones.map((zone) => [zone.order, zone]),
    );
    const buildZeroZones = (): UserZoneValue[] =>
      effectiveBaseZones.map(
        (zone) =>
          ({
            order: zone.order,
            name: zone.name,
            color: zone.color,
            min: zone.min,
            max: zone.max,
            boundUnit: zone.boundUnit,
            boundSource: zone.boundSource,
            duration: 0,
            percent: 0,
            avg: undefined,
          }) as UserZoneValue,
      );
    const singleEffectiveFromIso = singleEffectiveFrom
      ? singleEffectiveFrom.toISOString()
      : null;

    const results: {
      timeRange: { start?: string; end?: string };
      zones: UserZoneValue[];
      intensity?: ZoneIntensity;
      benchmark?: $Enums.ZoneBase;
      zoneEffectiveFrom?: string | null;
      truncatedByZoneChange?: boolean;
    }[] = [];

    for (const range of timeRanges) {
      const startDate = parseAnalyticsRangeBoundary(range?.start, 'start');
      const endDate = parseAnalyticsRangeBoundary(range?.end, 'end');
      const windowResolution = isAllSports
        ? resolveMultiSportDistributionWindow({
            rangeStart: startDate,
            rangeEnd: endDate,
            effectiveBySport: effectiveBySport!,
          })
        : (() => {
            const single = resolveEffectiveDistributionWindow({
              rangeStart: startDate,
              rangeEnd: endDate,
              effectiveFrom: singleEffectiveFrom,
            });
            return {
              queryStart: single.effectiveStart,
              truncatedByZoneChange: single.truncatedByZoneChange,
              zoneEffectiveFrom: singleEffectiveFrom,
              isRangeCompletelyBeforeEffectiveFrom:
                single.isRangeCompletelyBeforeEffectiveFrom,
            };
          })();
      const {
        queryStart,
        truncatedByZoneChange,
        isRangeCompletelyBeforeEffectiveFrom,
      } = windowResolution;
      const zoneEffectiveFromIso = isAllSports
        ? (windowResolution.zoneEffectiveFrom?.toISOString() ?? null)
        : singleEffectiveFromIso;

      if (isRangeCompletelyBeforeEffectiveFrom) {
        results.push({
          timeRange: { start: range?.start, end: range?.end },
          zones: buildZeroZones(),
          intensity: undefined,
          benchmark: effectiveBenchmark,
          zoneEffectiveFrom: zoneEffectiveFromIso,
          truncatedByZoneChange,
        });
        continue;
      }

      const startTimeFilter =
        queryStart || endDate
          ? {
              startTime: {
                ...(queryStart ? { gte: queryStart } : {}),
                ...(endDate ? { lte: endDate } : {}),
              },
            }
          : {};

      const rows = await this.activityRead.zones().findMany({
        where: {
          zoneType: ZoneType.PACE,
          activity: readyActivityWhere({
            userId,
            ...(querySportType ? { sportType: querySportType } : {}),
            ...startTimeFilter,
          }),
        },
        orderBy: [
          { activity: { startTime: 'desc' } },
          { activityId: 'desc' },
          { order: 'asc' },
        ],
        select: {
          activity: { select: { sportType: true, startTime: true } },
          order: true,
          name: true,
          color: true,
          min: true,
          max: true,
          duration: true,
          avg: true,
        },
      });

      const agg = new Map<
        number,
        {
          order: number;
          name: string;
          color?: string;
          min?: number;
          max?: number;
          duration: number;
          avgSum: number;
          avgWeight: number;
        }
      >();

      const validRows: typeof rows = [];
      for (const r of rows) {
        const rowStartTime = r.activity?.startTime;
        if (rowStartTime instanceof Date) {
          if (queryStart && rowStartTime.getTime() < queryStart.getTime()) {
            continue;
          }
          if (isAllSports && effectiveBySport) {
            const sportCutoff = getEffectiveFromForActivitySport(
              effectiveBySport,
              r.activity?.sportType,
            );
            if (sportCutoff && rowStartTime.getTime() < sportCutoff.getTime()) {
              continue;
            }
          }
        }

        const order = Number(r.order ?? 0);
        if (!Number.isFinite(order) || order <= 0) continue;

        const dur = Number(r.duration ?? 0);
        if (!Number.isFinite(dur) || dur <= 0) continue;

        validRows.push(r);

        const existing = agg.get(order) ?? {
          order,
          name: r.name || `z${order}`,
          color: r.color ?? undefined,
          min: r.min ?? undefined,
          max: r.max ?? undefined,
          duration: 0,
          avgSum: 0,
          avgWeight: 0,
        };

        if (!existing.color && r.color) {
          existing.color = r.color;
        }

        existing.duration += dur;

        const avg = Number(r.avg ?? NaN);
        if (Number.isFinite(avg)) {
          existing.avgSum += avg * dur;
          existing.avgWeight += dur;
        }

        agg.set(order, existing);
      }

      const totalDuration = Array.from(agg.values()).reduce(
        (sum, z) => sum + z.duration,
        0,
      );

      // Preserve recorded time when an athlete later reduces the number of zones.
      const orders = Array.from(
        new Set([
          ...effectiveBaseZones.map((zone) => zone.order),
          ...agg.keys(),
        ]),
      ).sort((a, b) => a - b);

      const zones: UserZoneValue[] =
        orders.length > 0
          ? orders.map((order) => {
              const base = baseByOrder.get(order);
              const a = agg.get(order);
              const duration = a?.duration ?? 0;
              const percent =
                totalDuration > 0 ? (duration / totalDuration) * 100 : 0;
              const avg =
                a && a.avgWeight > 0 ? a.avgSum / a.avgWeight : undefined;
              const hasBaseBounds =
                base != null && (base.min != null || base.max != null);
              const hasActivityBounds =
                !hasBaseBounds && a != null && (a.min != null || a.max != null);
              const activityConverted = hasActivityBounds
                ? convertSecPerMeterBoundsToCanonical(a.min, a.max)
                : null;

              return {
                order,
                name: base?.name || a?.name || `z${order}`,
                color: base?.color ?? a?.color,
                min: hasBaseBounds ? base.min : activityConverted?.min,
                max: hasBaseBounds ? base.max : activityConverted?.max,
                boundUnit: hasBaseBounds
                  ? base.boundUnit
                  : canonicalDisplayUnit,
                boundSource: hasBaseBounds
                  ? base.boundSource
                  : hasActivityBounds
                    ? 'ACTIVITY'
                    : (base?.boundSource ?? 'SETTING_CUSTOM'),
                duration,
                percent,
                avg,
              } as UserZoneValue;
            })
          : buildZeroZones();

      results.push({
        timeRange: { start: range?.start, end: range?.end },
        zones,
        intensity: await readZoneIntensity(
          this.prisma,
          userId,
          'PACE',
          validRows,
        ),
        benchmark: effectiveBenchmark,
        zoneEffectiveFrom: zoneEffectiveFromIso,
        truncatedByZoneChange,
      });
    }

    return results;
  }

  /**
   * 重新计算并保存配速区间配置
   * @param activityId
   * @param targetZones
   * @returns {Promise<UserZoneSetting | undefined>} 配速区间配置 未找到则返回 undefined
   */
  private async recalculateAndPersistPaceZonesByActivity(
    activityId: number,
    targetZones: UserZoneSetting,
    options: { persist?: boolean } = {},
  ): Promise<UserZoneSetting | undefined> {
    if (!targetZones?.zones?.length) {
      return undefined;
    }
    const records = await this.sensorDataService.getRecordSeriesMulti?.(
      activityId,
      ['gap', 'speed', 'time'],
    );
    const sensorRecords =
      records ??
      (await (
        this.prisma as PrismaService & {
          activityRecord?: {
            findMany(args: {
              where: { activityId: number };
              select: { gap: true; speed: true; time: true };
            }): Promise<
              Array<{
                gap?: number | null;
                speed?: number | null;
                time?: string | Date | null;
              }>
            >;
          };
        }
      ).activityRecord?.findMany?.({
        where: { activityId },
        select: { gap: true, speed: true, time: true },
      }));
    if (!sensorRecords || sensorRecords.length === 0) {
      return undefined;
    }
    const sampleSec = detectSampleSec(sensorRecords as { time: string }[]) || 1;
    const validRecords = sensorRecords
      .map((r) => {
        const speed =
          Number.isFinite(r?.speed) && Number(r.speed) > 0
            ? Number(r.speed)
            : Number.isFinite(r?.gap) && Number(r.gap) > 0
              ? 1 / Number(r.gap)
              : NaN;
        return { speed } as { speed: number };
      })
      .filter((r) => Number.isFinite(r.speed) && r.speed > 0);

    const calculatedZones = fillValueToPaceZones(
      validRecords,
      targetZones.zones,
      sampleSec,
    );
    if (calculatedZones.length === 0) {
      return undefined;
    }

    const zoneRows = calculatedZones.map((z, idx) => ({
      activityId,
      zoneType: ZoneType.PACE,
      name: z.name ?? '',
      order: typeof z.order === 'number' && z.order > 0 ? z.order : idx + 1,
      color: z.color ?? undefined,
      duration: z.duration ?? undefined,
      percent: z.percent ?? undefined,
      min: z.min ?? undefined,
      max: z.max ?? undefined,
      avg: z.avg ?? undefined,
    }));

    if (options.persist !== false) {
      await replaceActivityZoneRows(this.prisma, {
        activityId,
        zoneType: ZoneType.PACE,
        rows: zoneRows,
      });
    }

    return {
      benchmark: targetZones.benchmark,
      zones: calculatedZones,
    };
  }
}

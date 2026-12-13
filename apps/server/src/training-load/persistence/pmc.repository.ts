import { AthleteStateUpdates } from '@/athlete-state/updates/athlete-state-updates.service';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';

export type PmcListRangeOptions<
  T extends Prisma.PMCDataSelect = Prisma.PMCDataSelect,
> = {
  orderBy?: 'asc' | 'desc';
  take?: number;
  select?: T;
};

export type PmcDailyUpsertRow = {
  date: Date;
  dailyValue: number;
  ctl: number;
  atl: number;
  tsb: number;
  cyclingValue?: number;
  runningValue?: number;
  swimmingValue?: number;
  otherValue?: number;
  activityCount: number;
  totalDuration: number;
};

export type PmcLoadSums = {
  dailyValue: number;
  runningValue: number;
  cyclingValue: number;
  swimmingValue: number;
};

@Injectable()
export class PmcRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly updates: AthleteStateUpdates,
  ) {}

  findFirst<T extends Prisma.PMCDataFindFirstArgs>(
    args?: Prisma.SelectSubset<T, Prisma.PMCDataFindFirstArgs>,
  ) {
    return this.prisma.pMCData.findFirst(args);
  }

  findMany<T extends Prisma.PMCDataFindManyArgs>(
    args?: Prisma.SelectSubset<T, Prisma.PMCDataFindManyArgs>,
  ) {
    return this.prisma.pMCData.findMany(args);
  }

  aggregate<T extends Prisma.PMCDataAggregateArgs>(
    args: Prisma.Subset<T, Prisma.PMCDataAggregateArgs>,
  ) {
    return this.prisma.pMCData.aggregate(args);
  }

  upsert<T extends Prisma.PMCDataUpsertArgs>(
    args: Prisma.SelectSubset<T, Prisma.PMCDataUpsertArgs>,
  ) {
    return this.prisma.pMCData.upsert(args);
  }

  findExtremeFirst<T extends Prisma.PMCExtremeFindFirstArgs>(
    args?: Prisma.SelectSubset<T, Prisma.PMCExtremeFindFirstArgs>,
  ) {
    return this.prisma.pMCExtreme.findFirst(args);
  }

  createExtreme<T extends Prisma.PMCExtremeCreateArgs>(
    args: Prisma.SelectSubset<T, Prisma.PMCExtremeCreateArgs>,
  ) {
    return this.prisma.pMCExtreme.create(args);
  }

  listRange<T extends Prisma.PMCDataSelect>(
    userId: string,
    start: Date,
    end: Date,
    options?: PmcListRangeOptions<T>,
  ) {
    if (options?.select) {
      return this.prisma.pMCData.findMany({
        where: {
          userId,
          date: { gte: start, lte: end },
        },
        orderBy: { date: options.orderBy ?? 'asc' },
        ...(options.take != null ? { take: options.take } : {}),
        select: options.select,
      });
    }
    return this.prisma.pMCData.findMany({
      where: {
        userId,
        date: { gte: start, lte: end },
      },
      orderBy: { date: options?.orderBy ?? 'asc' },
      ...(options?.take != null ? { take: options.take } : {}),
    });
  }

  async sumLoadBySport(
    userId: string,
    start: Date,
    end: Date,
  ): Promise<PmcLoadSums> {
    const agg = await this.prisma.pMCData.aggregate({
      _sum: {
        dailyValue: true,
        runningValue: true,
        cyclingValue: true,
        swimmingValue: true,
      },
      where: {
        userId,
        date: { gte: start, lte: end },
      },
    });
    return {
      dailyValue: Number(agg._sum.dailyValue ?? 0),
      runningValue: Number(agg._sum.runningValue ?? 0),
      cyclingValue: Number(agg._sum.cyclingValue ?? 0),
      swimmingValue: Number(agg._sum.swimmingValue ?? 0),
    };
  }

  listFitnessWindow(userId: string, start: Date, end: Date) {
    return this.prisma.pMCData.findMany({
      where: {
        userId,
        date: { gte: start, lte: end },
      },
      orderBy: { date: 'asc' },
      select: {
        date: true,
        dailyValue: true,
        CTL: true,
        ATL: true,
        TSB: true,
      },
    });
  }

  listExportRows(userId: string, createdAtLte?: Date) {
    return this.prisma.pMCData.findMany({
      where: {
        userId,
        ...(createdAtLte ? { createdAt: { lte: createdAtLte } } : {}),
      },
      orderBy: { date: 'asc' },
    });
  }

  saveDailySeries(
    userId: string,
    results: PmcDailyUpsertRow[],
    version: string,
    requestStateUpdate = false,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        // Different chunk boundaries can otherwise lock old days and newly inserted
        // days in reverse order. Serialize only this athlete's series publication.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'pmc-series:' + userId}, 0))`;
        const since = new Date(Date.now() - 35 * 86_400_000);
        const through = new Date();
        const read = () =>
          tx.pMCData.findMany({
            where: { userId, date: { gte: since, lte: through } },
            orderBy: { date: 'asc' },
            select: {
              date: true,
              dailyValue: true,
              CTL: true,
              ATL: true,
              TSB: true,
              cyclingValue: true,
              runningValue: true,
              swimmingValue: true,
              otherValue: true,
              activityCount: true,
              totalDuration: true,
            },
          });
        const before = requestStateUpdate ? await read() : null;
        // Prisma generates the same CUIDs as individual upserts for new days.
        // Update conflicts in a single statement per chunk without replacing IDs.
        const batchSize = 500;
        for (let offset = 0; offset < results.length; offset += batchSize) {
          const batch = results.slice(offset, offset + batchSize);
          const created = await tx.pMCData.createManyAndReturn({
            data: batch.map((row) => ({
              userId,
              version,
              date: row.date,
              dailyValue: row.dailyValue,
              CTL: row.ctl,
              ATL: row.atl,
              TSB: row.tsb,
              cyclingValue: row.cyclingValue,
              runningValue: row.runningValue,
              swimmingValue: row.swimmingValue,
              otherValue: row.otherValue,
              activityCount: row.activityCount,
              totalDuration: row.totalDuration,
            })),
            skipDuplicates: true,
            select: { date: true },
          });
          if (created.length === batch.length) continue;
          const inserted = new Set(created.map((row) => row.date.getTime()));
          const existing = batch.filter(
            (row) => !inserted.has(row.date.getTime()),
          );
          const updated = await tx.$executeRaw`
            UPDATE t_user_pmc_data AS p
            SET daily_value = v."dailyValue", ctl = v.ctl, atl = v.atl, tsb = v.tsb,
                cycling_value = COALESCE(v."cyclingValue", p.cycling_value),
                running_value = COALESCE(v."runningValue", p.running_value),
                swimming_value = COALESCE(v."swimmingValue", p.swimming_value),
                other_value = COALESCE(v."otherValue", p.other_value),
                activity_count = v."activityCount", total_duration = v."totalDuration",
                version = ${version}, updated_at = (${new Date()}::timestamptz AT TIME ZONE 'UTC')
            FROM jsonb_to_recordset(${JSON.stringify(existing)}::jsonb) AS v(
              date timestamp(3), "dailyValue" float8, ctl float8, atl float8, tsb float8,
              "cyclingValue" float8, "runningValue" float8, "swimmingValue" float8,
              "otherValue" float8, "activityCount" int, "totalDuration" int
            )
            WHERE p.user_id = ${userId} AND p.date = v.date
          `;
          if (updated !== existing.length) {
            throw new Error('PMC daily series changed during persistence');
          }
        }
        if (
          requestStateUpdate &&
          JSON.stringify(before) !== JSON.stringify(await read())
        )
          await this.updates.requestUpdate(
            { userId, triggerType: 'PMC_UPDATED' },
            tx,
          );
      },
      { timeout: 30_000 },
    );
  }
}

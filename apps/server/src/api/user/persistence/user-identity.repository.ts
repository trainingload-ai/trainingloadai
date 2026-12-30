import { Injectable } from '@nestjs/common';
import { BodyMetricType } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { prismaModel, type PrismaClientSlice } from '@/prisma/prisma-db';

export function userSettingDelegate(client: PrismaClientSlice<'userSetting'>) {
  return client.userSetting;
}

export async function findLatestUserTimezone(
  client: PrismaClientSlice<'userBodyMetric'>,
  userId: string,
): Promise<string | null> {
  const delegate = client.userBodyMetric;
  if (typeof delegate?.findFirst !== 'function') return null;
  const row = await delegate.findFirst({
    where: { userId, type: BodyMetricType.TIMEZONE },
    orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
    select: { value: true },
  });
  return row?.value ?? null;
}

@Injectable()
export class UserIdentityRepository {
  constructor(private readonly prisma: PrismaService) {}

  users(tx?: PrismaClientSlice<'t_user'>) {
    return prismaModel(this.prisma, tx).t_user;
  }

  profiles(tx?: PrismaClientSlice<'userProfile'>) {
    return prismaModel(this.prisma, tx).userProfile;
  }

  settings(tx?: PrismaClientSlice<'userSetting'>) {
    return prismaModel(this.prisma, tx).userSetting;
  }

  bodyMetrics(tx?: PrismaClientSlice<'userBodyMetric'>) {
    return prismaModel(this.prisma, tx).userBodyMetric;
  }

  async findLatestTimezone(
    userId: string,
    tx?: PrismaClientSlice<'userBodyMetric'>,
  ): Promise<string | null> {
    const delegate = this.bodyMetrics(tx);
    if (typeof delegate?.findFirst !== 'function') return null;
    const row = await delegate.findFirst({
      where: { userId, type: BodyMetricType.TIMEZONE },
      orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }],
      select: { value: true },
    });
    return row?.value ?? null;
  }

  fitnessMetrics(tx?: PrismaClientSlice<'userFitnessMetric'>) {
    return prismaModel(this.prisma, tx).userFitnessMetric;
  }

  zoneSettings(tx?: PrismaClientSlice<'userZoneSetting'>) {
    return prismaModel(this.prisma, tx).userZoneSetting;
  }
}

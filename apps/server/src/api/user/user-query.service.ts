import { Injectable } from '@nestjs/common';
import {
  resolveUserDefaultSwimPool,
  type ResolvedUserDefaultSwimPool,
} from '@shared/swim-pool';
import { UserIdentityRepository } from './persistence/user-identity.repository';

/**
 * User 表只读/窄写端口。Repository 不 export。
 * T_user_accounts / ExternalProviderConnection 不在这里。
 */
@Injectable()
export class UserQueryService {
  constructor(private readonly identity: UserIdentityRepository) {}

  users(tx?: Parameters<UserIdentityRepository['users']>[0]) {
    return this.identity.users(tx);
  }

  profiles(tx?: Parameters<UserIdentityRepository['profiles']>[0]) {
    return this.identity.profiles(tx);
  }

  settings(tx?: Parameters<UserIdentityRepository['settings']>[0]) {
    return this.identity.settings(tx);
  }

  bodyMetrics(tx?: Parameters<UserIdentityRepository['bodyMetrics']>[0]) {
    return this.identity.bodyMetrics(tx);
  }

  getLatestTimezone(
    userId: string,
    tx?: Parameters<UserIdentityRepository['bodyMetrics']>[0],
  ): Promise<string | null> {
    return this.identity.findLatestTimezone(userId, tx);
  }

  fitnessMetrics(tx?: Parameters<UserIdentityRepository['fitnessMetrics']>[0]) {
    return this.identity.fitnessMetrics(tx);
  }

  zoneSettings(tx?: Parameters<UserIdentityRepository['zoneSettings']>[0]) {
    return this.identity.zoneSettings(tx);
  }

  findUserById(id: string) {
    return this.users().findUnique({
      where: { id },
    });
  }

  async getPreferredCalendarWeekStart(
    userId: string,
    tx?: Parameters<UserIdentityRepository['settings']>[0],
  ): Promise<'monday' | 'sunday'> {
    const setting = await this.settings(tx).findUnique({
      where: { userId_category: { userId, category: 'CALENDAR_WEEK_START' } },
      select: { value: true },
    });
    return setting?.value === 'sunday' ? 'sunday' : 'monday';
  }

  async getDefaultSwimPool(
    userId: string,
    tx?: Parameters<UserIdentityRepository['settings']>[0],
  ): Promise<ResolvedUserDefaultSwimPool> {
    if (typeof this.settings !== 'function') {
      return resolveUserDefaultSwimPool({});
    }
    try {
      const rows = await this.settings(tx).findMany({
        where: {
          userId,
          category: {
            in: ['UNIT_SYSTEM', 'SWIM_POOL_LENGTH', 'SWIM_POOL_LENGTH_UNIT'],
          },
        },
        select: { category: true, value: true },
      });
      const byCategory = new Map<string, string>();
      for (const row of rows) {
        byCategory.set(String(row.category), row.value);
      }
      return resolveUserDefaultSwimPool({
        swimPoolLength: byCategory.get('SWIM_POOL_LENGTH'),
        swimPoolLengthUnit: byCategory.get('SWIM_POOL_LENGTH_UNIT'),
        unitSystem: byCategory.get('UNIT_SYSTEM'),
      });
    } catch {
      return resolveUserDefaultSwimPool({});
    }
  }
}

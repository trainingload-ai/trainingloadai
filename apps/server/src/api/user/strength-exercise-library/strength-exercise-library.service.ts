import { BadRequestException, Injectable } from '@nestjs/common';
import { SettingCategory } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { acquireHashtextAdvisoryXactLock } from '@/prisma/hashtext-advisory-lock';
import { UserQueryService } from '../user-query.service';
import {
  applyStrengthLibraryOperations,
  emptyStrengthExerciseLibrary,
  parseStrengthExerciseLibrary,
  parseStrengthLibraryOperation,
} from '@shared/strength-exercise-library';

const category = 'STRENGTH_EXERCISE_LIBRARY' as SettingCategory;

@Injectable()
export class StrengthExerciseLibraryService {
  constructor(private readonly prisma: PrismaService, private readonly users: UserQueryService) {}

  async get(userId: string) {
    const row = await this.users.settings().findUnique({ where: { userId_category: { userId, category } } });
    return row?.value ? parseStrengthExerciseLibrary(JSON.parse(row.value)) : emptyStrengthExerciseLibrary();
  }

  async sync(userId: string, input: unknown) {
    let operations;
    try {
      if (!Array.isArray(input) || input.length > 100) throw new Error('Expected at most 100 exercise library changes');
      operations = input.map(parseStrengthLibraryOperation);
    } catch {
      throw new BadRequestException('Invalid exercise library changes');
    }
    return this.prisma.$transaction(async tx => {
      await acquireHashtextAdvisoryXactLock(tx, userId);
      const settings = this.users.settings(tx);
      const row = await settings.findUnique({ where: { userId_category: { userId, category } } });
      const current = row?.value ? parseStrengthExerciseLibrary(JSON.parse(row.value)) : emptyStrengthExerciseLibrary();
      let next;
      try { next = applyStrengthLibraryOperations(current, operations); }
      catch { throw new BadRequestException('Exercise library limit exceeded'); }
      if (operations.length) await settings.upsert({
        where: { userId_category: { userId, category } },
        create: { userId, category, value: JSON.stringify(next) },
        update: { value: JSON.stringify(next) },
      });
      return next;
    });
  }
}

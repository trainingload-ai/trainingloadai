import { Test } from '@nestjs/testing';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { UserQueryService } from '../user-query.service';
import { StrengthExerciseLibraryController } from './strength-exercise-library.controller';
import { StrengthExerciseLibraryService } from './strength-exercise-library.service';

describe('Account exercise library', () => {
  async function fixture() {
    const rows = new Map<string, string>();
    const settings = {
      findUnique: jest.fn(async ({ where }) => {
        const value = rows.get(where.userId_category.userId);
        return value ? { value } : null;
      }),
      upsert: jest.fn(async ({ create, update }) => { rows.set(create.userId, update.value); }),
    };
    const tx = { $queryRawUnsafe: jest.fn(async () => []), $executeRawUnsafe: jest.fn(async () => 0) };
    let queue = Promise.resolve<unknown>(undefined);
    const prisma = { $transaction: jest.fn((run) => {
      const next = queue.then(() => run(tx)); queue = next.catch(() => undefined); return next;
    }) };
    const module = await Test.createTestingModule({
      controllers: [StrengthExerciseLibraryController],
      providers: [StrengthExerciseLibraryService,
        { provide: PrismaService, useValue: prisma },
        { provide: UserQueryService, useValue: { settings: () => settings } },
      ],
    }).compile();
    return { module, controller: module.get(StrengthExerciseLibraryController), rows, settings, tx };
  }
  const exercise = { exerciseCode: 'back_squat', name: 'Squat', setGroups: [] };

  it('keeps accounts isolated and forbids a queued request after an account switch', async () => {
    const f = await fixture();
    try {
      await f.controller.sync('alice', { ownerId: 'alice', operations: [{ id: 'a', kind: 'SAVE', exercise }] });
      expect((await f.controller.get('alice', 'alice')).presets[0].id).toBe('barbell_back_squat');
      expect((await f.controller.get('bob', 'bob')).presets).toEqual([]);
      expect(() => f.controller.sync('bob', { ownerId: 'alice', operations: [] })).toThrow(ForbiddenException);
      expect(() => f.controller.get('bob', 'alice')).toThrow(ForbiddenException);
      expect(f.rows.has('bob')).toBe(false);
    } finally { await f.module.close(); }
  });

  it('merges different devices and never replays an old save or completed-session increment', async () => {
    const f = await fixture();
    const first = { id: 'save-device-a', kind: 'SAVE', exercise };
    try {
      await f.controller.sync('alice', { ownerId: 'alice', operations: [first] });
      await Promise.all([
        f.controller.sync('alice', { ownerId: 'alice', operations: [{ id: 'save-device-b', kind: 'SAVE', exercise: { exerciseCode: 'custom_band', name: 'Band drill', setGroups: [] } }] }),
        f.controller.sync('alice', { ownerId: 'alice', operations: [{ id: 'usage:session-a', kind: 'USE', exerciseIds: ['barbell_back_squat', 'barbell_back_squat'] }] }),
      ]);
      await f.controller.sync('alice', { ownerId: 'alice', operations: [{ id: 'remove-device-b', kind: 'REMOVE', exerciseId: 'barbell_back_squat' }] });
      const result = await f.controller.sync('alice', { ownerId: 'alice', operations: [first, { id: 'usage:session-a', kind: 'USE', exerciseIds: ['barbell_back_squat'] }] });
      expect(result.presets.map(item => item.id)).toEqual(['custom_band']);
      expect(result.usage.barbell_back_squat).toBe(1);
      expect(f.tx.$queryRawUnsafe.mock.calls.length + f.tx.$executeRawUnsafe.mock.calls.length).toBeGreaterThan(0);
    } finally { await f.module.close(); }
  });

  it('rejects malformed or oversized batches before any database write', async () => {
    const f = await fixture();
    try {
      for (const operations of [null, Array.from({ length: 101 }, () => ({ id: 'x', kind: 'SAVE', exercise })), [{ id: 'x', kind: 'SAVE', exercise: { ...exercise, setGroups: [{ setType: 'WORK', setCount: -1 }] } }]]) {
        await expect(f.controller.sync('alice', { ownerId: 'alice', operations })).rejects.toThrow(BadRequestException);
      }
      expect(f.settings.upsert).not.toHaveBeenCalled();
    } finally { await f.module.close(); }
  });
});

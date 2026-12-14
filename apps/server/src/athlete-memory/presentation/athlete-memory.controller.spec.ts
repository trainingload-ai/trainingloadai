import { AthleteMemoryController } from './athlete-memory.controller';
import { MemoryValidationError } from '../domain/memory-time';

describe('Athlete memory document controller', () => {
  function fixture() {
    const preference = {
      available: true,
      enabled: false,
      effectiveEnabled: false,
      updatedAt: '2026-12-13T00:00:00.000Z',
      consentRequired: false,
    };
    const documents = {
      save: jest.fn(async () => ({
        markdown: '- My preferences',
        version: 2,
        updatedAt: new Date(),
      })),
      read: jest.fn(async () => ({
        markdown: 'x'.repeat(33_000),
        version: 1,
        updatedAt: new Date(),
      })),
      clear: jest.fn(async () => ({
        version: 3,
        updatedAt: new Date(),
        preference,
      })),
      undoBackgroundUpdate: jest.fn(async () => ({
        markdown: '- Restored',
        version: 4,
        updatedAt: new Date(),
      })),
    };
    const preferences = {
      get: jest.fn(async () => preference),
      set: jest.fn(async (_userId: string, enabled: boolean) => ({
        ...preference,
        enabled,
        effectiveEnabled: enabled,
      })),
    };
    return {
      documents,
      preferences,
      controller: new AthleteMemoryController(
        documents as never,
        preferences as never,
      ),
    };
  }
  it('binds document writes to the authenticated user, regardless of extra body fields', async () => {
    const f = fixture();
    await f.controller.save('signed-in-user', {
      userId: 'another-user',
      expectedVersion: 1,
      markdown: '- My preferences',
    } as never);
    expect(f.documents.save).toHaveBeenCalledWith({
      userId: 'signed-in-user',
      expectedVersion: 1,
      markdown: '- My preferences',
    });
  });
  it('allows the existing size of a migrated document in the editor', async () => {
    const f = fixture();
    expect((await f.controller.document('athlete')).maxLength).toBe(33_000);
  });
  it('returns a conflict without silently overwriting a newer document', async () => {
    const f = fixture();
    f.documents.save.mockRejectedValue(
      new MemoryValidationError('Memory document version conflict'),
    );
    await expect(
      f.controller.save('athlete', { expectedVersion: 1, markdown: 'draft' }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('RO02: maps legacy clearHistory=true to atomic clear and returns cleared=true with documentVersion', async () => {
    const f = fixture();
    const res = await f.controller.setPreference('athlete', {
      enabled: false,
      clearHistory: true,
    });
    expect(f.documents.clear).toHaveBeenCalledWith('athlete', {
      enabled: false,
    });
    expect(f.preferences.set).not.toHaveBeenCalled();
    expect(res).toMatchObject({
      enabled: false,
      cleared: true,
      documentVersion: 3,
    });
  });

  it('RO02: keeps data intact and returns cleared=false when disabling without clear flags', async () => {
    const f = fixture();
    const res = await f.controller.setPreference('athlete', {
      enabled: false,
    });
    expect(f.documents.clear).not.toHaveBeenCalled();
    expect(f.preferences.set).toHaveBeenCalledWith('athlete', false);
    expect(res).toMatchObject({
      enabled: false,
      cleared: false,
    });
  });

  it('RO02: rejects conflicting clear and clearHistory booleans', async () => {
    const f = fixture();
    await expect(
      f.controller.setPreference('athlete', {
        enabled: false,
        clear: false,
        clearHistory: true,
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(f.documents.clear).not.toHaveBeenCalled();
    expect(f.preferences.set).not.toHaveBeenCalled();
  });

  it('S13: exposes background update undo and maps version conflicts to 409', async () => {
    const f = fixture();
    const restored = await f.controller.undoBackgroundUpdate(
      'athlete',
      'job-1',
    );
    expect(restored.markdown).toBe('- Restored');
    f.documents.undoBackgroundUpdate.mockRejectedValueOnce(
      new MemoryValidationError('Memory document version conflict'),
    );
    await expect(
      f.controller.undoBackgroundUpdate('athlete', 'job-1'),
    ).rejects.toMatchObject({ status: 409 });
  });
});

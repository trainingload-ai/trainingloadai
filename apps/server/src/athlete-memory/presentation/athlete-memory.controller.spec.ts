import { AthleteMemoryController } from './athlete-memory.controller';
import { MemoryValidationError } from '../domain/memory-time';

describe('Athlete memory document controller', () => {
  function fixture() {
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
    };
    return {
      documents,
      controller: new AthleteMemoryController(documents as never, {} as never),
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
});

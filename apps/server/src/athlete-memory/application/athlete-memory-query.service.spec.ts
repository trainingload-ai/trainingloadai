import { AmbientMemoryContextService } from './ambient-memory-context.service';
import { AthleteMemoryQueryService } from './athlete-memory-query.service';

function fixture() {
  const documents = {
    read: jest.fn(async (_userId: string) => ({
      markdown: '# Athlete memory\n\n- Prefers morning training',
      version: 1,
    })),
    pending: jest.fn(async () => []),
  };
  const preference = { isEnabled: jest.fn(async () => true) };
  const ambient = new AmbientMemoryContextService(
    documents as never,
    preference as never,
  );
  return {
    documents,
    preference,
    service: new AthleteMemoryQueryService(ambient, documents as never),
  };
}
describe('Current athlete.md context', () => {
  const input = {
    userId: 'athlete-a',
    asOf: new Date('2026-12-09T00:00:00Z'),
    timezone: 'Asia/Shanghai',
  };
  it('loads the complete document for each turn without the old 12-item selection', async () => {
    const f = fixture();
    const markdown =
      '# Athlete memory\n\n' +
      Array.from({ length: 30 }, (_, i) => `- Preference ${i}`).join('\n') +
      '\n- 足底疼痛还需要观察';
    f.documents.read.mockResolvedValue({ markdown, version: 4 });
    const result = await f.service.coachingContext(input);
    expect(result.snapshot.markdown).toBe(markdown);
    expect(result.snapshot.documentVersion).toBe(4);
    expect(result.snapshot.truncated).toBe(false);
    expect(f.documents.read).toHaveBeenCalledWith('athlete-a');
    await f.service.buildAmbientContext(input);
    expect(f.documents.read).toHaveBeenCalledTimes(2);
  });
  it('does not read a saved document while memory is disabled', async () => {
    const f = fixture();
    f.preference.isEnabled.mockResolvedValue(false);
    expect((await f.service.coachingContext(input)).snapshot).toMatchObject({
      disabled: true,
      markdown: '',
    });
    expect(f.documents.read).not.toHaveBeenCalled();
    expect(f.documents.pending).not.toHaveBeenCalled();
  });
  it('distinguishes an unavailable document from an empty document', async () => {
    const f = fixture();
    f.documents.read.mockRejectedValue(new Error('offline'));
    expect((await f.service.buildAmbientContext(input)).unavailable).toBe(true);
  });
});

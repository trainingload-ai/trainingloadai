import {
  refreshMemoryDocument,
  validateMemoryDocument,
  validateMemoryDocumentUpdate,
} from './memory-document';

describe('Current document lifecycle', () => {
  it('removes expired travel without dropping an unrelated preference', () => {
    const result = refreshMemoryDocument(
      {
        markdown: '- Morning training\n- Away until Friday',
        timing: [
          {
            text: '- Away until Friday',
            validUntil: '2026-12-04T23:59:59+08:00',
          },
        ],
      },
      new Date('2026-12-09T00:00:00Z'),
    );
    expect(result.markdown).toBe('- Morning training');
    expect(result.timing).toEqual([]);
  });
  it('marks unresolved pain for confirmation instead of assuming recovery', () => {
    const result = refreshMemoryDocument(
      {
        markdown: '- Foot pain',
        timing: [{ text: '- Foot pain', reviewAfter: '2026-12-01T00:00:00Z' }],
      },
      new Date('2026-12-09T00:00:00Z'),
    );
    expect(result.markdown).toContain('Foot pain');
    expect(result.markdown).toContain('needs confirmation');
    expect(
      refreshMemoryDocument(result, new Date('2026-12-10T00:00:00Z')),
    ).toEqual(result);
  });
  it('retains text explicitly changed by the user when the old timing rule no longer matches', () => {
    expect(
      refreshMemoryDocument(
        {
          markdown: '- Trip cancelled',
          timing: [
            { text: '- Trip Friday', validUntil: '2026-12-01T00:00:00Z' },
          ],
        },
        new Date('2026-12-09T00:00:00Z'),
      ).markdown,
    ).toBe('- Trip cancelled');
  });
  it('allows an empty document and rejects invisible NUL characters', () => {
    expect(validateMemoryDocument({ markdown: '', timing: [] }).markdown).toBe(
      '',
    );
    expect(() =>
      validateMemoryDocument({ markdown: '\u0000', timing: [] }),
    ).toThrow();
  });
  it('retains expiry for unchanged lines even when the model omits that metadata', () => {
    const prior = {
      markdown: '- Travel',
      timing: [{ text: '- Travel', validUntil: '2026-12-20T00:00:00Z' }],
    };
    const result = validateMemoryDocumentUpdate(
      {
        markdown: '- Travel\n- Morning workouts',
        timing: [],
        lineage: [
          {
            text: '- Morning workouts',
            previousLines: [],
            usesSourceMessage: true,
          },
        ],
      },
      prior,
    );
    expect(result.timing).toEqual([
      { text: '- Travel', validUntil: '2026-12-20T00:00:00.000Z' },
    ]);
  });
});
